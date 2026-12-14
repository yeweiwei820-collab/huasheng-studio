import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const MAX_HISTORY = 150;
const commandHistory = [];
const historySubscribers = new Set();

function candidateBinPaths() {
  const home = os.homedir();
  const isWin = process.platform === 'win32';
  const list = [];
  if (process.env.HS_BIN) list.push(process.env.HS_BIN);
  if (isWin) {
    if (process.env.LOCALAPPDATA) {
      list.push(path.join(process.env.LOCALAPPDATA, 'hs', 'hs.exe'));
      list.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'hs', 'hs.exe'));
    }
    list.push(path.join(home, '.hs', 'bin', 'hs.exe'));
    list.push(path.join(home, '.local', 'bin', 'hs.exe'));
    list.push('hs.exe', 'hs');
  } else {
    list.push(path.join(home, '.local', 'bin', 'hs'));
    list.push(path.join(home, '.hs', 'bin', 'hs'));
    list.push('/usr/local/bin/hs');
    list.push('/opt/homebrew/bin/hs');
    list.push('hs');
  }
  return list;
}

let cachedHsBin = null;

export function resolveHsBin(force = false) {
  if (cachedHsBin && !force) return cachedHsBin;
  for (const candidate of candidateBinPaths()) {
    if (candidate.includes(path.sep) || candidate.includes('/')) {
      try {
        if (fs.existsSync(candidate)) {
          cachedHsBin = candidate;
          return cachedHsBin;
        }
      } catch {
        // continue
      }
    } else {
      const probe = spawnSync(candidate, ['version'], {
        encoding: 'utf8',
        timeout: 4000,
        shell: false,
      });
      if (!probe.error && probe.status === 0) {
        cachedHsBin = candidate;
        return cachedHsBin;
      }
    }
  }
  return null;
}

export function formatArgsForDisplay(args) {
  return (
    'hs ' +
    args
      .map((a) => {
        const s = String(a);
        if (s.length > 120) {
          return JSON.stringify(s.slice(0, 117) + '...');
        }
        return /[\s"'`$\\|;&<>()]/.test(s) ? JSON.stringify(s) : s;
      })
      .join(' ')
  );
}

function recordExecution(entry) {
  commandHistory.unshift(entry);
  if (commandHistory.length > MAX_HISTORY) {
    commandHistory.length = MAX_HISTORY;
  }
  for (const fn of historySubscribers) {
    try {
      fn(entry);
    } catch {
      // ignore subscriber errors
    }
  }
}

export function getCommandHistory() {
  return commandHistory;
}

export function clearCommandHistory() {
  commandHistory.length = 0;
}

export function subscribeHistory(fn) {
  historySubscribers.add(fn);
  return () => historySubscribers.delete(fn);
}

/**
 * Try to parse JSON from hs stdout or stderr.
 * Handles multi-line JSON objects and trailing error JSON objects.
 */
export function parseHsJson(raw) {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    // Try extracting the last JSON object block (e.g. stderr with preceding progress lines)
    const lines = trimmed.split(/\r?\n/);
    for (let i = lines.length - 1; i >= 0; i--) {
      const slice = lines.slice(i).join('\n').trim();
      if (slice.startsWith('{') || slice.startsWith('[')) {
        try {
          return JSON.parse(slice);
        } catch {
          // keep scanning upwards
        }
      }
    }
    return null;
  }
}

export function parseNdjsonLines(raw) {
  if (!raw) return [];
  const events = [];
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    try {
      events.push(JSON.parse(t));
    } catch {
      // ignore non-json lines
    }
  }
  return events;
}

function buildEnv(extraEnv = {}) {
  const home = os.homedir();
  const extraPath = [
    path.join(home, '.local', 'bin'),
    path.join(home, '.hs', 'bin'),
    '/usr/local/bin',
  ].join(path.delimiter);

  return {
    ...process.env,
    PATH: process.env.PATH ? `${extraPath}${path.delimiter}${process.env.PATH}` : extraPath,
    NO_COLOR: '1',
    HS_NO_UPDATE_CHECK: '1',
    ...extraEnv,
  };
}

/**
 * Execute an hs CLI command and capture structured JSON/text output.
 */
