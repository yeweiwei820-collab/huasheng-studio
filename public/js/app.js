import { api, esc, toast, openModal, closeModal, copyText } from './api.js';
import { renderStudioView, renderFlowsView, prefillStudioWithVoice } from './views-studio.js';
import { renderProjectsView } from './views-project.js';
import { renderMaterialsView, renderVoicesView, renderAccountView } from './views-library.js';
import { renderConsoleView, renderDocsView } from './views-console.js';

const ROUTE_META = {
  studio: ['视频工坊', '通过花生命令行 (hs) 创建标准版或工作流视频'],
  projects: ['项目与分镜', '审核分镜报价、逐镜换画面、改旁白、加动效与导出'],
  flows: ['工作流广场', '浏览实时公开工作流，一键载入创作或本地打包调试'],
  materials: ['素材与偏好', '管理视频与图片素材库、文件夹与可复用风格偏好'],
  voices: ['配音音色库', '搜索与试听花生官方配音员及个人克隆音色'],
  account: ['账户与账单', '查看 B 站登录态、积分余额、有效批次与消费流水'],
  console: ['CLI 控制台', '直接执行 hs 命令并审查每次界面调用的 JSON 返回'],
  docs: ['离线指南', '免登录阅读 hs CLI 内置双语操作手册'],
};

const state = {
  route: 'studio',
  selectedPid: null,
  demoMode: false,
  installed: true,
  version: null,
  auth: { signedIn: false },
  account: null,
  cliLogs: [],
};

const ctx = {
  state,
  navigate,
  openProject,
  openAuthModal,
  setDemoMode,
  refreshSystemStatus,
  prefillVoice: prefillStudioWithVoice,
};

function setDemoMode(enabled) {
  state.demoMode = Boolean(enabled);
  state.selectedPid = null;
  const toggle = document.getElementById('demo-mode-toggle');
  if (toggle) toggle.checked = state.demoMode;
  const pill = document.getElementById('demo-banner-pill');
  if (pill) pill.classList.toggle('hidden', !state.demoMode);
  if (!state.demoMode && !state.auth?.signedIn) {
    const badge = document.getElementById('nav-projects-badge');
    if (badge) {
      badge.textContent = '0';
      badge.classList.add('hidden');
    }
  }
  toast(state.demoMode ? '已开启示例预览模式（仅展示演示数据，不消耗积分）' : '已切换回真实 hs CLI 模式', 'info');
  renderCurrentView();
}

function navigate(route) {
  if (!ROUTE_META[route]) route = 'studio';
  state.route = route;
  if (route !== 'projects') state.selectedPid = null;

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.route === route);
  });
  const [title, subtitle] = ROUTE_META[route];
  document.getElementById('page-title').textContent = title;
  document.getElementById('page-subtitle').textContent = subtitle;

  // Close mobile sidebar if open
  document.getElementById('sidebar').classList.remove('open');
  renderCurrentView();
}

function openProject(pid) {
  state.selectedPid = pid;
  state.route = 'projects';
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.route === 'projects');
  });
  document.getElementById('page-title').textContent = pid ? `项目编辑 · ${pid}` : '项目与分镜';
  document.getElementById('page-subtitle').textContent = pid
    ? '标准版分镜 / 逐镜编辑 / 动效样式 / 导出投稿'
    : ROUTE_META.projects[1];
  renderCurrentView();
}

async function renderCurrentView() {
  const main = document.getElementById('main-view');
  if (state.route === 'studio') await renderStudioView(main, ctx);
  else if (state.route === 'projects') await renderProjectsView(main, ctx);
  else if (state.route === 'flows') await renderFlowsView(main, ctx);
  else if (state.route === 'materials') await renderMaterialsView(main, ctx);
  else if (state.route === 'voices') await renderVoicesView(main, ctx);
  else if (state.route === 'account') await renderAccountView(main, ctx);
  else if (state.route === 'console') await renderConsoleView(main, ctx);
  else if (state.route === 'docs') await renderDocsView(main, ctx);
}

