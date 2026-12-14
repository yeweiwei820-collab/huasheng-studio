export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmtDuration(sec) {
  const n = Number(sec);
  if (!Number.isFinite(n) || n <= 0) return '0s';
  if (n < 60) return `${n.toFixed(1).replace(/\.0$/, '')}s`;
  const m = Math.floor(n / 60);
  const s = Math.round(n % 60);
  return `${m}m ${s}s`;
}

export function fmtBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function fmtTime(ts) {
  if (!ts) return '—';
  const d = typeof ts === 'number' ? new Date(ts > 1e12 ? ts : ts * 1000) : new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function stateBadge(state) {
  const map = {
    QUEUED: ['badge-neutral', '排队中 QUEUED'],
    PLANNING: ['badge-teal', '规划中 PLANNING'],
    PAUSED: ['badge-warning', '等待回答 PAUSED'],
    PLAN_READY: ['badge-warning', '分镜待确认 PLAN_READY'],
    PRODUCING: ['badge-accent', '制作中 PRODUCING'],
    READY: ['badge-success', '已就绪 READY'],
    FAILED: ['badge-danger', '出错 FAILED'],
    UNSUPPORTED: ['badge-neutral', '不支持 UNSUPPORTED'],
  };
  const [cls, label] = map[state] || ['badge-neutral', state || '未知'];
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}

export async function api(url, options = {}) {
  const { method = 'GET', body } = options;
  const init = {
    method,
    headers: {},
  };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const resp = await fetch(url, init);
  let json;
  try {
    json = await resp.json();
  } catch {
    json = { ok: false, error: { code: 'BAD_JSON', message: `HTTP ${resp.status}` } };
  }
  return json;
}

export async function uploadFile(file) {
  const resp = await fetch('/api/upload', {
    method: 'POST',
    headers: {
      'X-Filename': encodeURIComponent(file.name),
      'Content-Type': file.type || 'application/octet-stream',
    },
    body: file,
  });
  return resp.json();
}

export function toast(message, type = 'info', duration = 3600) {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span>${esc(message)}</span>`;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, duration);
}

export function openModal(html) {
  const backdrop = document.getElementById('modal-backdrop');
  const card = document.getElementById('modal-card');
  card.innerHTML = html;
  backdrop.classList.remove('hidden');
  backdrop.onclick = (e) => {
    if (e.target === backdrop) closeModal();
  };
}

export function closeModal() {
  const backdrop = document.getElementById('modal-backdrop');
  backdrop.classList.add('hidden');
  document.getElementById('modal-card').innerHTML = '';
}

export function confirmAction({
  title,
  message,
  command,
  confirmText = '确认执行',
  danger = false,
  detailsHtml = '',
}) {
  return new Promise((resolve) => {
    openModal(`
      <div class="modal-header">
        <h2>${esc(title)}</h2>
        <button class="icon-btn" id="modal-close-x" aria-label="关闭">✕</button>
      </div>
      <div class="modal-body">
        <p style="margin:0;color:var(--ink-secondary)">${esc(message)}</p>
        ${detailsHtml}
        ${
          command
            ? `<div class="cli-preview-box"><code><span class="prompt-sigil">$</span>${esc(command)}</code></div>`
            : ''
        }
      </div>
      <div class="modal-footer">
        <button class="btn btn-outline" id="modal-cancel-btn">取消</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="modal-ok-btn">${esc(confirmText)}</button>
      </div>
    `);
    const finish = (val) => {
      closeModal();
      resolve(val);
    };
    document.getElementById('modal-close-x').onclick = () => finish(false);
    document.getElementById('modal-cancel-btn').onclick = () => finish(false);
    document.getElementById('modal-ok-btn').onclick = () => finish(true);
  });
}

export async function copyText(text) {
  let copied = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {}
  if (!copied) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      copied = document.execCommand('copy');
      document.body.removeChild(ta);
    } catch {}
  }
  if (copied) {
    toast('已复制到剪贴板', 'success', 2000);
  } else {
    toast('当前浏览器限制自动复制，请按 Ctrl+C 复制', 'warning');
  }
}

/**
 * Clean lightweight Markdown to HTML renderer for offline hs docs and Flow descriptions.
 */
export function renderMarkdown(md) {
  if (!md) return '';
  const lines = String(md).replace(/\r\n/g, '\n').split('\n');
  let html = '';
  let inCode = false;
  let codeBuf = [];
  let inList = false;
  let inTable = false;
  let tableHeaderDone = false;

  const inline = (txt) => {
    let s = esc(txt);
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<span>$1</span>');
    return s;
  };

  const closeList = () => {
    if (inList) {
      html += '</ul>';
      inList = false;
    }
  };
  const closeTable = () => {
    if (inTable) {
      html += '</tbody></table>';
      inTable = false;
      tableHeaderDone = false;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      closeList();
      closeTable();
      if (!inCode) {
        inCode = true;
        codeBuf = [];
      } else {
        html += `<pre><code>${esc(codeBuf.join('\n'))}</code></pre>`;
        inCode = false;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      continue;
    }

    if (/^\s*\|.*\|\s*$/.test(line)) {
      closeList();
      const cells = line
        .trim()
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
      if (cells.every((c) => /^:?-+:?$/.test(c))) {
        tableHeaderDone = true;
        continue;
      }
      if (!inTable) {
        inTable = true;
        html += '<table><thead><tr>' + cells.map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>';
      } else {
        html += '<tr>' + cells.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>';
      }
      continue;
    } else {
      closeTable();
    }

    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      closeList();
      const lvl = hMatch[1].length;
      html += `<h${lvl}>${inline(hMatch[2])}</h${lvl}>`;
      continue;
    }

    const liMatch = line.match(/^\s*[-*]\s+(.+)$/);
    if (liMatch) {
      if (!inList) {
        html += '<ul>';
        inList = true;
      }
      html += `<li>${inline(liMatch[1])}</li>`;
      continue;
    } else {
      closeList();
    }

    if (/^\s*---+\s*$/.test(line)) {
      html += '<hr style="border:none;border-top:1px solid var(--border);margin:16px 0;" />';
      continue;
    }

    if (!line.trim()) continue;
    html += `<p>${inline(line)}</p>`;
  }
  closeList();
  closeTable();
  if (inCode) html += `<pre><code>${esc(codeBuf.join('\n'))}</code></pre>`;
  return html;
}
