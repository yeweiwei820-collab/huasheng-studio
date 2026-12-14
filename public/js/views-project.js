import {
  api,
  esc,
  toast,
  confirmAction,
  stateBadge,
  fmtDuration,
  fmtBytes,
  fmtTime,
  uploadFile,
  openModal,
  closeModal,
} from './api.js';
import {
  DEMO_PROJECTS,
  DEMO_PLAN,
  DEMO_CLIPS,
  DEMO_CANDIDATES,
  DEMO_MG,
  DEMO_STYLE,
  DEMO_HISTORY,
} from './demo-data.js';
import { openVoicePickerModal } from './views-library.js';

let currentProjectTab = 'chat'; // 'chat' | 'plan' | 'clips' | 'style' | 'export'
let activeWatchSource = null;
let autoPollTimer = null;

function stopWatch() {
  if (activeWatchSource) {
    activeWatchSource.close();
    activeWatchSource = null;
  }
  if (autoPollTimer) {
    clearInterval(autoPollTimer);
    autoPollTimer = null;
  }
}

export async function renderProjectsView(container, ctx) {
  stopWatch();
  if (ctx.state.selectedPid) {
    await renderProjectDetail(container, ctx, ctx.state.selectedPid);
    return;
  }
  await renderProjectList(container, ctx);
}

async function renderProjectList(container, ctx) {
  const demo = ctx.state.demoMode;
  const signedIn = ctx.state.auth?.signedIn;

  if (!demo && !signedIn) {
    container.innerHTML = `
      <div class="view-container">
        <div class="empty-state">
          <h3>登录后管理你的花生视频项目</h3>
          <p>通过 <code>hs project ls</code> 列出所有标准版与工作流项目，支持分镜审核、逐镜换画面、改配音、加动效与一键导出。</p>
          <div style="display:flex;gap:10px;justify-content:center;">
            <button class="btn btn-primary" id="proj-login-btn">登录 B 站账号</button>
            <button class="btn btn-outline" id="proj-demo-btn">开启示例预览模式</button>
          </div>
        </div>
      </div>`;
    document.getElementById('proj-login-btn').onclick = () => ctx.openAuthModal();
    document.getElementById('proj-demo-btn').onclick = () => ctx.setDemoMode(true);
    return;
  }

  container.innerHTML = `<div class="view-container"><div class="empty-state"><span class="spinner"></span> 正在加载项目列表…</div></div>`;

  let projects = [];
  if (demo) {
    projects = DEMO_PROJECTS;
  } else {
    const r = await api('/api/projects?limit=30');
    if (!r.ok) {
      container.innerHTML = `<div class="view-container"><div class="notice-bar notice-danger">${esc(r.error?.message || '获取项目列表失败')}</div></div>`;
      return;
    }
    projects = r.data?.projects || [];
  }

  const badge = document.getElementById('nav-projects-badge');
  if (badge) {
    badge.textContent = String(projects.length);
    badge.classList.remove('hidden');
  }

  container.innerHTML = `
    <div class="view-container">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:18px;">
        <div style="display:flex;gap:8px;align-items:center;">
          <input class="input mono" id="jump-pid-input" style="width:240px;" placeholder="输入项目 PID 直接打开…" />
          <button class="btn btn-secondary btn-sm" id="jump-pid-btn">打开 PID</button>
        </div>
        <button class="btn btn-primary btn-sm" id="proj-new-btn">+ 新建视频项目</button>
      </div>

      ${
        projects.length === 0
          ? `<div class="empty-state"><h3>还没有视频项目</h3><p>去「视频工坊」输入一句话或完整文稿，开始你的第一条花生视频。</p><button class="btn btn-primary" id="proj-empty-new">前往视频工坊</button></div>`
          : `<div class="project-list-grid">
              ${projects
                .map(
                  (p) => `
                  <article class="project-card">
                    <div class="flow-cover-wrap" style="cursor:pointer;" data-open-pid="${esc(p.pid)}">
                      ${
                        p.cover
                          ? `<img src="${esc(p.cover)}" referrerpolicy="no-referrer" alt="${esc(p.name || p.pid)}" />`
                          : `<div style="width:100%;height:100%;display:grid;place-items:center;color:var(--ink-muted);font-family:var(--font-mono);font-size:12px;">PID ${esc(p.pid)}</div>`
                      }
                      <span class="flow-id-chip">PID ${esc(p.pid)}</span>
                      ${p.aspect_ratio ? `<div class="flow-ratio-chips"><span class="flow-ratio-chip">${esc(p.aspect_ratio)}</span></div>` : ''}
                    </div>
                    <div class="flow-card-body">
                      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                        <h3 class="flow-card-title" style="cursor:pointer;" data-open-pid="${esc(p.pid)}">${esc(p.name || '未命名视频')}</h3>
                        ${p.state ? stateBadge(p.state) : p.progress !== undefined ? `<span class="badge badge-neutral">${p.progress}%</span>` : ''}
                      </div>
                      <p class="flow-card-summary">${esc(p.script || '（无文稿摘要）')}</p>
                      <div class="flow-card-footer">
                        <span>${fmtTime(p.created_at)}</span>
                        <div style="display:flex;gap:6px;">
                          <button class="btn btn-primary btn-xs" data-open-pid="${esc(p.pid)}">进入编辑</button>
                          <button class="btn btn-danger-soft btn-xs" data-del-pid="${esc(p.pid)}" data-del-name="${esc(p.name || p.pid)}">删除</button>
                        </div>
                      </div>
                    </div>
                  </article>`
                )
                .join('')}
            </div>`
      }
    </div>
  `;

  document.getElementById('proj-new-btn')?.addEventListener('click', () => ctx.navigate('studio'));
  document.getElementById('proj-empty-new')?.addEventListener('click', () => ctx.navigate('studio'));
  document.getElementById('jump-pid-btn')?.addEventListener('click', () => {
    const pid = document.getElementById('jump-pid-input').value.trim();
    if (pid) ctx.openProject(pid);
  });

  container.querySelectorAll('[data-open-pid]').forEach((el) => {
    el.onclick = () => ctx.openProject(el.dataset.openPid);
  });

  container.querySelectorAll('[data-del-pid]').forEach((btn) => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      const pid = btn.dataset.delPid;
      if (demo) return toast('示例模式下不会删除真实项目', 'warning');
      const ok = await confirmAction({
        title: `永久删除项目 ${pid}`,
        message: `将永久删除「${btn.dataset.delName}」，已消耗积分不会退还。是否确认？`,
        command: `hs project rm ${pid}`,
        confirmText: '永久删除',
        danger: true,
      });
      if (!ok) return;
      const dr = await api(`/api/projects/${encodeURIComponent(pid)}`, { method: 'DELETE' });
      if (dr.ok) {
        toast('项目已删除', 'success');
        renderProjectList(container, ctx);
      } else {
        toast(dr.error?.message || '删除失败', 'error');
      }
    };
  });
}