async function refreshSystemStatus() {
  const r = await api('/api/system/status');
  if (!r.ok) return;
  state.installed = r.installed;
  state.version = r.version;
  state.auth = r.auth || { signedIn: false };

  const verEl = document.getElementById('sidebar-version');
  verEl.textContent = r.installed
    ? `hs v${r.version?.version || '?'} · 已连接`
    : '未检测到 hs CLI';

  const dot = document.getElementById('auth-dot');
  const label = document.getElementById('auth-label');
  const sub = document.getElementById('auth-sub');
  const btn = document.getElementById('sidebar-auth-btn');
  const creditPill = document.getElementById('topbar-credit-pill');

  if (state.auth.signedIn) {
    dot.className = 'status-dot online';
    label.textContent = `MID ${state.auth.mid}`;
    sub.textContent =
      state.auth.expires_in_days != null
        ? `会话有效 · 剩 ${state.auth.expires_in_days} 天`
        : '会话已连接';
    btn.textContent = '账户';
    btn.className = 'btn btn-sm btn-outline';
    btn.onclick = () => navigate('account');

    // Also fetch credit balance silently
    const accRes = await api('/api/account');
    if (accRes.ok && accRes.data) {
      state.account = accRes.data;
      creditPill.classList.remove('hidden');
      document.getElementById('topbar-credit-val').textContent = String(accRes.data.balance ?? '--');
    }
  } else {
    dot.className = 'status-dot offline';
    label.textContent = '未登录 B 站';
    sub.textContent = '点击登录启用云端生成';
    btn.textContent = '登录';
    btn.className = 'btn btn-sm btn-primary';
    btn.onclick = () => openAuthModal();
    creditPill.classList.add('hidden');
  }
}

// ══════════════════════════════════════════════════
// BILIBILI OAUTH LOGIN MODAL (hs auth login --no-browser)
// ══════════════════════════════════════════════════
let loginPollTimer = null;