export function runHs(args, options = {}) {
  const {
    json = true,
    timeoutMs = 120000,
    pidRequired = false,
    progress = false,
    cwd = process.cwd(),
    env = {},
    record = true,
  } = options;

  const bin = resolveHsBin();
  const fullArgs = [...args];
  if (json && !fullArgs.includes('--json')) {
    fullArgs.push('--json');
  }

  const displayCmd = formatArgsForDisplay(fullArgs);
  const id = crypto.randomUUID().slice(0, 8);
  const startedAt = Date.now();

  if (!bin) {
    const errObj = {
      code: 'HS_NOT_INSTALLED',
      message: '未检测到花生命令行 (hs)。请先安装 hs 或设置 HS_BIN 环境变量。',
      retryable: false,
      suggested_action: null,
    };
    const result = {
      ok: false,
      exitCode: 127,
      data: null,
      error: errObj,
      stdout: '',
      stderr: errObj.message,
      events: [],
      cmd: displayCmd,
      durationMs: 0,
    };
    if (record) {
      recordExecution({
        id,
        timestamp: new Date().toISOString(),
        cmd: displayCmd,
        args: fullArgs,
        ok: false,
        exitCode: 127,
        durationMs: 0,
        errorCode: errObj.code,
        summary: errObj.message,
      });
    }
    return Promise.resolve(result);
  }

  return new Promise((resolve) => {
    const childEnv = buildEnv({
      ...(pidRequired ? { HS_PID_REQUIRED: '1' } : {}),
      ...(progress ? { HS_PROGRESS: '1' } : {}),
      ...env,
    });

    const child = spawn(bin, fullArgs, {
      cwd,
      env: childEnv,
      shell: false,
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    let killedByTimeout = false;

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            killedByTimeout = true;
            child.kill('SIGTERM');
          }, timeoutMs)
        : null;

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      const durationMs = Date.now() - startedAt;
      const errObj = {
        code: 'SPAWN_ERROR',
        message: err.message,
        retryable: false,
        suggested_action: null,
      };
      if (record) {
        recordExecution({
          id,
          timestamp: new Date().toISOString(),
          cmd: displayCmd,
          args: fullArgs,
          ok: false,
          exitCode: -1,
          durationMs,
          errorCode: errObj.code,
          summary: errObj.message,
        });
      }
      resolve({
        ok: false,
        exitCode: -1,
        data: null,
        error: errObj,
        stdout,
        stderr,
        events: [],
        cmd: displayCmd,
        durationMs,
      });
    });

    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      const durationMs = Date.now() - startedAt;
      const exitCode = code ?? -1;

      const parsedOut = json ? parseHsJson(stdout) : null;
      const parsedErr = json ? parseHsJson(stderr) : null;
      const events = parseNdjsonLines(stderr);

      let errorObj = null;
      if (exitCode !== 0) {
        if (parsedErr && parsedErr.error) {
          errorObj = parsedErr.error;
        } else if (parsedOut && parsedOut.error) {
          errorObj = parsedOut.error;
        } else if (killedByTimeout) {
          errorObj = {
            code: 'LOCAL_TIMEOUT',
            message: `命令执行超过本地超时 (${Math.round(timeoutMs / 1000)}s)`,
            retryable: true,
            suggested_action: 'retry',
          };
        } else {
          errorObj = {
            code: 'CLI_ERROR',
            message: (stderr || stdout || `命令退出码 ${exitCode}`).trim().slice(0, 600),
            retryable: exitCode === 75,
            suggested_action: exitCode === 8 ? 'login' : exitCode === 75 ? 'retry' : null,
          };
        }
      }

      const ok = exitCode === 0;
      const data = ok ? (json ? parsedOut ?? { raw: stdout.trim() } : { raw: stdout }) : parsedOut;

      if (record) {
        recordExecution({
          id,
          timestamp: new Date().toISOString(),
          cmd: displayCmd,
          args: fullArgs,
          ok,
          exitCode,
          durationMs,
          errorCode: errorObj?.code || null,
          summary: ok
            ? summarizeSuccess(fullArgs, data)
            : errorObj?.message?.slice(0, 140) || `exit ${exitCode}`,
          responsePreview: ok ? data : errorObj,
        });
      }

      resolve({
        ok,
        exitCode,
        data,
        error: errorObj,
        stdout,
        stderr,
        events,
        cmd: displayCmd,
        durationMs,
      });
    });
  });
}

function summarizeSuccess(args, data) {
  if (!data || typeof data !== 'object') return 'OK';
  if (data.version) return `v${data.version}`;
  if (data.mid && data.balance !== undefined) return `余额 ${data.balance} 积分`;
  if (data.mid && data.expires_in_days !== undefined) return `MID ${data.mid} (剩余 ${data.expires_in_days} 天)`;
  if (Array.isArray(data.list)) return `共 ${data.list.length} 条工作流`;
  if (Array.isArray(data.projects)) return `共 ${data.projects.length} 个项目`;
  if (Array.isArray(data.clips)) return `共 ${data.clips.length} 个分镜`;
  if (Array.isArray(data.topics)) return `共 ${data.topics.length} 篇文档`;
  if (Array.isArray(data.voices)) return `共 ${data.voices.length} 个音色`;
  if (data.pid && data.state) return `PID ${data.pid} · ${data.state}`;
  if (data.pid) return `PID ${data.pid}`;
  return 'OK';
}

/**
 * Spawn a streaming hs CLI command (for auth login, make, chat watch, export).
 */
export function spawnHsStream(args, options = {}) {
  const { progress = true, pidRequired = false, env = {} } = options;
  const bin = resolveHsBin();
  if (!bin) {
    throw new Error('HS_NOT_INSTALLED');
  }
  const fullArgs = [...args];
  if (!fullArgs.includes('--json')) fullArgs.push('--json');

  const displayCmd = formatArgsForDisplay(fullArgs);
  const id = crypto.randomUUID().slice(0, 8);
  const startedAt = Date.now();

  const child = spawn(bin, fullArgs, {
    env: buildEnv({
      ...(pidRequired ? { HS_PID_REQUIRED: '1' } : {}),
      ...(progress ? { HS_PROGRESS: '1' } : {}),
      ...env,
    }),
    shell: false,
    windowsHide: true,
  });

  child.on('close', (code) => {
    recordExecution({
      id,
      timestamp: new Date().toISOString(),
      cmd: displayCmd,
      args: fullArgs,
      ok: code === 0,
      exitCode: code ?? -1,
      durationMs: Date.now() - startedAt,
      errorCode: code === 0 ? null : `EXIT_${code}`,
      summary: code === 0 ? '流式任务完成' : `流式任务结束 (exit ${code})`,
    });
  });

  return { child, displayCmd, id };
}