// ══════════════════════════════════════════════════
// DEEP PROJECT WORKSPACE (STANDARD + FLOW)
// ══════════════════════════════════════════════════
async function renderProjectDetail(container, ctx, pid) {
  const demo = ctx.state.demoMode;
  container.innerHTML = `<div class="view-container"><div class="empty-state"><span class="spinner"></span> 正在加载项目 <code class="mono">${esc(pid)}</code>…</div></div>`;

  let project = null;
  if (demo) {
    project = DEMO_PROJECTS.find((p) => p.pid === pid) || DEMO_PROJECTS[0];
  } else {
    const r = await api(`/api/projects/${encodeURIComponent(pid)}`);
    if (!r.ok) {
      container.innerHTML = `
        <div class="view-container">
          <button class="btn btn-outline btn-sm" id="back-to-list" style="margin-bottom:14px;">← 返回项目列表</button>
          <div class="notice-bar notice-danger">${esc(r.error?.message || '无法加载项目')}</div>
        </div>`;
      document.getElementById('back-to-list').onclick = () => ctx.openProject(null);
      return;
    }
    project = r.data;
  }

  const isFlow = Boolean(project.session);
  const steps = ['QUEUED', 'PLANNING', 'PAUSED', 'PLAN_READY', 'PRODUCING', 'READY'];
  const curIdx = steps.indexOf(project.state);

  container.innerHTML = `
    <div class="view-container">
      <!-- Top Bar -->
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <button class="btn btn-outline btn-sm" id="proj-back-btn">← 项目列表</button>
          <h2 style="margin:0;font-size:17px;">${esc(project.name || '未命名项目')}</h2>
          <span class="badge badge-neutral mono">PID ${esc(project.pid)}</span>
          ${isFlow ? `<span class="badge badge-teal">工作流 Pro</span>` : `<span class="badge badge-neutral">标准版</span>`}
          ${stateBadge(project.state)}
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-secondary btn-sm" id="proj-wait-btn" title="调用 hs wait 等待下一个需要处理的节点">等待状态变化 (hs wait)</button>
          ${!isFlow ? `<button class="btn btn-outline btn-sm" id="proj-fast-btn">队列优先 (hs fast)</button>` : ''}
          ${
            project.project_url
              ? `<a class="btn btn-ghost btn-sm" href="${esc(project.project_url)}" target="_blank" rel="noopener">网页端打开 ↗</a>`
              : ''
          }
        </div>
      </div>

      <!-- Lifecycle Stepper -->
      <div class="stepper">
        ${steps
          .map((st, idx) => {
            const cls = curIdx > idx ? 'done' : curIdx === idx ? 'current' : '';
            const labelMap = {
              QUEUED: '排队',
              PLANNING: '规划',
              PAUSED: '提问',
              PLAN_READY: '待确认报价',
              PRODUCING: '逐镜渲染',
              READY: '成片就绪',
            };
            return `
              <div class="step-node ${cls}">
                <span class="step-dot">${curIdx > idx ? '✓' : idx + 1}</span>
                <span>${labelMap[st]}</span>
              </div>
              ${idx < steps.length - 1 ? `<div class="step-line ${curIdx > idx ? 'done' : ''}"></div>` : ''}`;
          })
          .join('')}
      </div>

      ${
        project.state === 'FAILED'
          ? `<div class="notice-bar notice-danger"><span><strong>失败原因：</strong>${esc(project.reason || '任务执行出错')}</span>${
              project.retryable ? `<button class="btn btn-sm btn-danger" id="proj-retry-btn">重新排队 (hs chat retry)</button>` : ''
            }</div>`
          : ['QUEUED', 'PLANNING', 'PRODUCING'].includes(project.state)
            ? `<div class="notice-bar notice-info">
                <span style="display:flex;align-items:center;gap:8px;">
                  <span class="spinner"></span>
                  <span><strong>花生正在处理中：</strong>${esc(project.reason || '正在规划与生成，请稍候…')}${
                    project.clip_count ? `（已渲染 ${project.clips_ready || 0} / ${project.clip_count} 镜）` : ''
                  }${project.eta_s ? ` · 预计约 ${project.eta_s} 秒` : ''}</span>
                </span>
                <span style="font-size:12px;opacity:0.8;">每 6 秒自动刷新状态</span>
              </div>`
            : project.state === 'PLAN_READY'
              ? `<div class="notice-bar notice-warn">
                  <span><strong>分镜方案已就绪（尚未扣费）：</strong>请切换到「分镜方案与报价」查看详细分镜和积分报价，满意后再确认开工。</span>
                  <button class="btn btn-sm btn-primary" id="proj-jump-plan">查看分镜与报价 →</button>
                </div>`
              : project.state === 'PAUSED'
                ? `<div class="notice-bar notice-warn"><span><strong>花生需要你的确认：</strong>请在下方回答花生提出的问题后继续制作。</span></div>`
                : ''
      }

      <!-- Sub-Navigation Tabs -->
      <div class="underline-tabs" id="proj-detail-tabs">
        <button class="underline-tab ${currentProjectTab === 'chat' ? 'active' : ''}" data-ptab="chat">对话与实时进度</button>
        ${!isFlow ? `<button class="underline-tab ${currentProjectTab === 'plan' ? 'active' : ''}" data-ptab="plan">分镜方案与报价</button>` : ''}
        ${!isFlow ? `<button class="underline-tab ${currentProjectTab === 'clips' ? 'active' : ''}" data-ptab="clips">逐镜编辑器 (${project.clip_count || 0})</button>` : ''}
        ${!isFlow ? `<button class="underline-tab ${currentProjectTab === 'style' ? 'active' : ''}" data-ptab="style">动效、样式与历史</button>` : ''}
        <button class="underline-tab ${currentProjectTab === 'export' ? 'active' : ''}" data-ptab="export">任务、导出与 B 站投稿</button>
      </div>

      <div id="proj-tab-body"></div>
    </div>
  `;

  document.getElementById('proj-jump-plan')?.addEventListener('click', () => {
    stopWatch();
    currentProjectTab = 'plan';
    renderProjectDetail(container, ctx, pid);
  });

  // Auto-poll gently when project is actively running in background
  if (!demo && ['QUEUED', 'PLANNING', 'PRODUCING'].includes(project.state)) {
    const prevState = project.state;
    const prevReady = project.clips_ready || 0;
    const prevQs = (project.pending_questions || []).length;
    autoPollTimer = setInterval(async () => {
      if (ctx.state.route !== 'projects' || String(ctx.state.selectedPid) !== String(pid)) {
        stopWatch();
        return;
      }
      const pr = await api(`/api/projects/${encodeURIComponent(pid)}`);
      if (!pr.ok || !pr.data) return;
      const np = pr.data;
      if (
        np.state !== prevState ||
        (np.clips_ready || 0) !== prevReady ||
        (np.pending_questions || []).length !== prevQs
      ) {
        stopWatch();
        if (np.state === 'PLAN_READY') toast('分镜方案与报价已生成！', 'success');
        else if (np.state === 'PAUSED') toast('花生提了问题，请在下方回答', 'info');
        else if (np.state === 'READY') toast('视频已制作就绪，可以编辑或导出 MP4！', 'success');
        renderProjectDetail(container, ctx, pid);
      }
    }, 6000);
  }

  document.getElementById('proj-back-btn').onclick = () => {
    stopWatch();
    ctx.openProject(null);
  };

  document.getElementById('proj-wait-btn').onclick = async () => {
    if (demo) return toast('示例模式下项目已就绪', 'info');
    toast('正在执行 hs wait --deadline 25…');
    const r = await api(`/api/projects/${encodeURIComponent(pid)}/wait`, {
      method: 'POST',
      body: { deadline: 25 },
    });
    if (r.ok) {
      toast(`当前状态：${r.data?.state || '已刷新'}`, 'success');
      renderProjectDetail(container, ctx, pid);
    } else {
      toast(r.error?.message || '等待超时或出错', 'warning');
    }
  };

  document.getElementById('proj-retry-btn')?.addEventListener('click', async () => {
    const r = await api(`/api/projects/${encodeURIComponent(pid)}/chat/retry`, { method: 'POST' });
    if (r.ok) {
      toast('已重新提交排队', 'success');
      renderProjectDetail(container, ctx, pid);
    } else toast(r.error?.message || '重试失败', 'error');
  });

  document.getElementById('proj-fast-btn')?.addEventListener('click', async () => {
    if (demo) return toast('示例模式：当前非排队状态，无需优先加速', 'info');
    const r = await api(`/api/projects/${encodeURIComponent(pid)}/fast`);
    if (!r.ok) return toast(r.error?.message || '查询失败', 'error');
    const f = r.data;
    openModal(`
      <div class="modal-header"><h2>优先队列 (hs fast)</h2><button class="icon-btn" id="m-close">✕</button></div>
      <div class="modal-body">
        <p style="margin:0;">当前优先模式：<strong>${f.is_fast ? '已开启' : '标准队列'}</strong> · 预计等待：<strong>${f.eta_s ?? '—'}s</strong></p>
        ${f.upgrade_point ? `<p style="margin:0;color:var(--warning);">优先升级预估费用：<strong>${f.upgrade_point} 积分</strong></p>` : ''}
        <p style="margin:0;font-size:13px;color:var(--ink-secondary);">${esc(f.note || '')}</p>
      </div>
      <div class="modal-footer">
        <button class="btn btn-outline" id="m-cancel">关闭</button>
        ${f.can_turn_off ? `<button class="btn btn-secondary" id="m-fast-off">切回标准队列</button>` : ''}
        ${f.can_turn_on ? `<button class="btn btn-primary" id="m-fast-on">开启优先处理 (消耗积分)</button>` : ''}
      </div>
    `);
    document.getElementById('m-close').onclick = closeModal;
    document.getElementById('m-cancel').onclick = closeModal;
    document.getElementById('m-fast-off')?.addEventListener('click', async () => {
      await api(`/api/projects/${encodeURIComponent(pid)}/fast`, { method: 'POST', body: { action: 'off' } });
      closeModal();
      toast('已切回标准队列', 'success');
      renderProjectDetail(container, ctx, pid);
    });
    document.getElementById('m-fast-on')?.addEventListener('click', async () => {
      const rr = await api(`/api/projects/${encodeURIComponent(pid)}/fast`, { method: 'POST', body: { action: 'on' } });
      closeModal();
      if (rr.ok) {
        toast('已切换到优先队列', 'success');
        renderProjectDetail(container, ctx, pid);
      } else toast(rr.error?.message || '切换失败', 'error');
    });
  });

  if (isFlow && ['plan', 'clips', 'style'].includes(currentProjectTab)) {
    currentProjectTab = 'chat';
  }

  container.querySelectorAll('#proj-detail-tabs .underline-tab').forEach((btn) => {
    btn.onclick = () => {
      stopWatch();
      currentProjectTab = btn.dataset.ptab;
      renderProjectDetail(container, ctx, pid);
    };
  });

  const tabBody = document.getElementById('proj-tab-body');
  if (currentProjectTab === 'chat') await renderTabChat(tabBody, ctx, project);
  else if (currentProjectTab === 'plan') await renderTabPlan(tabBody, ctx, project);
  else if (currentProjectTab === 'clips') await renderTabClips(tabBody, ctx, project);
  else if (currentProjectTab === 'style') await renderTabStyleAndMg(tabBody, ctx, project);
  else if (currentProjectTab === 'export') await renderTabExport(tabBody, ctx, project);
}