function openAuthModal() {
  if (loginPollTimer) {
    clearInterval(loginPollTimer);
    loginPollTimer = null;
  }

  openModal(`
    <div class="modal-header">
      <h2>使用 Bilibili 账号登录花生 (hs auth login)</h2>
      <button class="icon-btn" id="auth-m-close">✕</button>
    </div>
    <div class="modal-body">
      <div class="notice-bar notice-info" style="margin:0;">
        <span>登录在 Bilibili 官方授权页完成，本工具与 <code>hs</code> 永不接触你的密码；会话保存在本地 <code>~/.hs/credentials.json</code>（有效期 180 天）。</span>
      </div>

      <div id="auth-step-1" style="display:flex;flex-direction:column;gap:10px;">
        <button class="btn btn-primary" id="auth-gen-url-btn">① 生成 B 站官方登录授权链接</button>
      </div>

      <div id="auth-step-2" class="hidden" style="display:flex;flex-direction:column;gap:12px;">
        <div class="field">
          <label class="field-label">
            <span>第 1 步：在浏览器打开以下 B 站授权页并确认登录</span>
            <span class="badge badge-teal" id="auth-wait-badge">等待授权…</span>
          </label>
          <div style="display:flex;gap:8px;">
            <input class="input mono" id="auth-url-box" readonly style="font-size:12px;" />
            <button class="btn btn-secondary btn-sm" id="auth-copy-url">复制</button>
            <a class="btn btn-teal btn-sm" id="auth-open-url" target="_blank" rel="noopener">打开 ↗</a>
          </div>
        </div>

        <div class="field">
          <label class="field-label">第 2 步：若在远程服务器运行，把浏览器最终跳转的地址粘贴回来</label>
          <span class="field-hint">授权后浏览器会跳转到 <code>http://127.0.0.1:xxxx/callback?code=...</code>（页面打不开属于正常现象，直接复制地址栏整段 URL 粘贴下方即可；若在本机运行会自动完成）</span>
          <div style="display:flex;gap:8px;margin-top:4px;">
            <input class="input mono" id="auth-code-input" placeholder="粘贴 http://127.0.0.1:.../callback?code=... 或授权码" />
            <button class="btn btn-primary" id="auth-submit-code">完成登录</button>
          </div>
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-outline" id="auth-m-cancel">关闭</button>
    </div>
  `);

  const cleanup = () => {
    if (loginPollTimer) {
      clearInterval(loginPollTimer);
      loginPollTimer = null;
    }
    closeModal();
  };
  document.getElementById('auth-m-close').onclick = cleanup;
  document.getElementById('auth-m-cancel').onclick = cleanup;

  document.getElementById('auth-gen-url-btn').onclick = async () => {
    const btn = document.getElementById('auth-gen-url-btn');
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span> 正在调用 hs auth login --no-browser --json…`;
    const r = await api('/api/auth/login-start', { method: 'POST' });
    if (!r.ok) {
      btn.disabled = false;
      btn.textContent = '重新生成 B 站登录授权链接';
      toast(r.error?.message || '生成授权链接失败', 'error');
      return;
    }
    document.getElementById('auth-step-1').classList.add('hidden');
    document.getElementById('auth-step-2').classList.remove('hidden');
    document.getElementById('auth-url-box').value = r.url;
    document.getElementById('auth-open-url').href = r.url;
    document.getElementById('auth-copy-url').onclick = () => copyText(r.url);

    // Poll for automatic localhost callback completion
    loginPollTimer = setInterval(async () => {
      const sr = await api(`/api/auth/login-status/${encodeURIComponent(r.sessionId)}`);
      if (sr.status === 'completed') {
        clearInterval(loginPollTimer);
        loginPollTimer = null;
        toast('B 站账号登录成功！', 'success');
        closeModal();
        await refreshSystemStatus();
        renderCurrentView();
      }
    }, 2200);
  };

  document.getElementById('auth-submit-code').onclick = async () => {
    const code = document.getElementById('auth-code-input').value.trim();
    if (!code) return toast('请粘贴回调地址或授权码', 'warning');
    const r = await api('/api/auth/login-code', { method: 'POST', body: { code } });
    if (r.ok) {
      if (loginPollTimer) clearInterval(loginPollTimer);
      toast(`登录成功！MID ${r.data?.mid || ''}`, 'success');
      closeModal();
      await refreshSystemStatus();
      renderCurrentView();
    } else {
      toast(r.error?.message || '登录验证失败', 'error');
    }
  };
}

// ══════════════════════════════════════════════════
// LIVE CLI TELEMETRY DRAWER (SSE /api/stream/history)
// ══════════════════════════════════════════════════
function renderCliDrawerLogs() {
  const body = document.getElementById('cli-drawer-body');
  const countEl = document.getElementById('cli-log-count');
  const latestEl = document.getElementById('cli-latest-cmd');
  countEl.textContent = String(state.cliLogs.length);

  if (state.cliLogs.length === 0) {
    latestEl.textContent = '等待执行命令…';
    body.innerHTML = `<div class="cli-log-empty">每次界面操作都会在这里记录实际执行的 hs 命令与 JSON 返回结果。</div>`;
    return;
  }

  const top = state.cliLogs[0];
  latestEl.textContent = `${top.ok ? '✓' : '✕'} ${top.cmd} (${top.durationMs}ms)`;

  body.innerHTML = state.cliLogs
    .slice(0, 40)
    .map(
      (item) => `
      <details class="cli-log-row">
        <summary>
          <span class="${item.ok ? 'cli-log-ok' : 'cli-log-err'}">${item.ok ? '✓' : '✕'}</span>
          <span class="cli-log-time">${esc((item.timestamp || '').slice(11, 19))}</span>
          <span class="cli-log-cmd">${esc(item.cmd)}</span>
          <span class="cli-log-meta">exit ${item.exitCode} · ${item.durationMs}ms · ${esc(item.summary || '')}</span>
        </summary>
        ${
          item.responsePreview
            ? `<pre class="cli-log-json">${esc(JSON.stringify(item.responsePreview, null, 2).slice(0, 2400))}</pre>`
            : ''
        }
      </details>`
    )
    .join('');
}

function connectHistoryStream() {
  const es = new EventSource('/api/stream/history');
  es.addEventListener('init', (ev) => {
    const d = JSON.parse(ev.data);
    state.cliLogs = d.items || [];
    renderCliDrawerLogs();
  });
  es.addEventListener('entry', (ev) => {
    const entry = JSON.parse(ev.data);
    state.cliLogs.unshift(entry);
    if (state.cliLogs.length > 80) state.cliLogs.length = 80;
    renderCliDrawerLogs();
  });
}

// ══════════════════════════════════════════════════
// BOOTSTRAP
// ══════════════════════════════════════════════════
function bindShellEvents() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.onclick = () => navigate(btn.dataset.route);
  });

  document.getElementById('mobile-menu-btn').onclick = () => {
    document.getElementById('sidebar').classList.toggle('open');
  };

  document.getElementById('demo-mode-toggle').onchange = (e) => {
    setDemoMode(e.target.checked);
  };
  document.getElementById('demo-banner-pill').onclick = () => setDemoMode(false);

  document.getElementById('topbar-refresh-btn').onclick = async () => {
    await refreshSystemStatus();
    await renderCurrentView();
    toast('已刷新', 'info', 1500);
  };

  const drawer = document.getElementById('cli-drawer');
  const expandBtn = document.getElementById('cli-expand-btn');
  const toggleDrawer = () => {
    const expanded = drawer.classList.toggle('expanded');
    drawer.classList.toggle('collapsed', !expanded);
    expandBtn.textContent = expanded ? '收起' : '展开';
  };
  document.getElementById('toggle-drawer-btn').onclick = toggleDrawer;
  document.getElementById('cli-drawer-bar').onclick = (e) => {
    if (e.target.closest('button')) return;
    toggleDrawer();
  };
  expandBtn.onclick = toggleDrawer;
  document.getElementById('cli-clear-log-btn').onclick = async () => {
    await api('/api/cli/history', { method: 'DELETE' });
    state.cliLogs = [];
    renderCliDrawerLogs();
  };
}

async function boot() {
  bindShellEvents();
  connectHistoryStream();
  await refreshSystemStatus();
  await renderCurrentView();
}

boot();
