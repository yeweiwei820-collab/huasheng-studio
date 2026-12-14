import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  runHs,
  spawnHsStream,
  resolveHsBin,
  getCommandHistory,
  clearCommandHistory,
  subscribeHistory,
  parseHsJson,
} from './hs-runner.mjs';

const ROOT_DIR = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
export const UPLOADS_DIR = path.join(ROOT_DIR, '.uploads');
export const EXPORTS_DIR = path.join(ROOT_DIR, '.exports');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(EXPORTS_DIR, { recursive: true });

// Active login sessions waiting for browser callback
const loginSessions = new Map();

// Active streaming jobs that can be cancelled
const activeStreams = new Map();

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('BODY_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendHsResult(res, result) {
  const status = result.ok ? 200 : result.exitCode === 8 ? 401 : 400;
  sendJson(res, status, {
    ok: result.ok,
    exitCode: result.exitCode,
    data: result.data,
    error: result.error,
    events: result.events,
    cmd: result.cmd,
    durationMs: result.durationMs,
  });
}

function safeFileName(name, fallback = 'file') {
  const base = path.basename(String(name || fallback)).replace(/[^\w.\-\u4e00-\u9fa5]/g, '_');
  return base || fallback;
}

/**
 * Tokenize CLI arguments cleanly without invoking a shell.
 */
function tokenizeArgs(input) {
  const str = String(input || '').trim();
  const tokens = [];
  let cur = '';
  let quote = null;
  let escaped = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (escaped) {
      cur += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur.length > 0) {
        tokens.push(cur);
        cur = '';
      }
      continue;
    }
    cur += ch;
  }
  if (cur.length > 0) tokens.push(cur);
  // Strip leading "hs" if user typed it
  if (tokens[0] === 'hs') tokens.shift();
  return tokens;
}

function setupSse(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  return (event, data) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
}