// ── TAB 1: CHAT, QUESTIONS & LIVE WATCH ──
async function renderTabChat(el, ctx, project) {
  const demo = ctx.state.demoMode;
  const pid = project.pid;
  const pendingQs = project.pending_questions || [];

  let history = [];
  if (demo) {
    history = [
      { role: 'user', text: project.script },
      {
        role: 'assistant',
        text:
          project.state === 'READY'
            ? '已完成 4 个分镜的剪辑、磁性男音配音与路线 MG 卡片合成，你可以切换到「逐镜编辑器」微调每个画面与旁白，或直接导出 MP4。'
            : '分镜方案已生成（3 幕 / 4 镜头），请切换到「分镜方案与报价」查看明细并确认制作。',
      },
    ];
  } else {
    const r = await api(`/api/projects/${encodeURIComponent(pid)}/chat/history?limit=30`);
    if (r.ok && Array.isArray(r.data?.runs)) {
      const orderedRuns = [...r.data.runs].reverse();
      for (const run of orderedRuns) {
        if (run.message) history.push({ role: 'user', text: run.message });
        if (Array.isArray(run.replies)) {
          for (const rep of run.replies) history.push({ role: 'assistant', text: typeof rep === 'string' ? rep : JSON.stringify(rep) });
        }
      }
    } else if (r.ok && Array.isArray(r.data?.entries)) {
      for (const entry of r.data.entries) {
        if (entry.text) history.push({ role: entry.event?.includes('user') ? 'user' : 'assistant', text: entry.text });
      }
    }
  }

  el.innerHTML = `
    <div class="studio-split">
      <div class="panel">
        <div class="panel-header">
          <h3 class="panel-title">对话记录与指令发送</h3>
          <button class="btn btn-outline btn-xs" id="chat-watch-toggle">开启实时监听 (chat watch)</button>
        </div>
        <div class="panel-body" style="display:flex;flex-direction:column;gap:14px;">
          ${
            pendingQs.length > 0
              ? `<div class="panel" style="border-color:var(--warning);background:var(--warning-soft);">
                  <div class="panel-body" style="display:flex;flex-direction:column;gap:12px;">
                    <strong>花生正在等待你回答以下问题（需一次全部提交）：</strong>
                    ${pendingQs
                      .map(
                        (q, qi) => `
                        <div class="field">
                          <label class="field-label">${qi + 1}. ${esc(q.question || q.title || JSON.stringify(q))}</label>
                          ${
                            Array.isArray(q.options) && q.options.length > 0
                              ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:4px;">
                                  ${q.options
                                    .map(
                                      (opt, oi) =>
                                        `<button class="filter-chip q-opt-chip" data-qi="${qi}" data-val="${oi + 1}">${oi + 1}. ${esc(typeof opt === 'string' ? opt : opt.label || opt.text || JSON.stringify(opt))}</button>`
                                    )
                                    .join('')}
                                </div>`
                              : ''
                          }
                          <input class="input q-ans-input" data-qi="${qi}" placeholder="输入选项编号或自定义回答…" />
                        </div>`
                      )
                      .join('')}
                    <div style="display:flex;gap:8px;align-items:center;justify-content:flex-end;">
                      <label style="font-size:12px;display:flex;gap:5px;align-items:center;">
                        <input type="checkbox" id="q-raw-check" /> 按自定义文本提交 (--raw)
                      </label>
                      <button class="btn btn-primary btn-sm" id="q-submit-btn">提交全部回答 (hs chat answer)</button>
                    </div>
                  </div>
                </div>`
              : ''
          }

          <div class="chat-feed" id="chat-feed">
            ${
              history.length === 0
                ? `<div style="color:var(--ink-muted);text-align:center;padding:24px;">暂无历史对话记录</div>`
                : history
                    .map(
                      (m) => `<div class="chat-bubble ${m.role}"><div style="white-space:pre-wrap;">${esc(m.text)}</div></div>`
                    )
                    .join('')
            }
          </div>

          <!-- Send Composer -->
          <div style="border-top:1px solid var(--border);padding-top:12px;display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <input class="input mono" id="chat-clip-target" style="width:140px;" placeholder="针对镜头号 (可选)" />
              <input class="input mono" id="chat-attach-val" style="flex:1;min-width:180px;" placeholder="附带素材 ID / URL / 上传路径 (可选)" />
              <label class="btn btn-outline btn-sm" style="cursor:pointer;">
                上传附件
                <input type="file" id="chat-attach-file" hidden />
              </label>
            </div>
            <div style="display:flex;gap:8px;">
              <input class="input" id="chat-msg-input" placeholder="向花生下达修改指示，例如：第 2 个镜头换成航拍长堤画面，节奏更轻快…" />
              <button class="btn btn-primary" id="chat-send-btn">发送指示</button>
            </div>
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header"><h3 class="panel-title">实时事件流 (NDJSON)</h3></div>
        <div class="panel-body">
          <div class="console-output" id="chat-watch-log" style="min-height:260px;">点击左上角「开启实时监听」，通过 SSE 实时追踪 hs chat watch --live --json 事件流。</div>
        </div>
      </div>
    </div>
  `;

  el.querySelectorAll('.q-opt-chip').forEach((chip) => {
    chip.onclick = () => {
      const inp = el.querySelector(`.q-ans-input[data-qi="${chip.dataset.qi}"]`);
      if (inp) inp.value = chip.dataset.val;
    };
  });

  document.getElementById('q-submit-btn')?.addEventListener('click', async () => {
    const answers = [...el.querySelectorAll('.q-ans-input')].map((i) => i.value.trim());
    if (answers.some((a) => !a)) return toast('请回答所有问题后再提交', 'warning');
    const r = await api(`/api/projects/${encodeURIComponent(pid)}/chat/answer`, {
      method: 'POST',
      body: { answers, raw: document.getElementById('q-raw-check')?.checked },
    });
    if (r.ok) {
      toast('已提交回答', 'success');
      renderProjectDetail(document.getElementById('main-view'), ctx, pid);
    } else toast(r.error?.message || '提交失败', 'error');
  });

  document.getElementById('chat-attach-file')?.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const up = await uploadFile(f);
    if (up.ok) {
      document.getElementById('chat-attach-val').value = up.path;
      toast(`附件 ${f.name} 已就绪`, 'success');
    }
  });

  document.getElementById('chat-send-btn')?.addEventListener('click', async () => {
    const msg = document.getElementById('chat-msg-input').value.trim();
    if (!msg) return;
    if (demo) {
      const feed = document.getElementById('chat-feed');
      feed.innerHTML += `<div class="chat-bubble user">${esc(msg)}</div><div class="chat-bubble assistant">（示例模式响应）已收到指示「${esc(msg)}」，登录 B 站后将由真实 hs chat send 执行。</div>`;
      document.getElementById('chat-msg-input').value = '';
      feed.scrollTop = feed.scrollHeight;
      return;
    }
    const att = document.getElementById('chat-attach-val').value.trim();
    const clip = document.getElementById('chat-clip-target').value.trim();
    const r = await api(`/api/projects/${encodeURIComponent(pid)}/chat/send`, {
      method: 'POST',
      body: { message: msg, clip: clip || undefined, attachments: att ? [att] : [] },
    });
    if (r.ok) {
      toast(`已发送 (${r.data?.outcome || 'started'})`, 'success');
      renderProjectDetail(document.getElementById('main-view'), ctx, pid);
    } else toast(r.error?.message || '发送失败', 'error');
  });

  const watchBtn = document.getElementById('chat-watch-toggle');
  watchBtn?.addEventListener('click', () => {
    if (demo) return toast('示例模式无需实时监听', 'info');
    if (activeWatchSource) {
      stopWatch();
      watchBtn.textContent = '开启实时监听 (chat watch)';
      return;
    }
    const log = document.getElementById('chat-watch-log');
    log.textContent = `连接 SSE: hs chat watch --pid ${pid} --live --json …\n`;
    watchBtn.textContent = '停止监听';
    const es = new EventSource(`/api/stream/chat-watch?pid=${encodeURIComponent(pid)}&deadline=120`);
    activeWatchSource = es;
    es.addEventListener('event', (ev) => {
      log.textContent += ev.data + '\n';
      log.scrollTop = log.scrollHeight;
    });
    es.addEventListener('log', (ev) => {
      const d = JSON.parse(ev.data);
      log.textContent += `[log] ${d.text}\n`;
      log.scrollTop = log.scrollHeight;
    });
    es.addEventListener('done', (ev) => {
      log.textContent += `\n[结束] ${ev.data}\n`;
      stopWatch();
      watchBtn.textContent = '开启实时监听 (chat watch)';
    });
  });
}

// ── TAB 2: STORYBOARD PLAN & QUOTE ESTIMATE ──
async function renderTabPlan(el, ctx, project) {
  const demo = ctx.state.demoMode;
  const pid = project.pid;
  el.innerHTML = `<div class="empty-state"><span class="spinner"></span> 正在读取分镜方案与报价…</div>`;

  let plan = null;
  if (demo) {
    plan = DEMO_PLAN;
  } else {
    const est = await api(`/api/projects/${encodeURIComponent(pid)}/plan/confirm`, {
      method: 'POST',
      body: { estimate: true },
    });
    if (est.ok) {
      plan = est.data;
    } else {
      const show = await api(`/api/projects/${encodeURIComponent(pid)}/plan`);
      if (show.ok) plan = show.data;
      else {
        el.innerHTML = `<div class="empty-state"><h3>暂无分镜方案</h3><p>${esc(show.error?.message || '等待花生规划完成后再查看。')}</p></div>`;
        return;
      }
    }
  }

  const scenes = plan.scenes || [];
  const cost = plan.cost;

  el.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:16px;">
      ${
        cost
          ? `<div class="panel" style="border-color:var(--warning);">
              <div class="panel-header">
                <div>
                  <h3 class="panel-title">制作报价单 (hs plan confirm --estimate)</h3>
                  <span style="font-size:12px;color:var(--ink-secondary);">确认后立即扣费并开始逐镜生产，无法撤销；首次生产按实际计费且不超过报价。</span>
                </div>
                <div style="display:flex;align-items:center;gap:12px;">
                  <div style="text-align:right;">
                    <div style="font-size:11px;color:var(--ink-muted);">预估总计</div>
                    <div class="mono" style="font-size:22px;font-weight:700;color:var(--accent);">${esc(cost.estimate)} 积分</div>
                  </div>
                  ${
                    !plan.confirmed
                      ? `<button class="btn btn-primary" id="btn-confirm-plan">确认方案并开始制作</button>`
                      : `<span class="badge badge-success">方案已确认</span>`
                  }
                </div>
              </div>
              ${
                Array.isArray(cost.items) && cost.items.length > 0
                  ? `<table class="data-table">
                      <thead><tr><th>计费项</th><th>数量</th><th>原价</th><th>预估实付</th></tr></thead>
                      <tbody>
                        ${cost.items
                          .map(
                            (it) =>
                              `<tr><td>${esc(it.type)}</td><td class="mono">${esc(it.count)}</td><td class="mono">${esc(it.list_point)}</td><td class="mono"><strong>${esc(it.point)} 积分</strong></td></tr>`
                          )
                          .join('')}
                      </tbody>
                    </table>`
                  : ''
              }
            </div>`
          : ''
      }

      ${
        plan.requirements
          ? `<div class="notice-bar notice-info" style="margin:0;"><span><strong>制作简报：</strong>${esc(plan.requirements)}</span></div>`
          : ''
      }

      <div class="panel">
        <div class="panel-header"><h3 class="panel-title">分镜表 (${scenes.length} 幕)</h3></div>
        <table class="data-table">
          <thead><tr><th style="width:70px;">幕次</th><th style="width:240px;">场景与视觉设计</th><th>对应旁白分镜</th></tr></thead>
          <tbody>
            ${
              scenes.length === 0
                ? `<tr><td colspan="3" style="text-align:center;color:var(--ink-muted);padding:24px;">当前仅有文字简报，尚无逐幕分镜明细</td></tr>`
                : scenes
                    .map(
                      (sc, i) => `
                      <tr>
                        <td class="mono"><strong>#${esc(sc.id || i + 1)}</strong><br/><span class="badge badge-neutral" style="margin-top:4px;">${esc(sc.type || 'footage')}</span></td>
                        <td>
                          <strong>${esc(sc.title || '')}</strong>
                          <div style="font-size:12.5px;color:var(--ink-secondary);margin-top:4px;">${esc(sc.design || sc.mg_description || '')}</div>
                        </td>
                        <td>
                          ${(sc.shots || [])
                            .map(
                              (sh, si) =>
                                `<div style="padding:6px 0;${si > 0 ? 'border-top:1px dashed var(--border);' : ''}">
                                  ${sh.offset !== undefined ? `<span class="mono" style="font-size:11px;color:var(--ink-muted);margin-right:6px;">${fmtDuration(sh.offset)}</span>` : ''}
                                  <span>${esc(sh.script || '')}</span>
                                </div>`
                            )
                            .join('')}
                        </td>
                      </tr>`
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('btn-confirm-plan')?.addEventListener('click', async () => {
    if (demo) return toast('示例模式下不执行真实扣费确认', 'warning');
    const ok = await confirmAction({
      title: '确认分镜方案并消耗积分',
      message: `本次确认预计消耗 ${cost?.estimate ?? '--'} 积分并立即启动渲染生产，无法撤销。是否继续？`,
      command: `hs plan confirm --pid ${pid}`,
      confirmText: `确认支付 ${cost?.estimate ?? ''} 积分开工`,
      danger: true,
    });
    if (!ok) return;
    const r = await api(`/api/projects/${encodeURIComponent(pid)}/plan/confirm`, {
      method: 'POST',
      body: { estimate: false },
    });
    if (r.ok) {
      toast('方案已确认，开始制作！', 'success');
      renderProjectDetail(document.getElementById('main-view'), ctx, pid);
    } else toast(r.error?.message || '确认失败', 'error');
  });
}

// ── TAB 3: VISUAL CLIP EDITOR, CANDIDATES PICKER & AI VIDEO ──
async function renderTabClips(el, ctx, project) {
  const demo = ctx.state.demoMode;
  const pid = project.pid;
  el.innerHTML = `<div class="empty-state"><span class="spinner"></span> 正在加载分镜镜头…</div>`;

  let clips = [];
  if (demo) {
    clips = DEMO_CLIPS;
  } else {
    const r = await api(`/api/projects/${encodeURIComponent(pid)}/clips`);
    if (!r.ok) {
      el.innerHTML = `<div class="empty-state"><h3>尚未生成分镜镜头</h3><p>${esc(r.error?.message || '确认分镜方案开始生产后即可逐镜编辑。')}</p></div>`;
      return;
    }
    clips = r.data?.clips || [];
  }

  el.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:14px;">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;">
        <div style="font-size:13px;color:var(--ink-secondary);">共 <strong>${clips.length}</strong> 个分镜 · 点击任一分镜可直接修改旁白、挑候选画面、替换本地素材或生成 AI 视频</div>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-outline btn-sm" id="btn-add-clip">+ 插入新分镜</button>
          ${!demo ? `<a class="btn btn-secondary btn-sm" href="/api/projects/${encodeURIComponent(pid)}/srt" download>导出 SRT 字幕</a>` : ''}
        </div>
      </div>

      <div class="clip-list">
        ${clips
          .map(
            (c) => `
            <div class="clip-row" data-clip-idx="${esc(c.idx)}">
              <div>
                <div class="clip-thumb">
                  ${c.cover ? `<img src="${esc(c.cover)}" referrerpolicy="no-referrer" alt="镜头 ${c.idx}" />` : ''}
                  <span class="clip-index-tag">#${esc(c.idx)}</span>
                  <span class="clip-dur-tag">${fmtDuration(c.duration_s)}</span>
                </div>
                <div style="display:flex;gap:4px;margin-top:6px;flex-wrap:wrap;">
                  ${c.apply_from === 1 ? `<span class="badge badge-teal">AI 生成</span>` : `<span class="badge badge-neutral">素材</span>`}
                  ${c.state && c.state !== 'READY' ? `<span class="badge badge-warning">${esc(c.state)}</span>` : ''}
                </div>
              </div>

              <div style="display:flex;flex-direction:column;gap:10px;min-width:0;">
                <div class="field">
                  <textarea class="textarea clip-text-input" rows="2" style="min-height:58px;" data-idx="${esc(c.idx)}">${esc(c.content || '')}</textarea>
                </div>

                <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                  <button class="btn btn-primary btn-xs clip-save-btn" data-idx="${esc(c.idx)}">保存旁白 (edit)</button>
                  <button class="btn btn-secondary btn-xs clip-cand-btn" data-idx="${esc(c.idx)}">挑选候选画面</button>
                  <label class="btn btn-outline btn-xs" style="cursor:pointer;">
                    替换本地画面 (免费)
                    <input type="file" class="clip-local-file" data-idx="${esc(c.idx)}" accept="video/*,image/*" hidden />
                  </label>
                  <button class="btn btn-outline btn-xs clip-dub-btn" data-idx="${esc(c.idx)}">重录配音 (dub)</button>
                  <button class="btn btn-outline btn-xs clip-aivid-btn" data-idx="${esc(c.idx)}">AI 生成画面</button>
                  <button class="btn btn-ghost btn-xs clip-split-btn" data-idx="${esc(c.idx)}">拆分</button>
                  ${c.idx < clips.length ? `<button class="btn btn-ghost btn-xs clip-merge-btn" data-idx="${esc(c.idx)}">合并下一镜</button>` : ''}
                  <button class="btn btn-danger-soft btn-xs clip-rm-btn" data-idx="${esc(c.idx)}">移除</button>
                </div>

                <div class="clip-candidates-slot hidden" id="cand-slot-${esc(c.idx)}"></div>
              </div>
            </div>`
          )
          .join('')}
      </div>
    </div>
  `;

  // Save narration edit
  el.querySelectorAll('.clip-save-btn').forEach((btn) => {
    btn.onclick = async () => {
      const idx = btn.dataset.idx;
      const text = el.querySelector(`.clip-text-input[data-idx="${idx}"]`).value.trim();
      if (demo) return toast(`示例模式：已更新镜头 #${idx} 旁白`, 'success');
      const r = await api(`/api/projects/${encodeURIComponent(pid)}/clips/${idx}/edit`, {
        method: 'POST',
        body: { text },
      });
      if (r.ok) toast(r.data?.applied === false ? `已受理 (${r.data.task})，后台更新中` : `镜头 #${idx} 旁白已保存`, 'success');
      else toast(r.error?.message || '修改失败', 'error');
    };
  });

  // Load visual candidates picker
  el.querySelectorAll('.clip-cand-btn').forEach((btn) => {
    btn.onclick = async () => {
      const idx = btn.dataset.idx;
      const slot = document.getElementById(`cand-slot-${idx}`);
      if (!slot.classList.contains('hidden')) {
        slot.classList.add('hidden');
        return;
      }
      slot.classList.remove('hidden');
      slot.innerHTML = `<div style="padding:10px;font-size:12.5px;color:var(--ink-muted);"><span class="spinner"></span> 正在加载候选画面 (hs clip candidates ${idx} --captions)…</div>`;

      let cands = [];
      if (demo) {
        cands = DEMO_CANDIDATES;
      } else {
        const r = await api(`/api/projects/${encodeURIComponent(pid)}/clips/${idx}/candidates?captions=1`);
        if (!r.ok) {
          slot.innerHTML = `<div class="notice-bar notice-danger" style="margin:0;">${esc(r.error?.message || '获取候选失败')}</div>`;
          return;
        }
        cands = r.data?.candidates || [];
      }

      if (cands.length === 0) {
        slot.innerHTML = `<div style="font-size:12.5px;color:var(--ink-muted);padding:8px;">暂无其他候选画面</div>`;
        return;
      }

      slot.innerHTML = `
        <div style="border-top:1px solid var(--border);padding-top:10px;">
          <div style="font-size:12px;font-weight:600;color:var(--ink-secondary);">候选画面 (${cands.length} 个) · 点击应用，旁白不变：</div>
          <div class="candidate-grid">
            ${cands
              .map(
                (cd) => `
                <div class="candidate-card ${cd.current ? 'current' : ''}">
                  <div class="flow-cover-wrap">
                    ${cd.cover ? `<img src="${esc(cd.cover)}" referrerpolicy="no-referrer" alt="" />` : ''}
                    <span class="clip-dur-tag">${fmtDuration(cd.duration_s)}</span>
                    ${cd.current ? `<span class="clip-index-tag" style="background:var(--accent);">当前</span>` : ''}
                  </div>
                  <div style="padding:8px;display:flex;flex-direction:column;gap:6px;">
                    <div style="font-size:11.5px;color:var(--ink-secondary);line-height:1.4;">${esc(cd.caption || cd.uuid)}</div>
                    <button class="btn ${cd.current ? 'btn-secondary' : 'btn-primary'} btn-xs pick-cand-btn" data-idx="${esc(idx)}" data-uuid="${esc(cd.uuid)}" ${cd.current ? 'disabled' : ''}>${cd.current ? '正在使用' : '选用此画面'}</button>
                  </div>
                </div>`
              )
              .join('')}
          </div>
        </div>
      `;

      slot.querySelectorAll('.pick-cand-btn').forEach((pbtn) => {
        pbtn.onclick = async () => {
          if (demo) return toast(`示例模式：已将镜头 #${idx} 更换为候选画面`, 'success');
          const r = await api(`/api/projects/${encodeURIComponent(pid)}/clips/${idx}/pick`, {
            method: 'POST',
            body: { candidate: pbtn.dataset.uuid },
          });
          if (r.ok) {
            toast(`镜头 #${idx} 画面已替换`, 'success');
            renderTabClips(el, ctx, project);
          } else toast(r.error?.message || '替换失败', 'error');
        };
      });
    };
  });

  // Pick local footage file
  el.querySelectorAll('.clip-local-file').forEach((inp) => {
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      const idx = inp.dataset.idx;
      if (demo) return toast(`示例模式：已为镜头 #${idx} 绑定本地文件 ${f.name}`, 'success');
      toast(`正在上传 ${f.name} 并替换镜头 #${idx}…`);
      const up = await uploadFile(f);
      if (!up.ok) return toast('上传失败', 'error');
      const r = await api(`/api/projects/${encodeURIComponent(pid)}/clips/${idx}/pick`, {
        method: 'POST',
        body: { file: up.path },
      });
      if (r.ok) {
        toast(`镜头 #${idx} 已替换为本地画面`, 'success');
        renderTabClips(el, ctx, project);
      } else toast(r.error?.message || '替换失败', 'error');
    };
  });

  // Re-dub clip
  el.querySelectorAll('.clip-dub-btn').forEach((btn) => {
    btn.onclick = async () => {
      const idx = btn.dataset.idx;
      if (demo) return toast(`示例模式：已重新录制镜头 #${idx} 配音`, 'success');
      const r = await api(`/api/projects/${encodeURIComponent(pid)}/clips/${idx}/dub`, { method: 'POST', body: {} });
      if (r.ok) toast(`镜头 #${idx} 配音重录已提交`, 'success');
      else toast(r.error?.message || '重录失败', 'error');
    };
  });

  // AI Video Generation Modal
  el.querySelectorAll('.clip-aivid-btn').forEach((btn) => {
    btn.onclick = async () => {
      const idx = btn.dataset.idx;
      openAiVideoModal(pid, idx, demo);
    };
  });

  // Split / Merge / Rm / Add
  el.querySelectorAll('.clip-split-btn').forEach((btn) => {
    btn.onclick = async () => {
      const idx = btn.dataset.idx;
      if (demo) return toast(`示例模式：已在第 1 行后拆分镜头 #${idx}`, 'info');
      const r = await api(`/api/projects/${encodeURIComponent(pid)}/clips/${idx}/split`, { method: 'POST', body: { at: 1 } });
      if (r.ok) {
        toast('分镜已拆分', 'success');
        renderTabClips(el, ctx, project);
      } else toast(r.error?.message || '拆分失败', 'error');
    };
  });

  el.querySelectorAll('.clip-merge-btn').forEach((btn) => {
    btn.onclick = async () => {
      const idx = Number(btn.dataset.idx);
      if (demo) return toast(`示例模式：已合并镜头 #${idx} 与 #${idx + 1}`, 'info');
      const r = await api(`/api/projects/${encodeURIComponent(pid)}/clips/${idx}/merge`, {
        method: 'POST',
        body: { into: idx + 1 },
      });
      if (r.ok) {
        toast('分镜已合并', 'success');
        renderTabClips(el, ctx, project);
      } else toast(r.error?.message || '合并失败', 'error');
    };
  });

  el.querySelectorAll('.clip-rm-btn').forEach((btn) => {
    btn.onclick = async () => {
      const idx = btn.dataset.idx;
      if (demo) return toast(`示例模式：已移除镜头 #${idx}`, 'warning');
      const ok = await confirmAction({
        title: `移除镜头 #${idx}`,
        message: '确认从时间线上移除该分镜吗？之后可通过编辑历史撤销。',
        command: `hs clip rm ${idx} --pid ${pid}`,
        confirmText: '移除镜头',
      });
      if (!ok) return;
      const r = await api(`/api/projects/${encodeURIComponent(pid)}/clips/${idx}`, { method: 'DELETE' });
      if (r.ok) {
        toast('分镜已移除', 'success');
        renderTabClips(el, ctx, project);
      } else toast(r.error?.message || '移除失败', 'error');
    };
  });

  document.getElementById('btn-add-clip')?.addEventListener('click', () => {
    openModal(`
      <div class="modal-header"><h2>插入新分镜 (hs clip add)</h2><button class="icon-btn" id="mc">✕</button></div>
      <div class="modal-body">
        <div class="field">
          <label class="field-label">新分镜旁白文案</label>
          <textarea class="textarea" id="new-clip-text" rows="3" placeholder="输入新增分镜的旁白内容…"></textarea>
        </div>
        <div class="field">
          <label class="field-label">插入位置 (--after，可选)</label>
          <input class="input mono" id="new-clip-after" placeholder="例如 2（留空追加到末尾）" />
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-outline" id="mc2">取消</button>
        <button class="btn btn-primary" id="new-clip-submit">插入分镜</button>
      </div>
    `);
    document.getElementById('mc').onclick = closeModal;
    document.getElementById('mc2').onclick = closeModal;
    document.getElementById('new-clip-submit').onclick = async () => {
      const text = document.getElementById('new-clip-text').value.trim();
      if (!text) return toast('请输入旁白内容', 'warning');
      if (demo) {
        closeModal();
        return toast('示例模式：已插入新分镜', 'success');
      }
      const after = document.getElementById('new-clip-after').value.trim();
      const r = await api(`/api/projects/${encodeURIComponent(pid)}/clips/add`, {
        method: 'POST',
        body: { text, after: after || undefined },
      });
      closeModal();
      if (r.ok) {
        toast('已插入新分镜', 'success');
        renderTabClips(el, ctx, project);
      } else toast(r.error?.message || '插入失败', 'error');
    };
  });
}

