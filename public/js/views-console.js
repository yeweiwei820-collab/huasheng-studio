import { api, esc, toast, copyText, renderMarkdown } from './api.js';

const PRESET_COMMANDS = [
  { label: '版本信息', cmd: 'version' },
  { label: '登录状态', cmd: 'auth status' },
  { label: '公开工作流列表', cmd: 'flow ls' },
  { label: '工作流 #49 详情', cmd: 'flow show 49' },
  { label: '离线中文文档目录', cmd: 'docs list --lang zh' },
  { label: '命令总览 (help)', cmd: 'help commands', json: false },
  { label: '机器接口说明', cmd: 'help json', json: false },
  { label: '错误码指南', cmd: 'help errors', json: false },
  { label: '账户与余额', cmd: 'account' },
  { label: '最近项目列表', cmd: 'project ls --limit 10' },
];

let lastConsoleResult = null;

// ══════════════════════════════════════════════════
// INTERACTIVE CLI CONSOLE
// ══════════════════════════════════════════════════
export async function renderConsoleView(container) {
  const histRes = await api('/api/cli/history');
  const history = histRes.ok ? histRes.data?.items || [] : [];

  container.innerHTML = `
    <div class="view-container" style="display:flex;flex-direction:column;gap:18px;">
      <div class="panel">
        <div class="panel-header">
          <h2 class="panel-title">交互式 hs CLI 控制台</h2>
          <label style="display:flex;align-items:center;gap:6px;font-size:12.5px;cursor:pointer;">
            <input type="checkbox" id="cli-json-flag" checked /> 自动附加 <code>--json</code>
          </label>
        </div>
        <div class="panel-body" style="display:flex;flex-direction:column;gap:12px;">
          <div style="display:flex;gap:8px;align-items:center;">
            <span class="mono" style="font-weight:700;color:var(--accent);padding:0 4px;">hs</span>
            <input class="input mono" id="cli-cmd-input" placeholder="输入任意 hs 子命令，例如 flow ls 或 help project" value="${esc(lastConsoleResult?.input || 'flow ls')}" />
            <button class="btn btn-primary" id="cli-run-btn">执行命令</button>
          </div>

          <div class="chip-list">
            ${PRESET_COMMANDS.map(
              (p) =>
                `<button class="filter-chip cli-preset-btn" data-cmd="${esc(p.cmd)}" data-json="${p.json === false ? '0' : '1'}">${esc(p.label)}</button>`
            ).join('')}
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--ink-muted);">
            <span class="mono" id="cli-run-meta">${
              lastConsoleResult
                ? `${lastConsoleResult.cmd} · exit ${lastConsoleResult.exitCode} · ${lastConsoleResult.durationMs}ms`
                : '选择上方快捷模板或输入命令后回车运行'
            }</span>
            <button class="btn btn-ghost btn-xs" id="cli-copy-output">复制输出</button>
          </div>

          <pre class="console-output" id="cli-output-pre">${esc(
            lastConsoleResult
              ? formatConsoleOutput(lastConsoleResult)
              : '// 在此处实时查看 hs CLI 的结构化 JSON 或原始终端输出'
          )}</pre>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <h3 class="panel-title">全局 CLI 调用审计日志 (${history.length})</h3>
          <button class="btn btn-ghost btn-xs" id="cli-hist-clear">清空记录</button>
        </div>
        <table class="data-table">
          <thead><tr><th>时间</th><th>状态</th><th>执行命令</th><th>耗时</th><th>摘要</th></tr></thead>
          <tbody>
            ${
              history.length === 0
                ? `<tr><td colspan="5" style="text-align:center;color:var(--ink-muted);padding:24px;">暂无执行记录</td></tr>`
                : history
                    .slice(0, 30)
                    .map(
                      (h) => `
                      <tr>
                        <td class="mono" style="font-size:11.5px;white-space:nowrap;">${esc((h.timestamp || '').slice(11, 19))}</td>
                        <td><span class="badge ${h.ok ? 'badge-success' : 'badge-danger'}">${h.ok ? 'OK 0' : `ERR ${h.exitCode}`}</span></td>
                        <td class="mono" style="font-size:12px;">${esc(h.cmd)}</td>
                        <td class="mono" style="font-size:12px;">${h.durationMs}ms</td>
                        <td style="font-size:12.5px;color:var(--ink-secondary);">${esc(h.summary || '')}</td>
                      </tr>`
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  const inputEl = document.getElementById('cli-cmd-input');
  const jsonEl = document.getElementById('cli-json-flag');
  const preEl = document.getElementById('cli-output-pre');
  const metaEl = document.getElementById('cli-run-meta');

  const execCommand = async () => {
    const cmd = inputEl.value.trim();
    if (!cmd) return;
    preEl.textContent = `正在执行 hs ${cmd} …`;
    const r = await api('/api/cli/run', {
      method: 'POST',
      body: { command: cmd, json: jsonEl.checked },
    });
    lastConsoleResult = { ...r, input: cmd };
    metaEl.textContent = `${r.cmd || 'hs ' + cmd} · exit ${r.exitCode} · ${r.durationMs || 0}ms`;
    preEl.textContent = formatConsoleOutput(r);
  };

  document.getElementById('cli-run-btn').onclick = execCommand;
  inputEl.onkeydown = (e) => {
    if (e.key === 'Enter') execCommand();
  };
  document.getElementById('cli-copy-output').onclick = () => copyText(preEl.textContent);

  container.querySelectorAll('.cli-preset-btn').forEach((btn) => {
    btn.onclick = () => {
      inputEl.value = btn.dataset.cmd;
      jsonEl.checked = btn.dataset.json === '1';
      execCommand();
    };
  });

  document.getElementById('cli-hist-clear').onclick = async () => {
    await api('/api/cli/history', { method: 'DELETE' });
    toast('已清空调用日志', 'info');
    renderConsoleView(container);
  };
}

function formatConsoleOutput(r) {
  if (r.ok && r.data) {
    if (typeof r.data === 'object' && Object.keys(r.data).length === 1 && r.data.raw !== undefined) {
      return r.data.raw;
    }
    return JSON.stringify(r.data, null, 2);
  }
  if (r.error) return JSON.stringify({ error: r.error, stderr: r.stderr || undefined }, null, 2);
  return r.stdout || r.stderr || '(无输出)';
}

// ══════════════════════════════════════════════════
// OFFLINE DOCS READER (hs docs list / hs docs read)
// ══════════════════════════════════════════════════
let docLang = 'zh';
let docTopic = 'overview';
let docsTopicsCache = {};

export async function renderDocsView(container) {
  container.innerHTML = `
    <div class="view-container">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
        <div style="font-size:13px;color:var(--ink-secondary);">直接调用 <code>hs docs list</code> 与 <code>hs docs read</code> 读取当前 CLI 内置文档（无需登录、完全离线）</div>
        <div class="seg-tabs" id="doc-lang-tabs">
          <button class="seg-tab ${docLang === 'zh' ? 'active' : ''}" data-lang="zh">简体中文</button>
          <button class="seg-tab ${docLang === 'en' ? 'active' : ''}" data-lang="en">English</button>
        </div>
      </div>

      <div class="docs-layout">
        <div class="panel" style="padding:10px;">
          <div class="doc-topic-list" id="doc-topic-list">
            <div style="padding:16px;color:var(--ink-muted);"><span class="spinner"></span> 加载目录…</div>
          </div>
        </div>
        <div class="panel">
          <div class="panel-header">
            <span class="mono" id="doc-current-uri" style="font-size:12px;color:var(--ink-muted);">hs://docs/${esc(docLang)}/${esc(docTopic)}</span>
            <button class="btn btn-ghost btn-xs" id="doc-copy-cmd">复制阅读命令</button>
          </div>
          <div class="panel-body markdown-body" id="doc-article-body">
            <div style="padding:24px;color:var(--ink-muted);"><span class="spinner"></span> 正在加载文档…</div>
          </div>
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('#doc-lang-tabs .seg-tab').forEach((btn) => {
    btn.onclick = () => {
      docLang = btn.dataset.lang;
      renderDocsView(container);
    };
  });

  document.getElementById('doc-copy-cmd').onclick = () =>
    copyText(`hs docs read ${docTopic} --lang ${docLang}`);

  if (!docsTopicsCache[docLang]) {
    const lr = await api(`/api/docs?lang=${docLang}`);
    if (lr.ok && Array.isArray(lr.data?.topics)) {
      docsTopicsCache[docLang] = lr.data.topics;
    }
  }

  const topics = docsTopicsCache[docLang] || [];
  const listEl = document.getElementById('doc-topic-list');
  listEl.innerHTML = topics
    .map(
      (t) => `
      <button class="doc-topic-btn ${t.topic === docTopic ? 'active' : ''}" data-topic="${esc(t.topic)}">
        <strong>${esc(t.title)}</strong>
        <small>${esc(t.topic)}</small>
      </button>`
    )
    .join('');

  const loadTopic = async (topic) => {
    docTopic = topic;
    listEl.querySelectorAll('.doc-topic-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.topic === topic);
    });
    const uriEl = document.getElementById('doc-current-uri');
    if (uriEl) uriEl.textContent = `hs docs read ${topic} --lang ${docLang}`;
    const bodyEl = document.getElementById('doc-article-body');
    bodyEl.innerHTML = `<div style="padding:24px;color:var(--ink-muted);"><span class="spinner"></span> 加载中…</div>`;
    const r = await api(`/api/docs/read?topic=${encodeURIComponent(topic)}&lang=${docLang}`);
    if (r.ok && r.data?.markdown) {
      bodyEl.innerHTML = renderMarkdown(r.data.markdown);
    } else {
      bodyEl.innerHTML = `<div class="notice-bar notice-danger">${esc(r.error?.message || '读取文档失败')}</div>`;
    }
  };

  listEl.querySelectorAll('.doc-topic-btn').forEach((btn) => {
    btn.onclick = () => loadTopic(btn.dataset.topic);
  });

  await loadTopic(docTopic);
}