export async function handleApiRequest(req, res, url) {
  const method = req.method || 'GET';
  const pathname = url.pathname;
  const q = url.searchParams;

  try {
    // ────────── SYSTEM & AUTH ──────────
    if (method === 'GET' && pathname === '/api/system/status') {
      const bin = resolveHsBin(true);
      if (!bin) {
        return sendJson(res, 200, {
          ok: true,
          installed: false,
          bin: null,
          version: null,
          auth: { signedIn: false },
          platform: process.platform,
          exportsDir: EXPORTS_DIR,
        });
      }
      const [verRes, authRes] = await Promise.all([
        runHs(['version'], { json: true, timeoutMs: 8000, record: false }),
        runHs(['auth', 'status'], { json: true, timeoutMs: 12000, record: false }),
      ]);
      return sendJson(res, 200, {
        ok: true,
        installed: true,
        bin,
        version: verRes.ok ? verRes.data : null,
        auth: authRes.ok
          ? { signedIn: true, ...authRes.data }
          : { signedIn: false, error: authRes.error },
        platform: process.platform,
        exportsDir: EXPORTS_DIR,
      });
    }

    if (method === 'GET' && pathname === '/api/system/upgrade-check') {
      const r = await runHs(['upgrade', '--check'], { json: true, timeoutMs: 15000 });
      return sendHsResult(res, r);
    }

    if (method === 'POST' && pathname === '/api/auth/login-start') {
      // Clean up previous pending sessions
      for (const [sid, s] of loginSessions) {
        try {
          s.child.kill('SIGTERM');
        } catch {}
        loginSessions.delete(sid);
      }
      const sessionId = crypto.randomUUID().slice(0, 10);
      const { child, displayCmd } = spawnHsStream(['auth', 'login', '--no-browser'], {
        progress: false,
      });

      const session = {
        id: sessionId,
        child,
        cmd: displayCmd,
        url: null,
        port: null,
        status: 'starting',
        result: null,
        error: null,
        createdAt: Date.now(),
      };
      loginSessions.set(sessionId, session);

      let stdoutBuf = '';
      let stderrBuf = '';

      const urlPromise = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error('获取 B 站登录授权地址超时'));
        }, 12000);

        child.stdout.on('data', (chunk) => {
          const text = chunk.toString('utf8');
          stdoutBuf += text;
          for (const line of text.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('{')) continue;
            try {
              const obj = JSON.parse(trimmed);
              if (obj.event === 'hs.login_url' && obj.url) {
                session.url = obj.url;
                session.port = obj.port;
                session.status = 'waiting';
                clearTimeout(timer);
                resolve({ url: obj.url, port: obj.port });
              } else if (obj.mid !== undefined) {
                session.status = 'completed';
                session.result = obj;
              }
            } catch {
              // wait for full json
            }
          }
        });

        child.stderr.on('data', (chunk) => {
          stderrBuf += chunk.toString('utf8');
        });

        child.on('close', (code) => {
          clearTimeout(timer);
          if (code === 0) {
            const parsed = parseHsJson(stdoutBuf);
            session.status = 'completed';
            session.result = parsed || session.result || { ok: true };
          } else if (session.status !== 'completed' && session.status !== 'cancelled') {
            session.status = 'failed';
            const parsedErr = parseHsJson(stderrBuf);
            session.error = parsedErr?.error || {
              code: 'LOGIN_FAILED',
              message: stderrBuf.trim() || `登录进程退出 (${code})`,
            };
            if (!session.url) reject(new Error(session.error.message));
          }
        });
      });

      try {
        const info = await urlPromise;
        return sendJson(res, 200, {
          ok: true,
          sessionId,
          url: info.url,
          port: info.port,
          cmd: displayCmd,
        });
      } catch (err) {
        try {
          child.kill('SIGTERM');
        } catch {}
        loginSessions.delete(sessionId);
        return sendJson(res, 400, {
          ok: false,
          error: { code: 'LOGIN_START_FAILED', message: err.message },
        });
      }
    }

    if (method === 'GET' && pathname.startsWith('/api/auth/login-status/')) {
      const sid = pathname.split('/').pop();
      const s = loginSessions.get(sid);
      if (!s) {
        return sendJson(res, 404, { ok: false, status: 'not_found' });
      }
      return sendJson(res, 200, {
        ok: true,
        status: s.status,
        url: s.url,
        port: s.port,
        result: s.result,
        error: s.error,
      });
    }

    if (method === 'POST' && pathname === '/api/auth/login-code') {
      const body = await readJsonBody(req);
      const codeInput = String(body.code || '').trim();
      if (!codeInput) {
        return sendJson(res, 400, {
          ok: false,
          error: { code: 'INVALID_INPUT', message: '请粘贴浏览器回调地址或授权码' },
        });
      }
      // Kill any waiting login listener so port is clean
      for (const [sid, s] of loginSessions) {
        s.status = 'cancelled';
        try {
          s.child.kill('SIGTERM');
        } catch {}
        loginSessions.delete(sid);
      }
      const r = await runHs(['auth', 'login', '--code', codeInput], {
        json: true,
        timeoutMs: 25000,
      });
      return sendHsResult(res, r);
    }

    if (method === 'POST' && pathname === '/api/auth/refresh') {
      const r = await runHs(['auth', 'refresh'], { json: true, timeoutMs: 20000 });
      return sendHsResult(res, r);
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      const r = await runHs(['auth', 'logout'], { json: true, timeoutMs: 10000 });
      return sendHsResult(res, r);
    }

    // ────────── ACCOUNT & BILLING ──────────
    if (method === 'GET' && pathname === '/api/account') {
      const args = ['account'];
      if (q.get('locale')) args.push('--locale', q.get('locale'));
      const r = await runHs(args, { json: true, timeoutMs: 20000 });
      return sendHsResult(res, r);
    }

    if (method === 'GET' && pathname === '/api/account/bill') {
      const args = ['account', 'bill'];
      if (q.get('pid')) args.push('--pid', q.get('pid'));
      if (q.get('run')) {
        args.push('--run', q.get('run'));
      } else {
        if (q.get('limit')) args.push('--limit', q.get('limit'));
        if (q.get('type')) args.push('--type', q.get('type'));
      }
      const r = await runHs(args, { json: true, timeoutMs: 25000 });
      return sendHsResult(res, r);
    }

    // ────────── FLOWS ──────────
    if (method === 'GET' && pathname === '/api/flows') {
      const args = ['flow', 'ls'];
      if (q.get('mine') === '1') {
        args.push('--mine');
        if (q.get('state')) args.push('--state', q.get('state'));
        if (q.get('limit')) args.push('--limit', q.get('limit'));
      }
      if (q.get('search')) args.push('--search', q.get('search'));
      const r = await runHs(args, { json: true, timeoutMs: 25000 });
      return sendHsResult(res, r);
    }

    if (method === 'GET' && pathname === '/api/flows-meta/specs') {
      const r = await runHs(['flow', 'specs'], { json: true, timeoutMs: 15000 });
      return sendHsResult(res, r);
    }

    if (method === 'GET' && pathname === '/api/flows-meta/fields') {
      const r = await runHs(['flow', 'fields'], { json: true, timeoutMs: 15000 });
      return sendHsResult(res, r);
    }

    if (method === 'GET' && /^\/api\/flows\/[^/]+$/.test(pathname)) {
      const id = decodeURIComponent(pathname.split('/')[3]);
      const r = await runHs(['flow', 'show', id], { json: true, timeoutMs: 20000 });
      return sendHsResult(res, r);
    }

    if (method === 'DELETE' && /^\/api\/flows\/[^/]+$/.test(pathname)) {
      const id = decodeURIComponent(pathname.split('/')[3]);
      const r = await runHs(['flow', 'rm', id], { json: true, timeoutMs: 20000 });
      return sendHsResult(res, r);
    }

    if (method === 'POST' && pathname === '/api/flows/init') {
      const b = await readJsonBody(req);
      const args = ['flow', 'init'];
      if (b.directory) args.push(String(b.directory));
      if (b.name) args.push('--name', String(b.name));
      if (b.template) args.push('--template', String(b.template));
      if (b.noInstall) args.push('--no-install');
      const r = await runHs(args, { json: true, timeoutMs: 120000 });
      return sendHsResult(res, r);
    }

    if (method === 'POST' && pathname === '/api/flows/pack') {
      const b = await readJsonBody(req);
      const args = ['flow', 'pack'];
      if (b.dir) args.push('--dir', String(b.dir));
      const r = await runHs(args, { json: true, timeoutMs: 120000 });
      return sendHsResult(res, r);
    }

    if (method === 'POST' && pathname === '/api/flows/upgrade-check') {
      const b = await readJsonBody(req);
      const args = ['flow', 'upgrade', '--check'];
      if (b.dir) args.push('--dir', String(b.dir));
      const r = await runHs(args, { json: true, timeoutMs: 30000 });
      return sendHsResult(res, r);
    }

    // ────────── PROJECTS ──────────
    if (method === 'GET' && pathname === '/api/projects') {
      const args = ['project', 'ls', '--limit', q.get('limit') || '30'];
      const r = await runHs(args, { json: true, timeoutMs: 25000 });
      return sendHsResult(res, r);
    }

    if (method === 'POST' && pathname === '/api/projects') {
      const b = await readJsonBody(req);
      const args = ['project', 'create'];
      if (b.flowId) args.push('--flow', String(b.flowId));
      if (b.inputMode === 'audio' && b.audio) {
        args.push('--audio', String(b.audio));
        if (b.transcript) args.push('--transcript', String(b.transcript));
      } else if (b.script) {
        args.push('--script', String(b.script));
      } else {
        return sendJson(res, 400, {
          ok: false,
          error: { code: 'INVALID_INPUT', message: '请提供视频文稿 (--script) 或配音音频 (--audio)' },
        });
      }
      if (b.voice) args.push('--voice', String(b.voice));
      if (b.aspect) args.push('--aspect', String(b.aspect));
      if (b.locale) args.push('--locale', String(b.locale));
      if (b.fast && !b.flowId) args.push('--fast');
      if (b.preferenceId) {
        args.push('--preference-id', String(b.preferenceId));
      } else if (b.preference) {
        args.push('--preference', String(b.preference));
      }
      if (Array.isArray(b.materials)) {
        for (const m of b.materials) {
          if (m) args.push('--material', String(m));
        }
      }
      if (Array.isArray(b.folders)) {
        for (const f of b.folders) {
          if (f) args.push('--folder', String(f));
        }
      }
      const r = await runHs(args, { json: true, timeoutMs: 90000 });
      return sendHsResult(res, r);
    }

    // Project-scoped routes: /api/projects/:pid/...
    const projMatch = pathname.match(/^\/api\/projects\/([^/]+)(\/.*)?$/);
    if (projMatch) {
      const pid = decodeURIComponent(projMatch[1]);
      const sub = projMatch[2] || '';

      if (method === 'GET' && sub === '') {
        const r = await runHs(['project', 'show', pid], { json: true, pidRequired: true });
        return sendHsResult(res, r);
      }

      if (method === 'GET' && sub === '/timeline') {
        const r = await runHs(['project', 'show', pid, '--timeline'], {
          json: true,
          pidRequired: true,
        });
        return sendHsResult(res, r);
      }

      if (method === 'DELETE' && sub === '') {
        const r = await runHs(['project', 'rm', pid], { json: true, pidRequired: true });
        return sendHsResult(res, r);
      }

      if (method === 'POST' && sub === '/use') {
        const r = await runHs(['use', pid], { json: true });
        return sendHsResult(res, r);
      }

      if (method === 'POST' && sub === '/wait') {
        const b = await readJsonBody(req);
        const deadline = Math.min(Math.max(Number(b.deadline || 30), 5), 180);
        const r = await runHs(['wait', '--pid', pid, '--deadline', String(deadline)], {
          json: true,
          pidRequired: true,
          timeoutMs: (deadline + 15) * 1000,
        });
        return sendHsResult(res, r);
      }

      // Fast queue
      if (method === 'GET' && sub === '/fast') {
        const r = await runHs(['fast', '--pid', pid], { json: true, pidRequired: true });
        return sendHsResult(res, r);
      }

      if (method === 'POST' && sub === '/fast') {
        const b = await readJsonBody(req);
        const args = ['fast', b.action === 'off' ? 'off' : 'on', '--pid', pid];
        if (b.action !== 'off' && b.estimate) args.push('--estimate');
        const r = await runHs(args, { json: true, pidRequired: true });
        return sendHsResult(res, r);
      }

      // Plan
      if (method === 'GET' && sub === '/plan') {
        const r = await runHs(['plan', 'show', '--pid', pid], { json: true, pidRequired: true });
        return sendHsResult(res, r);
      }

      if (method === 'POST' && sub === '/plan/confirm') {
        const b = await readJsonBody(req);
        const args = ['plan', 'confirm', '--pid', pid];
        if (b.estimate) args.push('--estimate');
        const r = await runHs(args, { json: true, pidRequired: true, timeoutMs: 90000 });
        return sendHsResult(res, r);
      }

      // Chat
      if (method === 'GET' && sub === '/chat/history') {
        const args = ['chat', 'history', '--pid', pid, '--limit', q.get('limit') || '30'];
        if (q.get('before')) args.push('--before', q.get('before'));
        const r = await runHs(args, { json: true, pidRequired: true });
        return sendHsResult(res, r);
      }

      if (method === 'POST' && sub === '/chat/answer') {
        const b = await readJsonBody(req);
        const args = ['chat', 'answer', '--pid', pid];
        if (b.videoGeneration) {
          args.push('--video-generation', JSON.stringify(b.videoGeneration));
        } else if (Array.isArray(b.answers) && b.answers.length > 0) {
          for (const a of b.answers) args.push(String(a));
          if (b.raw) args.push('--raw');
        } else if (b.answer) {
          args.push(String(b.answer));
          if (b.raw) args.push('--raw');
        }
        if (Array.isArray(b.attachments)) {
          for (const att of b.attachments) {
            if (att) args.push('--attach', String(att));
          }
        }
        const r = await runHs(args, { json: true, pidRequired: true, timeoutMs: 90000 });
        return sendHsResult(res, r);
      }

      if (method === 'POST' && sub === '/chat/send') {
        const b = await readJsonBody(req);
        const args = ['chat', 'send', '--pid', pid];
        if (b.clip) args.push('--clip', String(b.clip));
        else if (b.animation) args.push('--animation', String(b.animation));
        if (b.delivery) args.push('--delivery', String(b.delivery));
        if (Array.isArray(b.attachments)) {
          for (const att of b.attachments) {
            if (att) args.push('--attach', String(att));
          }
        }
        args.push(String(b.message || ''));
        const r = await runHs(args, { json: true, pidRequired: true, timeoutMs: 90000 });
        return sendHsResult(res, r);
      }

      if (method === 'POST' && sub === '/chat/retry') {
        const r = await runHs(['chat', 'retry', '--pid', pid], { json: true, pidRequired: true });
        return sendHsResult(res, r);
      }

      if (method === 'GET' && sub === '/chat/queue') {
        const r = await runHs(['chat', 'queue', '--pid', pid], { json: true, pidRequired: true });
        return sendHsResult(res, r);
      }

      const queueItemMatch = sub.match(/^\/chat\/queue\/([^/]+)$/);
      if (method === 'POST' && queueItemMatch) {
        const item = decodeURIComponent(queueItemMatch[1]);
        const b = await readJsonBody(req);
        const args = ['chat', 'queue', item, '--pid', pid];
        if (b.action === 'remove') args.push('--remove');
        else if (b.action === 'steer') args.push('--steer');
        else if (b.text) args.push('--text', String(b.text));
        const r = await runHs(args, { json: true, pidRequired: true });
        return sendHsResult(res, r);
      }

      // Clips
      if (method === 'GET' && sub === '/clips') {
        const r = await runHs(['clip', 'ls', '--pid', pid], { json: true, pidRequired: true });
        return sendHsResult(res, r);
      }

      if (method === 'POST' && sub === '/clips/add') {
        const b = await readJsonBody(req);
        const args = ['clip', 'add', '--text', String(b.text || ''), '--pid', pid];
        if (b.after) args.push('--after', String(b.after));
        else if (b.before) args.push('--before', String(b.before));
        const r = await runHs(args, { json: true, pidRequired: true, timeoutMs: 90000 });
        return sendHsResult(res, r);
      }

      if (method === 'GET' && sub === '/srt') {
        const r = await runHs(['clip', 'srt', '--pid', pid], {
          json: false,
          pidRequired: true,
        });
        if (!r.ok) return sendHsResult(res, r);
        res.writeHead(200, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="huasheng-${pid}.srt"`,
        });
        return res.end(r.stdout);
      }

      const clipMatch = sub.match(/^\/clips\/([^/]+)(\/.*)?$/);
      if (clipMatch) {
        const clip = decodeURIComponent(clipMatch[1]);
        const csub = clipMatch[2] || '';

        if (method === 'GET' && csub === '') {
          const r = await runHs(['clip', 'show', clip, '--pid', pid], {
            json: true,
            pidRequired: true,
          });
          return sendHsResult(res, r);
        }

        if (method === 'DELETE' && csub === '') {
          const r = await runHs(['clip', 'rm', clip, '--pid', pid], {
            json: true,
            pidRequired: true,
            timeoutMs: 90000,
          });
          return sendHsResult(res, r);
        }

        if (method === 'POST' && csub === '/edit') {
          const b = await readJsonBody(req);
          const args = ['clip', 'edit', clip, '--pid', pid];
          if (b.text !== undefined && b.text !== null) args.push('--text', String(b.text));
          if (Array.isArray(b.say)) {
            for (const pair of b.say) {
              if (pair) args.push('--say', String(pair));
            }
          }
          const r = await runHs(args, { json: true, pidRequired: true, timeoutMs: 90000 });
          return sendHsResult(res, r);
        }

        if (method === 'POST' && csub === '/split') {
          const b = await readJsonBody(req);
          const r = await runHs(
            ['clip', 'split', clip, '--at', String(b.at || 1), '--pid', pid],
            { json: true, pidRequired: true, timeoutMs: 90000 }
          );
          return sendHsResult(res, r);
        }

        if (method === 'POST' && csub === '/merge') {
          const b = await readJsonBody(req);
          const r = await runHs(
            ['clip', 'merge', clip, '--into', String(b.into), '--pid', pid],
            { json: true, pidRequired: true, timeoutMs: 90000 }
          );
          return sendHsResult(res, r);
        }

        if (method === 'POST' && csub === '/retry') {
          const r = await runHs(['clip', 'retry', clip, '--pid', pid], {
            json: true,
            pidRequired: true,
            timeoutMs: 90000,
          });
          return sendHsResult(res, r);
        }

        if (method === 'POST' && csub === '/dub') {
          const b = await readJsonBody(req);
          const args = ['clip', 'dub', clip, '--pid', pid];
          if (b.undo) args.push('--undo');
          else if (b.text) args.push('--text', String(b.text));
          const r = await runHs(args, { json: true, pidRequired: true, timeoutMs: 90000 });
          return sendHsResult(res, r);
        }

        if (method === 'GET' && csub === '/candidates') {
          const args = ['clip', 'candidates', clip, '--pid', pid];
          if (q.get('from')) args.push('--from', q.get('from'));
          if (q.get('like')) args.push('--like', q.get('like'));
          if (q.get('captions') === '1') args.push('--captions');
          const r = await runHs(args, { json: true, pidRequired: true, timeoutMs: 45000 });
          return sendHsResult(res, r);
        }

        if (method === 'POST' && csub === '/pick') {
          const b = await readJsonBody(req);
          const args = ['clip', 'pick', clip, '--pid', pid];
          if (b.candidate) {
            args.push('--candidate', String(b.candidate));
          } else if (b.file) {
            args.push('--file', String(b.file));
            if (b.start !== undefined && b.start !== '') args.push('--start', String(b.start));
          }
          const r = await runHs(args, { json: true, pidRequired: true, timeoutMs: 120000 });
          return sendHsResult(res, r);
        }
      }

      // AI Video Generate
      if (method === 'POST' && sub === '/video/generate') {
        const b = await readJsonBody(req);
        const args = [
          'video',
          'generate',
          '--pid',
          pid,
          '--clip',
          String(b.clip),
          '--spec',
          JSON.stringify(b.spec),
        ];
        if (b.estimate) args.push('--estimate');
        const r = await runHs(args, { json: true, pidRequired: true, timeoutMs: 60000 });
        return sendHsResult(res, r);
      }

      // Motion Graphics
      if (method === 'GET' && sub === '/mg') {
        const r = await runHs(['mg', 'ls', '--pid', pid], { json: true, pidRequired: true });
        return sendHsResult(res, r);
      }

      if (method === 'POST' && sub === '/mg/action') {
        const b = await readJsonBody(req);
        let args = [];
        if (b.action === 'show' || b.action === 'hide' || b.action === 'rm') {
          args = ['mg', b.action, String(b.id), '--pid', pid];
        } else if (b.action === 'add') {
          args = ['mg', 'add', '--clip', String(b.clip), '--pid', pid];
          if (b.prompt) args.push(String(b.prompt));
        } else if (b.action === 'edit') {
          args = ['mg', 'edit', String(b.id), String(b.prompt || ''), '--pid', pid];
        } else {
          return sendJson(res, 400, { ok: false, error: { code: 'INVALID_INPUT', message: '未知动效操作' } });
        }
        const r = await runHs(args, { json: true, pidRequired: true, timeoutMs: 60000 });
        return sendHsResult(res, r);
      }

      // Style
      if (method === 'GET' && sub === '/style') {
        const args = ['style'];
        if (q.get('item')) args.push(q.get('item'));
        args.push('--pid', pid);
        const r = await runHs(args, { json: true, pidRequired: true });
        return sendHsResult(res, r);
      }

      if (method === 'POST' && sub === '/style') {
        const b = await readJsonBody(req);
        const args = ['style', String(b.item), String(b.value), '--pid', pid];
        if (b.estimate && b.item === 'voice') args.push('--estimate');
        if (b.preview && b.item === 'speed') {
          args.push('--preview');
          if (b.clip) args.push('--clip', String(b.clip));
        }
        const r = await runHs(args, { json: true, pidRequired: true, timeoutMs: 90000 });
        return sendHsResult(res, r);
      }

      // History
      if (method === 'GET' && sub === '/history') {
        const r = await runHs(['history', 'ls', '--pid', pid], { json: true, pidRequired: true });
        return sendHsResult(res, r);
      }

      const histShowMatch = sub.match(/^\/history\/([^/]+)$/);
      if (method === 'GET' && histShowMatch) {
        const ver = decodeURIComponent(histShowMatch[1]);
        const r = await runHs(['history', 'show', ver, '--pid', pid], {
          json: true,
          pidRequired: true,
        });
        return sendHsResult(res, r);
      }

      if (method === 'POST' && sub === '/history/action') {
        const b = await readJsonBody(req);
        const args = ['history', String(b.action)];
        if (b.action === 'goto' && b.version) args.push(String(b.version));
        args.push('--pid', pid);
        const r = await runHs(args, { json: true, pidRequired: true, timeoutMs: 60000 });
        return sendHsResult(res, r);
      }

      // Tasks
      if (method === 'GET' && sub === '/tasks') {
        const r = await runHs(['task', 'ls', '--pid', pid], { json: true, pidRequired: true });
        return sendHsResult(res, r);
      }

      if (method === 'POST' && sub === '/tasks/action') {
        const b = await readJsonBody(req);
        let args = ['task', String(b.action)];
        if (b.all && b.action === 'stop') {
          args.push('--all');
        } else if (b.task) {
          args.push(String(b.task));
        }
        args.push('--pid', pid);
        if (b.action === 'wait') {
          args.push('--deadline', String(b.deadline || 30));
        }
        const r = await runHs(args, { json: true, pidRequired: true, timeoutMs: 90000 });
        return sendHsResult(res, r);
      }

      // Export
      if (method === 'POST' && sub === '/export') {
        const b = await readJsonBody(req);
        const args = ['export', '--pid', pid];
        if (b.noWait) args.push('--no-wait');
        if (b.taskId) {
          args.push('--task', String(b.taskId));
        } else {
          if (b.watermark) args.push('--watermark');
          if (b.aiMark === true) args.push('--ai-mark');
          if (b.aiMark === false) args.push('--no-ai-mark');
        }
        const outName = safeFileName(b.filename || `huasheng-${pid}-${Date.now()}.mp4`, `huasheng-${pid}.mp4`);
        const outPath = path.join(EXPORTS_DIR, outName.endsWith('.mp4') ? outName : `${outName}.mp4`);
        args.push('--out', outPath);
        if (b.deadline) args.push('--deadline', String(b.deadline));
        const r = await runHs(args, {
          json: true,
          pidRequired: true,
          timeoutMs: b.noWait ? 30000 : 300000,
        });
        if (r.ok && r.data && typeof r.data === 'object') {
          r.data._localFile = path.basename(outPath);
        }
        return sendHsResult(res, r);
      }

      // Publish
      if (method === 'POST' && sub === '/publish') {
        const b = await readJsonBody(req);
        const args = ['publish', '--pid', pid];
        if (b.submit) args.push('--submit');
        if (b.title) args.push('--title', String(b.title));
        if (b.tag) args.push('--tag', String(b.tag));
        if (b.cover) args.push('--cover', String(b.cover));
        if (b.taskId) args.push('--task', String(b.taskId));
        if (b.watermark) args.push('--watermark');
        if (b.aiLabel === 'on' || b.aiLabel === 'off') args.push('--ai-label', b.aiLabel);
        const r = await runHs(args, { json: true, pidRequired: true, timeoutMs: 90000 });
        return sendHsResult(res, r);
      }
    }

    // ────────── VIDEO MODELS ──────────
    if (method === 'GET' && pathname === '/api/video/models') {
      const r = await runHs(['video', 'models'], { json: true, timeoutMs: 20000 });
      return sendHsResult(res, r);
    }

    // ────────── MATERIALS, PREFS, VOICES ──────────
    if (method === 'GET' && pathname === '/api/materials') {
      const args = ['material', 'ls'];
      if (q.get('uploads') === '1') args.push('--uploads');
      else if (q.get('folder')) args.push('--folder', q.get('folder'));
      if (q.get('status')) args.push('--status', q.get('status'));
      args.push('--limit', q.get('limit') || '50');
      const r = await runHs(args, { json: true, timeoutMs: 25000 });
      return sendHsResult(res, r);
    }

    if (method === 'POST' && pathname === '/api/materials/add') {
      const b = await readJsonBody(req);
      const refs = Array.isArray(b.refs) ? b.refs.filter(Boolean) : b.ref ? [b.ref] : [];
      if (refs.length === 0) {
        return sendJson(res, 400, {
          ok: false,
          error: { code: 'INVALID_INPUT', message: '请提供素材文件路径、公开 URL 或上传 ID' },
        });
      }
      const args = ['material', 'add', ...refs.map(String)];
      if (b.folder && b.folder !== '0') args.push('--folder', String(b.folder));
      if (b.name) args.push('--name', String(b.name));
      if (b.estimate) args.push('--estimate');
      const r = await runHs(args, { json: true, timeoutMs: 180000 });
      return sendHsResult(res, r);
    }

    if (method === 'DELETE' && pathname === '/api/materials') {
      const b = await readJsonBody(req);
      const ids = Array.isArray(b.ids) ? b.ids.map(String) : b.id ? [String(b.id)] : [];
      const r = await runHs(['material', 'rm', ...ids], { json: true, timeoutMs: 30000 });
      return sendHsResult(res, r);
    }

    if (method === 'POST' && pathname === '/api/materials/folder') {
      const b = await readJsonBody(req);
      let args = [];
      if (b.action === 'mkdir') args = ['material', 'mkdir', String(b.name)];
      else if (b.action === 'rename') args = ['material', 'rename', String(b.folder), String(b.name)];
      else if (b.action === 'rmdir') args = ['material', 'rmdir', String(b.folder)];
      else if (b.action === 'mv') args = ['material', 'mv', ...(b.ids || []).map(String), '--to', String(b.to || '0')];
      const r = await runHs(args, { json: true, timeoutMs: 25000 });
      return sendHsResult(res, r);
    }

    if (method === 'GET' && pathname === '/api/prefs') {
      const r = await runHs(['pref', 'ls'], { json: true, timeoutMs: 15000 });
      return sendHsResult(res, r);
    }

    if (method === 'POST' && pathname === '/api/prefs') {
      const b = await readJsonBody(req);
      let args = [];
      if (b.action === 'add') args = ['pref', 'add', String(b.name), String(b.content)];
      else if (b.action === 'edit') {
        args = ['pref', 'edit', String(b.id)];
        if (b.name) args.push('--name', String(b.name));
        if (b.content) args.push('--content', String(b.content));
      } else if (b.action === 'rm') args = ['pref', 'rm', String(b.id)];
      const r = await runHs(args, { json: true, timeoutMs: 20000 });
      return sendHsResult(res, r);
    }

    if (method === 'GET' && pathname === '/api/voices') {
      const args = ['voice', 'ls'];
      if (q.get('search')) args.push('--search', q.get('search'));
      const r = await runHs(args, { json: true, timeoutMs: 20000 });
      return sendHsResult(res, r);
    }

    // ────────── OFFLINE DOCS ──────────
    if (method === 'GET' && pathname === '/api/docs') {
      const lang = q.get('lang') === 'en' ? 'en' : 'zh';
      const r = await runHs(['docs', 'list', '--lang', lang], { json: true, timeoutMs: 10000 });
      return sendHsResult(res, r);
    }

    if (method === 'GET' && pathname === '/api/docs/read') {
      const lang = q.get('lang') === 'en' ? 'en' : 'zh';
      const topic = q.get('topic') || 'overview';
      const r = await runHs(['docs', 'read', topic, '--lang', lang], { json: true, timeoutMs: 10000 });
      return sendHsResult(res, r);
    }

    // ────────── CLI CONSOLE & HISTORY ──────────
    if (method === 'GET' && pathname === '/api/cli/history') {
      return sendJson(res, 200, { ok: true, items: getCommandHistory() });
    }

    if (method === 'DELETE' && pathname === '/api/cli/history') {
      clearCommandHistory();
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/cli/run') {
      const b = await readJsonBody(req);
      const args = Array.isArray(b.args) ? b.args.map(String) : tokenizeArgs(b.command);
      if (args.length === 0) {
        return sendJson(res, 400, {
          ok: false,
          error: { code: 'INVALID_INPUT', message: '请输入 hs 子命令，例如 version 或 flow ls' },
        });
      }
      // Prevent launching interactive-only or daemon subcommands in sync console
      const blocked = new Set(['mcp']);
      if (blocked.has(args[0]) || (args[0] === 'flow' && (args[1] === 'dev' || args[1] === 'shell'))) {
        return sendJson(res, 400, {
          ok: false,
          error: {
            code: 'INTERACTIVE_UNSUPPORTED',
            message: `命令 "${args.join(' ')}" 是交互/常驻服务命令，请在系统终端中直接运行。`,
          },
        });
      }
      const wantJson = b.json !== false && args[0] !== 'help';
      const r = await runHs(args, { json: wantJson, timeoutMs: 60000 });
      return sendJson(res, 200, {
        ok: r.ok,
        exitCode: r.exitCode,
        data: r.data,
        error: r.error,
        stdout: r.stdout,
        stderr: r.stderr,
        cmd: r.cmd,
        durationMs: r.durationMs,
      });
    }

    // ────────── SSE: LIVE HISTORY FEED ──────────
    if (method === 'GET' && pathname === '/api/stream/history') {
      const send = setupSse(res);
      send('init', { items: getCommandHistory().slice(0, 40) });
      const unsub = subscribeHistory((entry) => send('entry', entry));
      const hb = setInterval(() => {
        if (!res.writableEnded) res.write(': ping\n\n');
      }, 20000);
      req.on('close', () => {
        clearInterval(hb);
        unsub();
      });
      return;
    }

    // ────────── SSE: LIVE CHAT WATCH ──────────
    if (method === 'GET' && pathname === '/api/stream/chat-watch') {
      const pid = q.get('pid');
      if (!pid) {
        return sendJson(res, 400, { ok: false, error: { code: 'INVALID_INPUT', message: '缺少 pid' } });
      }
      const send = setupSse(res);
      const args = ['chat', 'watch', '--pid', pid, '--live'];
      if (q.get('deadline')) args.push('--deadline', q.get('deadline'));
      const { child, displayCmd, id } = spawnHsStream(args, { pidRequired: true, progress: true });
      activeStreams.set(id, child);
      send('meta', { id, cmd: displayCmd });

      let outBuf = '';
      child.stdout.on('data', (chunk) => {
        outBuf += chunk.toString('utf8');
        const lines = outBuf.split(/\r?\n/);
        outBuf = lines.pop() || '';
        for (const line of lines) {
          const t = line.trim();
          if (!t) continue;
          try {
            send('event', JSON.parse(t));
          } catch {
            send('log', { stream: 'stdout', text: t });
          }
        }
      });

      child.stderr.on('data', (chunk) => {
        const text = chunk.toString('utf8').trim();
        if (text) send('log', { stream: 'stderr', text });
      });

      child.on('close', (code) => {
        activeStreams.delete(id);
        if (outBuf.trim()) {
          try {
            send('event', JSON.parse(outBuf.trim()));
          } catch {
            send('log', { stream: 'stdout', text: outBuf.trim() });
          }
        }
        send('done', { exitCode: code ?? -1 });
        res.end();
      });

      req.on('close', () => {
        activeStreams.delete(id);
        try {
          child.kill('SIGTERM');
        } catch {}
      });
      return;
    }

    // ────────── SSE: ONE-CLICK MAKE STREAM ──────────
    if (method === 'POST' && pathname === '/api/stream/make') {
      const b = await readJsonBody(req);
      const args = ['make'];
      if (b.pid) {
        args.push('--pid', String(b.pid));
      } else {
        if (b.flowId) args.push('--flow', String(b.flowId));
        if (b.inputMode === 'audio' && b.audio) {
          args.push('--audio', String(b.audio));
          if (b.transcript) args.push('--transcript', String(b.transcript));
        } else if (b.script) {
          args.push('--script', String(b.script));
        }
        if (b.voice) args.push('--voice', String(b.voice));
        if (b.aspect) args.push('--aspect', String(b.aspect));
        if (b.locale) args.push('--locale', String(b.locale));
        if (b.fast && !b.flowId) args.push('--fast');
        if (b.mode && !b.flowId) args.push('--mode', String(b.mode));
        if (b.preferenceId) args.push('--preference-id', String(b.preferenceId));
        else if (b.preference) args.push('--preference', String(b.preference));
        if (Array.isArray(b.materials)) {
          for (const m of b.materials) if (m) args.push('--material', String(m));
        }
      }
      if (b.exportOut) {
        const fname = safeFileName(b.outFilename || `make-${Date.now()}.mp4`, 'output.mp4');
        args.push('--out', path.join(EXPORTS_DIR, fname.endsWith('.mp4') ? fname : `${fname}.mp4`));
        if (b.watermark) args.push('--watermark');
        if (b.aiMark === false) args.push('--no-ai-mark');
      }

      const send = setupSse(res);
      const { child, displayCmd, id } = spawnHsStream(args, { progress: true });
      activeStreams.set(id, child);
      send('meta', { id, cmd: displayCmd });

      let stdoutAll = '';
      let stderrBuf = '';

      child.stdout.on('data', (chunk) => {
        stdoutAll += chunk.toString('utf8');
      });

      child.stderr.on('data', (chunk) => {
        stderrBuf += chunk.toString('utf8');
        const lines = stderrBuf.split(/\r?\n/);
        stderrBuf = lines.pop() || '';
        for (const line of lines) {
          const t = line.trim();
          if (!t) continue;
          try {
            send('progress', JSON.parse(t));
          } catch {
            send('log', { stream: 'stderr', text: t });
          }
        }
      });

      child.on('close', (code) => {
        activeStreams.delete(id);
        const result = parseHsJson(stdoutAll);
        const trailingErr = parseHsJson(stderrBuf);
        send('done', {
          exitCode: code ?? -1,
          ok: code === 0,
          data: result,
          error: code === 0 ? null : trailingErr?.error || result?.error || { code: `EXIT_${code}`, message: stderrBuf || stdoutAll },
        });
        res.end();
      });

      req.on('close', () => {
        activeStreams.delete(id);
        try {
          child.kill('SIGTERM');
        } catch {}
      });
      return;
    }

    // ────────── FILE UPLOAD & EXPORTS DOWNLOAD ──────────
    if (method === 'POST' && pathname === '/api/upload') {
      const rawName = decodeURIComponent(req.headers['x-filename'] || 'upload.bin');
      const safe = safeFileName(rawName, 'upload.bin');
      const storedName = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}-${safe}`;
      const fullPath = path.join(UPLOADS_DIR, storedName);

      await new Promise((resolve, reject) => {
        const ws = fs.createWriteStream(fullPath);
        req.pipe(ws);
        ws.on('finish', resolve);
        ws.on('error', reject);
        req.on('error', reject);
      });
      const stat = fs.statSync(fullPath);
      return sendJson(res, 200, {
        ok: true,
        filename: safe,
        path: fullPath,
        bytes: stat.size,
      });
    }

    if (method === 'GET' && pathname === '/api/exports') {
      const files = fs
        .readdirSync(EXPORTS_DIR)
        .filter((f) => !f.startsWith('.'))
        .map((f) => {
          const st = fs.statSync(path.join(EXPORTS_DIR, f));
          return { name: f, bytes: st.size, mtime: st.mtime.toISOString() };
        })
        .sort((a, b) => b.mtime.localeCompare(a.mtime));
      return sendJson(res, 200, { ok: true, dir: EXPORTS_DIR, files, data: { dir: EXPORTS_DIR, files } });
    }

    if (method === 'POST' && pathname === '/api/exports/open-folder') {
      try {
        if (process.platform === 'win32') {
          spawn('explorer.exe', [EXPORTS_DIR], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
        } else if (process.platform === 'darwin') {
          spawn('open', [EXPORTS_DIR], { detached: true, stdio: 'ignore' }).unref();
        } else {
          spawn('xdg-open', [EXPORTS_DIR], { detached: true, stdio: 'ignore' }).unref();
        }
        return sendJson(res, 200, { ok: true, dir: EXPORTS_DIR });
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: { code: 'OPEN_FAILED', message: err.message } });
      }
    }

    if (method === 'GET' && pathname === '/api/exports/download') {
      const fname = path.basename(q.get('file') || '');
      const full = path.join(EXPORTS_DIR, fname);
      if (!fname || !fs.existsSync(full)) {
        return sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: '导出文件不存在' } });
      }
      const stat = fs.statSync(full);
      const ext = path.extname(fname).toLowerCase();
      const mime =
        ext === '.mp4' ? 'video/mp4' : ext === '.srt' ? 'text/plain; charset=utf-8' : 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': stat.size,
        'Content-Disposition': `attachment; filename="${encodeURIComponent(fname)}"`,
      });
      fs.createReadStream(full).pipe(res);
      return;
    }

    return sendJson(res, 404, {
      ok: false,
      error: { code: 'NOT_FOUND', message: `未知接口: ${method} ${pathname}` },
    });
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      error: { code: 'SERVER_ERROR', message: err?.message || '服务器内部错误' },
    });
  }
}