async function openAiVideoModal(pid, idx, demo) {
  openModal(`
    <div class="modal-header"><h2>为镜头 #${esc(idx)} 生成 AI 视频</h2><button class="icon-btn" id="ai-close">✕</button></div>
    <div class="modal-body">
      <div class="field">
        <label class="field-label">画面提示词 (prompt)</label>
        <textarea class="textarea" id="ai-prompt" rows="3" placeholder="描述镜头主体、运镜、光线与氛围…"></textarea>
      </div>
      <div class="grid-2">
        <div class="field">
          <label class="field-label">模型 (model)</label>
          <input class="input mono" id="ai-model" value="default" />
        </div>
        <div class="field">
          <label class="field-label">清晰度 (resolution)</label>
          <select class="select" id="ai-res"><option value="720p">720p</option><option value="1080p">1080p</option></select>
        </div>
      </div>
      <div class="grid-2">
        <div class="field">
          <label class="field-label">画幅 (ratio)</label>
          <select class="select" id="ai-ratio"><option value="16:9">16:9</option><option value="9:16">9:16</option></select>
        </div>
        <div class="field">
          <label class="field-label">时长 (5-15 秒)</label>
          <input class="input mono" type="number" id="ai-dur" min="5" max="15" value="5" />
        </div>
      </div>
      <div id="ai-quote-box" class="notice-bar notice-info hidden" style="margin:0;"></div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-outline" id="ai-est-btn">先查报价 (--estimate)</button>
      <button class="btn btn-primary" id="ai-run-btn">确认扣费生成</button>
    </div>
  `);
  document.getElementById('ai-close').onclick = closeModal;

  if (!demo) {
    api('/api/video/models').then((r) => {
      if (r.ok && r.data?.default_model) {
        const inp = document.getElementById('ai-model');
        if (inp) inp.value = r.data.default_model;
      }
    });
  }

  const getSpec = () => ({
    prompt: document.getElementById('ai-prompt').value.trim(),
    model: document.getElementById('ai-model').value.trim(),
    resolution: document.getElementById('ai-res').value,
    ratio: document.getElementById('ai-ratio').value,
    duration: Number(document.getElementById('ai-dur').value || 5),
  });

  document.getElementById('ai-est-btn').onclick = async () => {
    const spec = getSpec();
    if (!spec.prompt) return toast('请先输入画面提示词', 'warning');
    const qb = document.getElementById('ai-quote-box');
    qb.classList.remove('hidden');
    if (demo) {
      qb.textContent = '示例报价：预计消耗 45 积分（仅估价，未提交）';
      return;
    }
    qb.textContent = '正在实时询价…';
    const r = await api(`/api/projects/${encodeURIComponent(pid)}/video/generate`, {
      method: 'POST',
      body: { clip: idx, spec, estimate: true },
    });
    qb.textContent = r.ok
      ? `预估消耗：${r.data?.estimated_credits ?? '--'} 积分 (${r.data?.note || '仅询价'})`
      : `询价失败：${r.error?.message}`;
  };

  document.getElementById('ai-run-btn').onclick = async () => {
    const spec = getSpec();
    if (!spec.prompt) return toast('请先输入画面提示词', 'warning');
    if (demo) {
      closeModal();
      return toast('示例模式不消耗积分', 'warning');
    }
    const r = await api(`/api/projects/${encodeURIComponent(pid)}/video/generate`, {
      method: 'POST',
      body: { clip: idx, spec, estimate: false },
    });
    closeModal();
    if (r.ok) toast(`AI 视频任务已提交：${r.data?.task || ''}`, 'success');
    else toast(r.error?.message || '提交失败', 'error');
  };
}

// ── TAB 4: MOTION GRAPHICS, STYLE & HISTORY ──
async function renderTabStyleAndMg(el, ctx, project) {
  const demo = ctx.state.demoMode;
  const pid = project.pid;
  el.innerHTML = `<div class="empty-state"><span class="spinner"></span> 正在加载外观样式、动效与历史记录…</div>`;

  let styleItems = [];
  let motions = [];
  let hist = { snapshots: [], can_undo: false, can_redo: false };

  if (demo) {
    styleItems = DEMO_STYLE;
    motions = DEMO_MG;
    hist = DEMO_HISTORY;
  } else {
    const [sr, mr, hr] = await Promise.all([
      api(`/api/projects/${encodeURIComponent(pid)}/style`),
      api(`/api/projects/${encodeURIComponent(pid)}/mg`),
      api(`/api/projects/${encodeURIComponent(pid)}/history`),
    ]);
    if (sr.ok) styleItems = sr.data?.items || [];
    if (mr.ok) motions = mr.data?.motions || [];
    if (hr.ok && hr.data) hist = hr.data;
  }

  el.innerHTML = `
    <div class="grid-2" style="align-items:start;">
      <!-- Style Inspector -->
      <div class="panel">
        <div class="panel-header"><h3 class="panel-title">外观与声音配置 (hs style)</h3></div>
        <table class="data-table">
          <thead><tr><th>配置项</th><th>当前值</th><th style="width:150px;">修改</th></tr></thead>
          <tbody>
            ${styleItems
              .map(
                (it) => `
                <tr>
                  <td>
                    <strong>${esc(it.label || it.key)}</strong>
                    <div class="mono" style="font-size:11px;color:var(--ink-muted);">${esc(it.key)}</div>
                  </td>
                  <td>
                    <input class="input style-val-input" data-key="${esc(it.key)}" value="${esc(it.value ?? '')}" style="padding:5px 8px;" />
                    ${it.hint ? `<div style="font-size:11px;color:var(--ink-muted);margin-top:2px;">${esc(it.hint)}</div>` : ''}
                  </td>
                  <td>
                    <div style="display:flex;gap:4px;flex-wrap:wrap;">
                      ${it.key === 'voice' ? `<button class="btn btn-outline btn-xs style-voice-pick-btn">选音色</button>` : ''}
                      ${it.key === 'voice' ? `<button class="btn btn-outline btn-xs style-voice-est-btn">报价</button>` : ''}
                      <button class="btn btn-secondary btn-xs style-apply-btn" data-key="${esc(it.key)}">应用</button>
                    </div>
                  </td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>

      <!-- Right Column: MG + History -->
      <div style="display:flex;flex-direction:column;gap:16px;">
        <div class="panel">
          <div class="panel-header">
            <h3 class="panel-title">MG 动效列表 (${motions.length})</h3>
            <button class="btn btn-primary btn-xs" id="mg-add-btn">+ 请花生加动效</button>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:10px;">
            ${
              motions.length === 0
                ? `<div style="color:var(--ink-muted);font-size:13px;">当前视频暂无 MG 动效。</div>`
                : motions
                    .map(
                      (m) => `
                      <div style="padding:10px 12px;border:1px solid var(--border);border-radius:var(--radius-sm);display:flex;justify-content:space-between;align-items:center;gap:10px;">
                        <div>
                          <strong>${esc(m.name || `动效 #${m.id}`)}</strong>
                          <div class="mono" style="font-size:11.5px;color:var(--ink-muted);">ID ${esc(m.id)} · 镜头 ${m.start_clip}–${m.end_clip} · ${esc(m.mode || '')}</div>
                        </div>
                        <div style="display:flex;gap:5px;">
                          <button class="btn btn-outline btn-xs mg-toggle-btn" data-id="${esc(m.id)}" data-vis="${m.visible ? '1' : '0'}">${m.visible ? '隐藏' : '显示'}</button>
                          <button class="btn btn-danger-soft btn-xs mg-rm-btn" data-id="${esc(m.id)}">删除</button>
                        </div>
                      </div>`
                    )
                    .join('')
            }
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h3 class="panel-title">编辑历史与检查点 (hs history)</h3>
            <div style="display:flex;gap:6px;">
              <button class="btn btn-outline btn-xs" id="hist-undo-btn" ${hist.can_undo ? '' : 'disabled'}>撤销 (undo)</button>
              <button class="btn btn-outline btn-xs" id="hist-redo-btn" ${hist.can_redo ? '' : 'disabled'}>重做 (redo)</button>
            </div>
          </div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:8px;">
            ${
              (hist.snapshots || []).length === 0
                ? `<div style="color:var(--ink-muted);font-size:13px;">生产完成后将自动记录检查点。</div>`
                : (hist.snapshots || [])
                    .map(
                      (s) => `
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 10px;border-radius:var(--radius-sm);background:${s.current ? 'var(--accent-soft)' : 'var(--bg-canvas)'};">
                        <div>
                          <span class="mono" style="font-weight:700;">${esc(s.version)}</span>
                          <span style="margin-left:6px;font-size:13px;">${esc(s.message || '检查点')}</span>
                        </div>
                        ${
                          s.current
                            ? `<span class="badge badge-accent">当前版本</span>`
                            : `<button class="btn btn-outline btn-xs hist-goto-btn" data-ver="${esc(s.version)}">跳转至此</button>`
                        }
                      </div>`
                    )
                    .join('')
            }
          </div>
        </div>
      </div>
    </div>
  `;

  el.querySelectorAll('.style-apply-btn').forEach((btn) => {
    btn.onclick = async () => {
      const key = btn.dataset.key;
      const val = el.querySelector(`.style-val-input[data-key="${key}"]`).value.trim();
      if (demo) return toast(`示例模式：已更新 ${key} = ${val}`, 'success');
      if (key === 'voice') {
        const ok = await confirmAction({
          title: '确认更换全片配音音色',
          message: `将把整条视频的配音更换为「${val}」。若已进入生产，重录全部镜头将按字数消耗积分。建议先点「报价」查看。`,
          command: `hs style voice "${val}" --pid ${pid}`,
          confirmText: '确认更换音色',
          danger: true,
        });
        if (!ok) return;
      }
      const r = await api(`/api/projects/${encodeURIComponent(pid)}/style`, {
        method: 'POST',
        body: { item: key, value: val },
      });
      if (r.ok) toast(`已更新 ${key} → ${val}`, 'success');
      else toast(r.error?.message || '修改失败', 'error');
    };
  });

  el.querySelector('.style-voice-pick-btn')?.addEventListener('click', () => {
    const inp = el.querySelector(`.style-val-input[data-key="voice"]`);
    openVoicePickerModal({
      currentVoice: inp?.value || '',
      pid,
      demoMode: demo,
      signedIn: ctx.state.auth?.signedIn,
      onPick: ({ id, label }) => {
        if (inp) inp.value = id || '';
        if (id) toast(`已填入音色「${label}」(${id})，点「报价」看精确积分或点「应用」生效`, 'info', 4000);
      },
    });
  });

  el.querySelector('.style-voice-est-btn')?.addEventListener('click', async () => {
    const val = el.querySelector(`.style-val-input[data-key="voice"]`).value.trim();
    if (demo) return toast(`示例报价：更换音色「${val}」预计消耗 42 积分`, 'info');
    const r = await api(`/api/projects/${encodeURIComponent(pid)}/style`, {
      method: 'POST',
      body: { item: 'voice', value: val, estimate: true },
    });
    if (r.ok) {
      const d = r.data || {};
      const pts = d.estimated_credits ?? d.estimate ?? d.point ?? d.points ?? d.cost;
      const msg =
        pts === 0
          ? `更换音色「${val}」预估：0 积分（免费）`
          : pts != null
            ? `更换音色「${val}」预估消耗：${pts} 积分${d.note ? `（${d.note}）` : ''}`
            : `换音色预估：${JSON.stringify(d)}`;
      toast(msg, pts === 0 ? 'success' : 'info', 6000);
    } else toast(r.error?.message || '报价失败', 'error');
  });

  el.querySelectorAll('.mg-toggle-btn').forEach((btn) => {
    btn.onclick = async () => {
      if (demo) return toast('示例模式：已切换动效显示状态', 'success');
      const action = btn.dataset.vis === '1' ? 'hide' : 'show';
      const r = await api(`/api/projects/${encodeURIComponent(pid)}/mg/action`, {
        method: 'POST',
        body: { action, id: btn.dataset.id },
      });
      if (r.ok) renderTabStyleAndMg(el, ctx, project);
      else toast(r.error?.message || '操作失败', 'error');
    };
  });

  el.querySelectorAll('.mg-rm-btn').forEach((btn) => {
    btn.onclick = async () => {
      if (demo) return toast('示例模式：不删除动效', 'warning');
      const ok = await confirmAction({
        title: `永久删除动效 ${btn.dataset.id}`,
        message: '动效删除后无法撤销（不想展示建议先点「隐藏」）。',
        command: `hs mg rm ${btn.dataset.id} --pid ${pid}`,
        confirmText: '永久删除',
        danger: true,
      });
      if (!ok) return;
      const r = await api(`/api/projects/${encodeURIComponent(pid)}/mg/action`, {
        method: 'POST',
        body: { action: 'rm', id: btn.dataset.id },
      });
      if (r.ok) renderTabStyleAndMg(el, ctx, project);
      else toast(r.error?.message || '删除失败', 'error');
    };
  });

  document.getElementById('mg-add-btn')?.addEventListener('click', () => {
    openModal(`
      <div class="modal-header"><h2>请花生添加 MG 动效 (hs mg add)</h2><button class="icon-btn" id="mgc">✕</button></div>
      <div class="modal-body">
        <div class="field"><label class="field-label">叠加镜头号 (--clip)</label><input class="input mono" id="mg-clip-no" value="1" /></div>
        <div class="field"><label class="field-label">动效描述</label><textarea class="textarea" id="mg-desc" rows="3" placeholder="例如：展示三组核心数据对比柱状图，色调克制…"></textarea></div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-outline" id="mgc2">取消</button>
        <button class="btn btn-primary" id="mg-go">提交动效请求</button>
      </div>
    `);
    document.getElementById('mgc').onclick = closeModal;
    document.getElementById('mgc2').onclick = closeModal;
    document.getElementById('mg-go').onclick = async () => {
      if (demo) {
        closeModal();
        return toast('示例模式：已向花生提交动效请求', 'success');
      }
      const r = await api(`/api/projects/${encodeURIComponent(pid)}/mg/action`, {
        method: 'POST',
        body: {
          action: 'add',
          clip: document.getElementById('mg-clip-no').value.trim(),
          prompt: document.getElementById('mg-desc').value.trim(),
        },
      });
      closeModal();
      if (r.ok) toast('动效请求已提交，可在对话中跟踪进度', 'success');
      else toast(r.error?.message || '提交失败', 'error');
    };
  });

  const doHist = async (action, version) => {
    if (demo) return toast(`示例模式：执行 ${action}`, 'info');
    const r = await api(`/api/projects/${encodeURIComponent(pid)}/history/action`, {
      method: 'POST',
      body: { action, version },
    });
    if (r.ok) {
      toast('历史版本已切换', 'success');
      renderTabStyleAndMg(el, ctx, project);
    } else toast(r.error?.message || '切换失败', 'error');
  };
  document.getElementById('hist-undo-btn')?.addEventListener('click', () => doHist('undo'));
  document.getElementById('hist-redo-btn')?.addEventListener('click', () => doHist('redo'));
  el.querySelectorAll('.hist-goto-btn').forEach((b) => {
    b.onclick = () => doHist('goto', b.dataset.ver);
  });
}

// ── TAB 5: TASKS, MP4 EXPORT & BILIBILI PUBLISH ──
async function renderTabExport(el, ctx, project) {
  const demo = ctx.state.demoMode;
  const pid = project.pid;

  const [tasksRes, exportsRes] = await Promise.all([
    demo ? Promise.resolve({ ok: true, data: { tasks: [] } }) : api(`/api/projects/${encodeURIComponent(pid)}/tasks`),
    api('/api/exports'),
  ]);
  const tasks = tasksRes.ok ? tasksRes.data?.tasks || [] : [];
  const files = exportsRes.ok ? exportsRes.files || exportsRes.data?.files || [] : [];
  const exportsDir = exportsRes.ok ? exportsRes.dir || exportsRes.data?.dir || '' : '';

  el.innerHTML = `
    <div class="grid-2" style="align-items:start;">
      <!-- Export MP4 -->
      <div class="panel">
        <div class="panel-header">
          <h3 class="panel-title">导出 MP4 成片 (hs export · 免费)</h3>
          <button class="btn btn-outline btn-xs" id="btn-open-exports-dir" title="打开本地存放成片的文件夹">📂 打开导出文件夹</button>
        </div>
        <div class="panel-body" style="display:flex;flex-direction:column;gap:12px;">
          <div class="field">
            <label class="field-label">导出文件名</label>
            <input class="input mono" id="exp-filename" value="huasheng-${esc(pid)}.mp4" />
          </div>
          <div style="display:flex;gap:16px;flex-wrap:wrap;">
            <label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;">
              <input type="checkbox" id="exp-watermark" /> 添加花生水印 (--watermark)
            </label>
            <label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;">
              <input type="checkbox" id="exp-aimark" checked /> 保留「AI 生成」标识
            </label>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-primary" id="btn-export-run">渲染并导出 MP4</button>
            <button class="btn btn-outline" id="btn-export-nowait">仅后台提交 (--no-wait)</button>
          </div>
          <div id="exp-progress-wrap" class="hidden" style="display:flex;flex-direction:column;gap:6px;padding:10px 12px;border-radius:var(--radius-sm);background:var(--bg-canvas);border:1px solid var(--border);">
            <div style="display:flex;justify-content:space-between;font-size:12.5px;">
              <span id="exp-progress-label" style="display:flex;align-items:center;gap:6px;"><span class="spinner"></span> 正在提交导出任务…</span>
              <span class="mono" id="exp-progress-pct">0%</span>
            </div>
            <div style="height:6px;background:var(--border);border-radius:999px;overflow:hidden;">
              <div id="exp-progress-bar" style="height:100%;width:4%;background:var(--accent);transition:width 0.35s ease;"></div>
            </div>
          </div>
          <div id="exp-result" style="font-size:13px;color:var(--ink-secondary);">导出不消耗积分，成片默认保存到 <code class="mono">${esc(exportsDir || '.exports/')}</code> 并自动触发浏览器下载。</div>

          ${
            files.length > 0
              ? `<div style="border-top:1px solid var(--border);padding-top:12px;">
                  <div class="field-label" style="margin-bottom:6px;">
                    <span>本地已导出文件 (${files.length})</span>
                    <span class="mono" style="font-size:11px;color:var(--ink-muted);">${esc(exportsDir)}</span>
                  </div>
                  ${files
                    .slice(0, 10)
                    .map(
                      (f) => `
                      <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);font-size:12.5px;gap:8px;">
                        <span class="mono" style="overflow:hidden;text-overflow:ellipsis;">${esc(f.name)}</span>
                        <div style="display:flex;align-items:center;gap:10px;flex-shrink:0;">
                          <span style="color:var(--ink-muted);">${fmtBytes(f.bytes)}</span>
                          <a class="btn btn-primary btn-xs" href="/api/exports/download?file=${encodeURIComponent(f.name)}" download="${esc(f.name)}">下载 MP4</a>
                        </div>
                      </div>`
                    )
                    .join('')}
                </div>`
              : ''
          }
        </div>
      </div>

      <!-- Right: Tasks + Bilibili Publish -->
      <div style="display:flex;flex-direction:column;gap:16px;">
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">进行中的云端任务 (hs task ls)</h3></div>
          <div class="panel-body">
            ${
              tasks.length === 0
                ? `<div style="color:var(--ink-muted);font-size:13px;">当前项目没有运行中的后台任务。</div>`
                : tasks
                    .map(
                      (t) => `
                      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);gap:8px;">
                        <div style="min-width:0;">
                          <div class="mono" style="font-size:12.5px;font-weight:600;">${esc(t.task)}</div>
                          <div style="font-size:12px;color:var(--ink-secondary);">${esc(t.summary || t.status)}${t.progress != null ? ` (${t.progress}%)` : ''}</div>
                        </div>
                        <div style="display:flex;gap:6px;flex-shrink:0;">
                          ${
                            String(t.task || '').startsWith('export:')
                              ? `<button class="btn btn-primary btn-xs resume-export-btn" data-taskid="${esc(String(t.task).slice(7))}">继续跟进并下载</button>`
                              : ''
                          }
                          <button class="btn btn-danger-soft btn-xs stop-task-btn" data-task="${esc(t.task)}">停止</button>
                        </div>
                      </div>`
                    )
                    .join('')
            }
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">投稿到 Bilibili (hs publish)</h3></div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:10px;">
            <div class="field"><label class="field-label">视频标题 (--title，留空用 B 站建议)</label><input class="input" id="pub-title" placeholder="可选" /></div>
            <div class="field"><label class="field-label">标签 (--tag，逗号分隔)</label><input class="input" id="pub-tag" placeholder="例如 科普,AI视频,杭州" /></div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button class="btn btn-secondary" id="btn-pub-preview">预览投稿信息（不发布）</button>
              <button class="btn btn-danger-soft" id="btn-pub-submit">正式投稿 (--submit)</button>
            </div>
            <pre class="console-output hidden" id="pub-result" style="max-height:180px;"></pre>
          </div>
        </div>
      </div>
    </div>
  `;

  const setExportProgress = (pct, label, done = false) => {
    const wrap = document.getElementById('exp-progress-wrap');
    const lbl = document.getElementById('exp-progress-label');
    const pctEl = document.getElementById('exp-progress-pct');
    const bar = document.getElementById('exp-progress-bar');
    if (!wrap) return;
    wrap.classList.remove('hidden');
    if (lbl) {
      lbl.innerHTML = done
        ? `<span style="color:var(--success);font-weight:700;">✓</span> ${esc(label)}`
        : `<span class="spinner"></span> ${esc(label)}`;
    }
    const clamped = Math.max(4, Math.min(100, Number(pct) || 4));
    if (pctEl) pctEl.textContent = `${Math.round(clamped)}%`;
    if (bar) {
      bar.style.width = `${clamped}%`;
      bar.style.background = done ? 'var(--success)' : 'var(--accent)';
    }
  };

  const followAndDownloadExport = async (taskId, filename, watermark, aiMark) => {
    const runBtn = document.getElementById('btn-export-run');
    const noWaitBtn = document.getElementById('btn-export-nowait');
    const resEl = document.getElementById('exp-result');
    if (runBtn) runBtn.disabled = true;
    if (noWaitBtn) noWaitBtn.disabled = true;

    try {
      // Poll cloud render progress until ready (max ~12 minutes)
      let readyUrl = null;
      let transientErrors = 0;
      for (let step = 0; step < 65; step++) {
        const wr = await api(`/api/projects/${encodeURIComponent(pid)}/tasks/action`, {
          method: 'POST',
          body: { action: 'wait', task: `export:${taskId}`, deadline: 12 },
        });
        if (!wr.ok) {
          const code = wr.error?.code;
          const isTimeoutOrRetryable =
            wr.exitCode === 5 ||
            wr.exitCode === 75 ||
            code === 'DEADLINE_EXCEEDED' ||
            wr.error?.retryable === true;
          if (isTimeoutOrRetryable && transientErrors < 12) {
            transientErrors++;
            setExportProgress(
              Math.min(90, 12 + step * 3),
              `云端正在合成 MP4（任务 ${taskId.slice(0, 10)}…，继续等待中）`,
              false
            );
            continue;
          }
          throw new Error(wr.error?.message || '查询导出进度失败');
        }
        transientErrors = 0;
        const d = wr.data || {};
        if (d.failed) {
          throw new Error(d.summary || '云端导出失败');
        }
        const pct = d.progress ?? Math.min(92, 10 + step * 4);
        setExportProgress(pct, d.summary || `云端正在合成 MP4（任务 ${taskId.slice(0, 10)}…）`, false);
        if (d.done || d.url) {
          readyUrl = d.url || null;
          break;
        }
      }

      setExportProgress(96, '云端合成完成，正在下载 MP4 到本地 .exports/ 目录…', false);
      const dl = await api(`/api/projects/${encodeURIComponent(pid)}/export`, {
        method: 'POST',
        body: { taskId, filename, noWait: false },
      });
      if (!dl.ok) {
        if (readyUrl) {
          setExportProgress(100, '云端成片已就绪（可直接浏览器下载）', true);
          resEl.innerHTML = `云端已合成完成：<a class="btn btn-primary btn-xs" href="${esc(readyUrl)}" target="_blank" rel="noopener">直接下载 MP4 ↗</a>`;
          return;
        }
        throw new Error(dl.error?.message || '下载 MP4 失败');
      }

      setExportProgress(100, '导出并保存完成！', true);
      const savedName = dl.data?._localFile || filename;
      toast(`MP4 已保存到本地并开始浏览器下载：${savedName}`, 'success', 5500);
      // Trigger automatic browser download into Chrome Downloads folder too
      try {
        const a = document.createElement('a');
        a.href = `/api/exports/download?file=${encodeURIComponent(savedName)}`;
        a.download = savedName;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } catch {}
      await renderTabExport(el, ctx, project);
    } catch (err) {
      const wrap = document.getElementById('exp-progress-wrap');
      if (wrap) wrap.classList.add('hidden');
      if (resEl) resEl.innerHTML = `<span style="color:var(--danger);">导出出错：${esc(err.message)}</span>`;
      toast(err.message || '导出失败', 'error');
    } finally {
      const rb = document.getElementById('btn-export-run');
      const nb = document.getElementById('btn-export-nowait');
      if (rb) rb.disabled = false;
      if (nb) nb.disabled = false;
    }
  };

  document.getElementById('btn-open-exports-dir')?.addEventListener('click', async () => {
    const r = await api('/api/exports/open-folder', { method: 'POST' });
    if (r.ok) toast(`已打开文件夹：${r.dir}`, 'success');
    else toast(r.error?.message || '无法打开文件夹', 'error');
  });

  const doExport = async (noWait) => {
    if (demo) return toast('示例模式：请登录 B 站后导出真实成片 MP4', 'info');
    const filename = document.getElementById('exp-filename').value.trim();
    const watermark = document.getElementById('exp-watermark').checked;
    const aiMark = document.getElementById('exp-aimark').checked;
    const runBtn = document.getElementById('btn-export-run');
    const noWaitBtn = document.getElementById('btn-export-nowait');
    const resEl = document.getElementById('exp-result');

    if (runBtn) runBtn.disabled = true;
    if (noWaitBtn) noWaitBtn.disabled = true;
    setExportProgress(5, '正在向花生提交导出渲染任务…');
    toast('已提交导出请求，请稍候…', 'info');

    // Always submit with --no-wait first so we get task_id in ~1s and show live progress
    const submitRes = await api(`/api/projects/${encodeURIComponent(pid)}/export`, {
      method: 'POST',
      body: { noWait: true, filename, watermark, aiMark },
    });

    if (!submitRes.ok) {
      if (resEl) resEl.innerHTML = `<span style="color:var(--danger);">提交失败：${esc(submitRes.error?.message || '未知错误')}</span>`;
      toast(submitRes.error?.message || '导出提交失败', 'error');
      if (runBtn) runBtn.disabled = false;
      if (noWaitBtn) noWaitBtn.disabled = false;
      return;
    }

    const taskId = submitRes.data?.task_id || String(submitRes.data?.task || '').replace(/^export:/, '');
    if (noWait || !taskId) {
      toast(`后台导出任务已提交：${submitRes.data?.task || taskId}`, 'success');
      renderTabExport(el, ctx, project);
      return;
    }

    await followAndDownloadExport(taskId, filename, watermark, aiMark);
  };

  document.getElementById('btn-export-run').onclick = () => doExport(false);
  document.getElementById('btn-export-nowait').onclick = () => doExport(true);

  el.querySelectorAll('.resume-export-btn').forEach((btn) => {
    btn.onclick = () => {
      const filename = document.getElementById('exp-filename').value.trim();
      const watermark = document.getElementById('exp-watermark').checked;
      const aiMark = document.getElementById('exp-aimark').checked;
      followAndDownloadExport(btn.dataset.taskid, filename, watermark, aiMark);
    };
  });

  el.querySelectorAll('.stop-task-btn').forEach((btn) => {
    btn.onclick = async () => {
      const r = await api(`/api/projects/${encodeURIComponent(pid)}/tasks/action`, {
        method: 'POST',
        body: { action: 'stop', task: btn.dataset.task },
      });
      if (r.ok) {
        toast('任务已停止', 'success');
        renderTabExport(el, ctx, project);
      } else toast(r.error?.message || '停止失败', 'error');
    };
  });

  const doPub = async (submit) => {
    if (demo) return toast('示例模式不会向 B 站投稿', 'warning');
    if (submit) {
      const ok = await confirmAction({
        title: '确认公开投稿到 Bilibili',
        message: '投稿将提交至你的 B 站账号并进入审核，公开操作不可撤销（下架需去 B 站创作中心）。是否确认提交？',
        command: `hs publish --submit --pid ${pid}`,
        confirmText: '确认正式投稿',
        danger: true,
      });
      if (!ok) return;
    }
    const r = await api(`/api/projects/${encodeURIComponent(pid)}/publish`, {
      method: 'POST',
      body: {
        submit,
        title: document.getElementById('pub-title').value.trim() || undefined,
        tag: document.getElementById('pub-tag').value.trim() || undefined,
      },
    });
    const out = document.getElementById('pub-result');
    out.classList.remove('hidden');
    out.textContent = JSON.stringify(r.ok ? r.data : r.error, null, 2);
    if (r.ok) toast(submit ? '已提交 B 站投稿！' : '已获取投稿预览信息', 'success');
    else toast(r.error?.message || '投稿操作失败', 'error');
  };
  document.getElementById('btn-pub-preview').onclick = () => doPub(false);
  document.getElementById('btn-pub-submit').onclick = () => doPub(true);
}
