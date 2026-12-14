import {
  api,
  esc,
  toast,
  confirmAction,
  copyText,
  uploadFile,
  renderMarkdown,
} from './api.js';
import { openVoicePickerModal } from './views-library.js';

// Persistent studio form state across route switches
const studioForm = {
  targetType: 'standard', // 'standard' | 'flow'
  flowId: '',
  flowName: '',
  inputMode: 'script', // 'script' | 'audio'
  script: '',
  audio: '',
  transcript: '',
  aspect: '16:9',
  locale: 'zh-CN',
  voice: '',
  voiceLabel: '',
  mode: 'auto', // clip | mg | auto (for hs make)
  fast: false,
  preference: '',
  materials: [], // array of paths / urls / ids
  exportOut: true,
  outFilename: '',
  watermark: false,
  aiMark: true,
};

let flowsCache = null;
let flowSearch = '';
let flowActiveTag = '全部';
let flowTab = 'public'; // 'public' | 'mine' | 'dev'

export function prefillStudioWithFlow(flow) {
  studioForm.targetType = 'flow';
  studioForm.flowId = String(flow.plugin_id || flow.id || '');
  studioForm.flowName = flow.name || '';
  if (Array.isArray(flow.aspect_ratios) && flow.aspect_ratios.length > 0) {
    studioForm.aspect = flow.aspect_ratios[0];
  }
}

export function prefillStudioWithVoice({ id = '', label = '' }) {
  studioForm.voice = String(id || '');
  studioForm.voiceLabel = label || '';
}

function buildCliPreview(action = 'create') {
  const parts = ['hs', action === 'make' ? 'make' : 'project create'];
  if (studioForm.targetType === 'flow' && studioForm.flowId) {
    parts.push('--flow', studioForm.flowId);
  }
  if (studioForm.inputMode === 'audio') {
    parts.push('--audio', JSON.stringify(studioForm.audio || './narration.m4a'));
    if (studioForm.transcript.trim()) {
      parts.push('--transcript', JSON.stringify(studioForm.transcript.trim().slice(0, 48)));
    }
  } else {
    const s = studioForm.script.trim() || '在这里输入视频文稿或一句话创意';
    parts.push('--script', JSON.stringify(s.length > 60 ? s.slice(0, 57) + '...' : s));
  }
  if (studioForm.aspect) parts.push('--aspect', studioForm.aspect);
  if (studioForm.locale && studioForm.locale !== 'zh-CN') parts.push('--locale', studioForm.locale);
  if (studioForm.voice.trim()) parts.push('--voice', JSON.stringify(studioForm.voice.trim()));
  if (studioForm.targetType === 'standard') {
    if (studioForm.fast) parts.push('--fast');
    if (action === 'make' && studioForm.mode !== 'auto') parts.push('--mode', studioForm.mode);
  }
  if (studioForm.preference.trim()) {
    parts.push('--preference', JSON.stringify(studioForm.preference.trim()));
  }
  for (const m of studioForm.materials) {
    parts.push('--material', JSON.stringify(m));
  }
  if (action === 'make' && studioForm.exportOut) {
    parts.push('--out', studioForm.outFilename.trim() || './output.mp4');
    if (studioForm.watermark) parts.push('--watermark');
    if (!studioForm.aiMark) parts.push('--no-ai-mark');
  }
  return parts.join(' ');
}

export async function renderStudioView(container, ctx) {
  const signedIn = ctx.state.auth?.signedIn;
  const demo = ctx.state.demoMode;
  const hasAdvanced =
    studioForm.inputMode === 'audio' ||
    studioForm.locale !== 'zh-CN' ||
    Boolean(studioForm.voice.trim()) ||
    Boolean(studioForm.preference.trim()) ||
    studioForm.mode !== 'auto' ||
    studioForm.fast ||
    studioForm.materials.length > 0;

  container.innerHTML = `
    <div class="view-container">
      ${
        !signedIn && !demo
          ? `<div class="notice-bar notice-info">
              <span><strong>提示：</strong>当前尚未登录 B 站账号。登录 B 站后即可直接生成视频。</span>
              <div style="display:flex;gap:8px;flex-shrink:0;">
                <button class="btn btn-sm btn-teal" id="studio-open-login">登录 B 站</button>
                <button class="btn btn-sm btn-outline" id="studio-enable-demo">示例预览</button>
              </div>
            </div>`
          : ''
      }

      <div class="studio-split">
        <!-- Left: Ultra-Simple Creator -->
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">说一句话，就能做视频</h2>
              <span style="font-size:12px;color:var(--ink-muted);">下面只需写你想做什么，其他选项全部自动由花生搞定</span>
            </div>
            <div class="seg-tabs" id="studio-target-tabs">
              <button class="seg-tab ${studioForm.targetType === 'standard' ? 'active' : ''}" data-target="standard">标准版</button>
              <button class="seg-tab ${studioForm.targetType === 'flow' ? 'active' : ''}" data-target="flow">工作流</button>
            </div>
          </div>

          <div class="panel-body" style="display:flex;flex-direction:column;gap:14px;">
            ${
              studioForm.targetType === 'flow'
                ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-radius:var(--radius-sm);background:var(--bg-canvas);border:1px solid var(--border);">
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                      <span style="font-size:12.5px;font-weight:600;">已选工作流：</span>
                      <input class="input mono" id="studio-flow-id" style="width:92px;padding:4px 8px;" placeholder="ID 如 49" value="${esc(studioForm.flowId)}" />
                      <span class="badge badge-teal" id="studio-flow-name-badge">${
                        studioForm.flowName ? esc(studioForm.flowName) : '从右侧或广场挑一个'
                      }</span>
                    </div>
                    <button class="btn btn-ghost btn-xs" id="studio-pick-flow-btn">换一个 →</button>
                  </div>`
                : ''
            }

            ${
              studioForm.inputMode === 'script'
                ? `<div class="field">
                    <textarea class="textarea" id="studio-script" rows="6" style="font-size:14.5px;min-height:145px;" placeholder="直接说你想做什么视频，或者粘贴文稿即可。\n\n例如：给第一次游西湖的人做一条竖屏步行指南，分三个场景：湖面、长堤、断桥。">${esc(studioForm.script)}</textarea>
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-top:4px;">
                      <div style="display:flex;gap:6px;flex-wrap:wrap;">
                        <button class="btn btn-ghost btn-xs studio-sample-btn" data-sample="给第一次游西湖的人做一条竖屏步行指南，分三个场景：湖面、长堤、断桥。地名要留够时间让人看清。">试试：西湖指南</button>
                        <button class="btn btn-ghost btn-xs studio-sample-btn" data-sample="用 30 秒讲清楚宋代点茶的击拂手法与茶百戏，节奏明快，适合科普受众。">试试：宋代点茶</button>
                        <button class="btn btn-ghost btn-xs studio-sample-btn" data-sample="盘点 2026 年最实用的 3 个 AI 工具，客观务实不吹嘘。">试试：AI 工具盘点</button>
                      </div>
                      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-outline btn-xs" id="studio-quick-voice-btn" title="打开音色列表试听并选择">
                          🎙 音色：${esc(studioForm.voiceLabel || studioForm.voice || '自动选择')} ▾
                        </button>
                        <select class="select" id="studio-aspect" style="width:auto;padding:4px 10px;font-size:12.5px;">
                          <option value="16:9" ${studioForm.aspect === '16:9' ? 'selected' : ''}>16:9 横屏</option>
                          <option value="9:16" ${studioForm.aspect === '9:16' ? 'selected' : ''}>9:16 竖屏</option>
                        </select>
                      </div>
                    </div>
                  </div>`
                : `<div class="field">
                    <label class="field-label">
                      <span>上传你自己的配音录音</span>
                      <button class="btn btn-ghost btn-xs" id="switch-back-script">改回写文字</button>
                    </label>
                    <div style="display:flex;gap:8px;">
                      <input class="input mono" id="studio-audio" placeholder="点击右侧上传音频，或粘贴公开 URL" value="${esc(studioForm.audio)}" />
                      <label class="btn btn-outline" style="cursor:pointer;">
                        上传音频
                        <input type="file" id="studio-audio-file" accept="audio/*,video/mp4" hidden />
                      </label>
                    </div>
                    <textarea class="textarea" id="studio-transcript" rows="3" style="margin-top:6px;" placeholder="可选：粘贴对应逐字稿（留空会自动语音识别）">${esc(studioForm.transcript)}</textarea>
                  </div>`
            }

            <!-- Primary CTA Row -->
            <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;padding-top:4px;">
              <div style="font-size:12px;color:var(--ink-muted);">
                ${studioForm.targetType === 'standard' ? '💡 推荐先点「看分镜与报价」，不扣积分，满意再开工' : '💡 工作流将通过对话引导你完成成片'}
              </div>
              <div style="display:flex;gap:10px;flex-wrap:wrap;">
                <button class="btn btn-outline" id="btn-create-draft">
                  <span>先看分镜与报价（不扣费）</span>
                </button>
                <button class="btn btn-primary" id="btn-make-stream">
                  <span>一键直接成片</span>
                </button>
              </div>
            </div>

            <!-- Collapsible Optional Advanced Options -->
            <details id="studio-advanced-box" ${hasAdvanced ? 'open' : ''} style="border-top:1px solid var(--border);padding-top:12px;">
              <summary style="cursor:pointer;font-size:13px;font-weight:600;color:var(--ink-secondary);user-select:none;">
                更多可选设置（配音录音 / 音色 / 风格 / 素材附件 / CLI 预览，全部可留空）
              </summary>

              <div style="display:flex;flex-direction:column;gap:14px;margin-top:14px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
                  <span class="field-label" style="margin:0;">输入方式</span>
                  <div class="seg-tabs" id="studio-input-tabs">
                    <button class="seg-tab ${studioForm.inputMode === 'script' ? 'active' : ''}" data-mode="script">文字 / 文稿</button>
                    <button class="seg-tab ${studioForm.inputMode === 'audio' ? 'active' : ''}" data-mode="audio">真人配音录音</button>
                  </div>
                </div>

                <div class="grid-2">
                  <div class="field">
                    <label class="field-label">配音音色（可选）</label>
                    <div style="display:flex;gap:6px;">
                      <input class="input" id="studio-voice" placeholder="留空自动配音，或点右侧挑选" value="${esc(studioForm.voice)}" />
                      <button type="button" class="btn btn-secondary btn-sm" id="studio-adv-voice-btn">试听挑选</button>
                    </div>
                  </div>
                  <div class="field">
                    <label class="field-label">内容语言（可选）</label>
                    <select class="select" id="studio-locale">
                      <option value="zh-CN" ${studioForm.locale === 'zh-CN' ? 'selected' : ''}>简体中文 (zh-CN)</option>
                      <option value="en-US" ${studioForm.locale === 'en-US' ? 'selected' : ''}>English (en-US)</option>
                    </select>
                  </div>
                </div>

                <div class="grid-2">
                  <div class="field">
                    <label class="field-label">单次风格要求（可选）</label>
                    <input class="input" id="studio-pref" placeholder='例如 "纪实风:克制平实，多用数字"' value="${esc(studioForm.preference)}" />
                  </div>
                  ${
                    studioForm.targetType === 'standard'
                      ? `<div class="field">
                          <label class="field-label">一键成片画面风格</label>
                          <select class="select" id="studio-mode">
                            <option value="auto" ${studioForm.mode === 'auto' ? 'selected' : ''}>自动决定（默认）</option>
                            <option value="clip" ${studioForm.mode === 'clip' ? 'selected' : ''}>实拍素材剪辑为主</option>
                            <option value="mg" ${studioForm.mode === 'mg' ? 'selected' : ''}>素材 + MG 动效</option>
                          </select>
                        </div>`
                      : `<div></div>`
                  }
                </div>

                <div class="field">
                  <label class="field-label">
                    <span>附带本地素材 / 附件（可选）</span>
                  </label>
                  <div style="display:flex;gap:8px;">
                    <input class="input mono" id="studio-mat-input" placeholder="素材库 ID 或公开 URL" />
                    <button class="btn btn-secondary btn-sm" id="studio-mat-add-btn">添加</button>
                    <label class="btn btn-outline btn-sm" style="cursor:pointer;">
                      上传文件
                      <input type="file" id="studio-mat-file" multiple hidden />
                    </label>
                  </div>
                  <div class="chip-list" id="studio-mat-chips" style="margin-top:4px;">
                    ${studioForm.materials
                      .map(
                        (m, idx) =>
                          `<span class="badge badge-neutral mono">${esc(m.length > 36 ? '...' + m.slice(-32) : m)} <button class="btn-ghost" data-rm-mat="${idx}" style="border:none;cursor:pointer;padding:0 3px;">×</button></span>`
                      )
                      .join('')}
                  </div>
                </div>

                ${
                  studioForm.targetType === 'standard'
                    ? `<div style="display:flex;flex-wrap:wrap;gap:18px;align-items:center;">
                        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:13px;">
                          <input type="checkbox" id="studio-fast" ${studioForm.fast ? 'checked' : ''} />
                          <span>优先队列加速（额外花费积分）</span>
                        </label>
                        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:13px;">
                          <input type="checkbox" id="studio-export-out" ${studioForm.exportOut ? 'checked' : ''} />
                          <span>一键成片后自动下载 MP4</span>
                        </label>
                      </div>`
                    : ''
                }

                <div>
                  <div class="field-label" style="margin-bottom:6px;">
                    <span>对应 CLI 命令预览</span>
                    <div style="display:flex;gap:6px;">
                      <button class="btn btn-ghost btn-xs" id="copy-create-cmd">复制 create</button>
                      <button class="btn btn-ghost btn-xs" id="copy-make-cmd">复制 make</button>
                    </div>
                  </div>
                  <div class="cli-preview-box">
                    <code id="studio-cli-preview"><span class="prompt-sigil">$</span>${esc(buildCliPreview('create'))}</code>
                  </div>
                </div>
              </div>
            </details>
          </div>
        </div>

        <!-- Right: Live Progress + Quick Flows -->
        <div style="display:flex;flex-direction:column;gap:16px;">
          <div class="panel" id="studio-stream-panel">
            <div class="panel-header">
              <h2 class="panel-title">制作进度</h2>
              <span class="badge badge-neutral" id="studio-stream-status">待命</span>
            </div>
            <div class="panel-body">
              <div id="studio-stream-log" class="console-output" style="min-height:160px;max-height:300px;">写一句话，点「先看分镜与报价」或「一键直接成片」即可开始。</div>
            </div>
          </div>

          <div class="panel">
            <div class="panel-header">
              <h2 class="panel-title">热门工作流（点一下直接套用）</h2>
              <button class="btn btn-ghost btn-xs" id="studio-all-flows-btn">全部 18 个 →</button>
            </div>
            <div class="panel-body" id="studio-quick-flows" style="display:flex;flex-direction:column;gap:10px;">
              <div style="color:var(--ink-muted);font-size:13px;">正在加载工作流…</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const updatePreview = () => {
    const el = document.getElementById('studio-cli-preview');
    if (el) el.innerHTML = `<span class="prompt-sigil">$</span>${esc(buildCliPreview('create'))}`;
  };

  // Bind login / demo buttons if present
  document.getElementById('studio-open-login')?.addEventListener('click', () => ctx.openAuthModal());
  document.getElementById('studio-enable-demo')?.addEventListener('click', () => ctx.setDemoMode(true));
  document.getElementById('studio-pick-flow-btn')?.addEventListener('click', () => ctx.navigate('flows'));
  document.getElementById('studio-all-flows-btn')?.addEventListener('click', () => ctx.navigate('flows'));

  // Target tabs
  container.querySelectorAll('#studio-target-tabs .seg-tab').forEach((btn) => {
    btn.onclick = () => {
      studioForm.targetType = btn.dataset.target;
      renderStudioView(container, ctx);
    };
  });

  // Input tabs
  container.querySelectorAll('#studio-input-tabs .seg-tab').forEach((btn) => {
    btn.onclick = () => {
      studioForm.inputMode = btn.dataset.mode;
      renderStudioView(container, ctx);
    };
  });
  document.getElementById('switch-back-script')?.addEventListener('click', () => {
    studioForm.inputMode = 'script';
    renderStudioView(container, ctx);
  });

  // Field listeners
  const bindVal = (id, key, isBool = false) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener(isBool ? 'change' : 'input', () => {
      studioForm[key] = isBool ? el.checked : el.value;
      updatePreview();
    });
  };
  bindVal('studio-flow-id', 'flowId');
  bindVal('studio-script', 'script');
  bindVal('studio-audio', 'audio');
  bindVal('studio-transcript', 'transcript');
  bindVal('studio-aspect', 'aspect');
  bindVal('studio-locale', 'locale');
  bindVal('studio-voice', 'voice');
  bindVal('studio-mode', 'mode');
  bindVal('studio-pref', 'preference');
  bindVal('studio-fast', 'fast', true);
  bindVal('studio-export-out', 'exportOut', true);

  const openStudioVoicePicker = () => {
    openVoicePickerModal({
      currentVoice: studioForm.voice,
      demoMode: ctx.state.demoMode,
      signedIn: ctx.state.auth?.signedIn,
      onPick: ({ id, label }) => {
        studioForm.voice = id;
        studioForm.voiceLabel = label;
        renderStudioView(container, ctx);
        toast(id ? `已选择音色：${label}` : '已恢复默认自动配音', 'success');
      },
    });
  };
  document.getElementById('studio-quick-voice-btn')?.addEventListener('click', openStudioVoicePicker);
  document.getElementById('studio-adv-voice-btn')?.addEventListener('click', openStudioVoicePicker);

  container.querySelectorAll('.studio-sample-btn').forEach((btn) => {
    btn.onclick = () => {
      studioForm.script = btn.dataset.sample;
      const ta = document.getElementById('studio-script');
      if (ta) ta.value = studioForm.script;
      updatePreview();
    };
  });

  // Upload audio
  document.getElementById('studio-audio-file')?.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    toast(`正在上传音频 ${f.name}…`);
    const r = await uploadFile(f);
    if (r.ok) {
      studioForm.audio = r.path;
      const inp = document.getElementById('studio-audio');
      if (inp) inp.value = r.path;
      updatePreview();
      toast('音频已暂存到本地，准备提交给 hs CLI', 'success');
    } else {
      toast('上传失败', 'error');
    }
  });

  // Material add & upload
  const addMaterialVal = () => {
    const inp = document.getElementById('studio-mat-input');
    const v = inp?.value.trim();
    if (!v) return;
    studioForm.materials.push(v);
    renderStudioView(container, ctx);
  };
  document.getElementById('studio-mat-add-btn')?.addEventListener('click', addMaterialVal);
  document.getElementById('studio-mat-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addMaterialVal();
    }
  });
  document.getElementById('studio-mat-file')?.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    for (const f of files) {
      toast(`正在上传 ${f.name}…`);
      const r = await uploadFile(f);
      if (r.ok) studioForm.materials.push(r.path);
    }
    renderStudioView(container, ctx);
  });
  container.querySelectorAll('[data-rm-mat]').forEach((btn) => {
    btn.onclick = () => {
      studioForm.materials.splice(Number(btn.dataset.rmMat), 1);
      renderStudioView(container, ctx);
    };
  });

  document.getElementById('copy-create-cmd')?.addEventListener('click', () => copyText(buildCliPreview('create')));
  document.getElementById('copy-make-cmd')?.addEventListener('click', () => copyText(buildCliPreview('make')));

  // Submit: Create draft project
  document.getElementById('btn-create-draft')?.addEventListener('click', async () => {
    if (ctx.state.demoMode) {
      toast('示例模式下已为你打开演示项目', 'warning');
      ctx.openProject('982736451008842');
      return;
    }
    if (!ctx.state.auth?.signedIn) {
      toast('请先登录 B 站账号后再创建云端项目', 'warning');
      ctx.openAuthModal();
      return;
    }
    if (studioForm.inputMode === 'script' && !studioForm.script.trim()) {
      toast('请先填写视频文稿或一句话创意', 'warning');
      return;
    }
    if (studioForm.targetType === 'flow' && !studioForm.flowId.trim()) {
      toast('请填写或选择一个工作流 ID', 'warning');
      return;
    }

    const needWarn = studioForm.fast || studioForm.targetType === 'flow' || studioForm.materials.length > 0;
    if (needWarn) {
      const ok = await confirmAction({
        title: '确认创建视频项目',
        message:
          studioForm.targetType === 'flow'
            ? '工作流项目运行过程中可能消耗积分（无分镜报价确认步骤）。是否继续创建？'
            : '创建项目附带优先队列或新素材分析可能产生积分费用。是否继续？',
        command: buildCliPreview('create'),
        confirmText: '创建项目',
      });
      if (!ok) return;
    }

    const logEl = document.getElementById('studio-stream-log');
    const stEl = document.getElementById('studio-stream-status');
    stEl.className = 'badge badge-teal';
    stEl.textContent = '创建中…';
    logEl.textContent = `$ ${buildCliPreview('create')}\n正在调用花生服务创建项目…`;

    const r = await api('/api/projects', {
      method: 'POST',
      body: {
        flowId: studioForm.targetType === 'flow' ? studioForm.flowId.trim() : null,
        inputMode: studioForm.inputMode,
        script: studioForm.script.trim(),
        audio: studioForm.audio.trim(),
        transcript: studioForm.transcript.trim(),
        aspect: studioForm.aspect,
        locale: studioForm.locale,
        voice: studioForm.voice.trim(),
        fast: studioForm.fast,
        preference: studioForm.preference.trim(),
        materials: studioForm.materials,
      },
    });

    if (r.ok && r.data?.pid) {
      stEl.className = 'badge badge-success';
      stEl.textContent = '已创建';
      logEl.textContent = JSON.stringify(r.data, null, 2);
      toast(`项目已创建：PID ${r.data.pid}`, 'success');
      setTimeout(() => ctx.openProject(String(r.data.pid)), 600);
    } else {
      stEl.className = 'badge badge-danger';
      stEl.textContent = '失败';
      logEl.textContent = JSON.stringify(r.error || r, null, 2);
      toast(r.error?.message || '创建失败', 'error');
    }
  });

  // Submit: One-click Make (SSE stream)
  document.getElementById('btn-make-stream')?.addEventListener('click', async () => {
    if (ctx.state.demoMode) {
      toast('示例模式不消耗真实积分，已打开已完成演示项目', 'warning');
      ctx.openProject('982736451002311');
      return;
    }
    if (!ctx.state.auth?.signedIn) {
      toast('请先登录 B 站账号', 'warning');
      ctx.openAuthModal();
      return;
    }
    if (studioForm.inputMode === 'script' && !studioForm.script.trim()) {
      toast('请先填写视频文稿', 'warning');
      return;
    }
    const ok = await confirmAction({
      title: '确认执行一键制作 (hs make)',
      message: 'hs make 会自动确认分镜方案并消耗账户积分，确认后无法撤销。如想先查看分镜和报价，请点击「创建项目草案」。',
      command: buildCliPreview('make'),
      confirmText: '确认消耗积分并开始制作',
      danger: true,
    });
    if (!ok) return;

    const logEl = document.getElementById('studio-stream-log');
    const stEl = document.getElementById('studio-stream-status');
    stEl.className = 'badge badge-accent';
    stEl.textContent = '流式执行中…';
    logEl.textContent = '';

    const appendLine = (txt) => {
      logEl.textContent += txt + '\n';
      logEl.scrollTop = logEl.scrollHeight;
    };

    try {
      const resp = await fetch('/api/stream/make', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          flowId: studioForm.targetType === 'flow' ? studioForm.flowId.trim() : null,
          inputMode: studioForm.inputMode,
          script: studioForm.script.trim(),
          audio: studioForm.audio.trim(),
          transcript: studioForm.transcript.trim(),
          aspect: studioForm.aspect,
          locale: studioForm.locale,
          voice: studioForm.voice.trim(),
          mode: studioForm.mode,
          fast: studioForm.fast,
          preference: studioForm.preference.trim(),
          materials: studioForm.materials,
          exportOut: studioForm.exportOut,
          outFilename: studioForm.outFilename,
          watermark: studioForm.watermark,
          aiMark: studioForm.aiMark,
        }),
      });
      const reader = resp.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const blocks = buf.split('\n\n');
        buf = blocks.pop() || '';
        for (const blk of blocks) {
          const evLine = blk.split('\n').find((l) => l.startsWith('event: '));
          const dataLine = blk.split('\n').find((l) => l.startsWith('data: '));
          if (!dataLine) continue;
          const ev = evLine ? evLine.slice(7) : 'message';
          const payload = JSON.parse(dataLine.slice(6));
          if (ev === 'meta') {
            appendLine(`$ ${payload.cmd}`);
          } else if (ev === 'progress') {
            appendLine(`[${payload.event || 'progress'}] ${JSON.stringify(payload)}`);
          } else if (ev === 'log') {
            appendLine(payload.text);
          } else if (ev === 'done') {
            if (payload.ok) {
              stEl.className = 'badge badge-success';
              stEl.textContent = '已完成';
              appendLine('\n✓ 制作完成:\n' + JSON.stringify(payload.data, null, 2));
              toast('视频制作完成！', 'success');
            } else {
              stEl.className = 'badge badge-warning';
              stEl.textContent = `停止 (exit ${payload.exitCode})`;
              appendLine('\n! 停止 / 错误:\n' + JSON.stringify(payload.error || payload, null, 2));
              toast(payload.error?.message || `make 结束 (exit ${payload.exitCode})`, 'warning');
            }
          }
        }
      }
    } catch (err) {
      stEl.className = 'badge badge-danger';
      stEl.textContent = '连接中断';
      appendLine(`错误: ${err.message}`);
    }
  });

  // Load 3 featured real flows into the right sidebar card
  loadQuickFlows(ctx);
}

async function loadQuickFlows(ctx) {
  const el = document.getElementById('studio-quick-flows');
  if (!el) return;
  if (!flowsCache) {
    const r = await api('/api/flows');
    if (r.ok && Array.isArray(r.data?.list)) {
      flowsCache = r.data.list;
    }
  }
  if (!flowsCache || flowsCache.length === 0) {
    el.innerHTML = `<div style="font-size:12.5px;color:var(--ink-muted);">暂未获取到公开工作流列表。</div>`;
    return;
  }
  const top3 = flowsCache.slice(0, 3);
  el.innerHTML = top3
    .map(
      (f) => `
      <div style="display:flex;gap:10px;align-items:center;padding:8px;border:1px solid var(--border);border-radius:var(--radius-sm);cursor:pointer;" data-quick-flow="${esc(f.plugin_id)}">
        <img src="${esc(f.cover_url)}" referrerpolicy="no-referrer" alt="${esc(f.name)}" style="width:76px;height:44px;object-fit:cover;border-radius:5px;flex-shrink:0;background:var(--bg-subtle);" />
        <div style="min-width:0;flex:1;">
          <div style="font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(f.name)}</div>
          <div style="font-size:11.5px;color:var(--ink-muted);display:flex;gap:8px;">
            <span class="mono">#${esc(f.plugin_id)}</span>
            <span>${esc(f.creator_name || '')}</span>
            ${f.est_cost ? `<span>约 ${f.est_cost.min}-${f.est_cost.max} 积分</span>` : ''}
          </div>
        </div>
      </div>`
    )
    .join('');

  el.querySelectorAll('[data-quick-flow]').forEach((card) => {
    card.onclick = () => {
      const f = flowsCache.find((x) => String(x.plugin_id) === card.dataset.quickFlow);
      if (f) {
        prefillStudioWithFlow(f);
        toast(`已切换至工作流 #${f.plugin_id}「${f.name}」`, 'success');
        renderStudioView(document.getElementById('main-view'), ctx);
      }
    };
  });
}

// ══════════════════════════════════════════════════
// FLOWS HUB VIEW (REAL LIVE hs flow ls & flow show)
// ══════════════════════════════════════════════════
export async function renderFlowsView(container, ctx) {
  container.innerHTML = `
    <div class="view-container">
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;">
        <div class="seg-tabs" id="flows-subtabs">
          <button class="seg-tab ${flowTab === 'public' ? 'active' : ''}" data-tab="public">公开工作流广场 (无需登录)</button>
          <button class="seg-tab ${flowTab === 'mine' ? 'active' : ''}" data-tab="mine">我的工作流 (--mine)</button>
          <button class="seg-tab ${flowTab === 'dev' ? 'active' : ''}" data-tab="dev">本地开发工具 (init / pack)</button>
        </div>

        ${
          flowTab === 'public'
            ? `<div style="display:flex;gap:8px;align-items:center;">
                <input class="input" id="flow-search-input" style="width:240px;" placeholder="搜索工作流名称、创作者、标签…" value="${esc(flowSearch)}" />
                <button class="btn btn-secondary btn-sm" id="flow-reload-btn">重新拉取</button>
              </div>`
            : ''
        }
      </div>

      <div id="flows-content">
        <div class="empty-state"><span class="spinner"></span> 正在运行 <code>hs flow ls --json</code>…</div>
      </div>
    </div>
  `;

  container.querySelectorAll('#flows-subtabs .seg-tab').forEach((btn) => {
    btn.onclick = () => {
      flowTab = btn.dataset.tab;
      renderFlowsView(container, ctx);
    };
  });

  if (flowTab === 'public') {
    await renderPublicFlows(container, ctx);
  } else if (flowTab === 'mine') {
    await renderMyFlows(container, ctx);
  } else {
    renderFlowDevTools(container, ctx);
  }
}

async function renderPublicFlows(container, ctx) {
  const content = document.getElementById('flows-content');
  const searchInput = document.getElementById('flow-search-input');

  const fetchAndDraw = async (force = false) => {
    if (!flowsCache || force) {
      content.innerHTML = `<div class="empty-state"><span class="spinner"></span> 正在通过 <code>hs flow ls --json</code> 拉取实时公开工作流…</div>`;
      const r = await api('/api/flows');
      if (!r.ok) {
        content.innerHTML = `<div class="empty-state"><h3>加载工作流失败</h3><p>${esc(r.error?.message || '未知错误')}</p></div>`;
        return;
      }
      flowsCache = r.data?.list || [];
    }

    const badge = document.getElementById('nav-flows-badge');
    if (badge) badge.textContent = String(flowsCache.length);

    // Collect top tags
    const tagCounts = new Map();
    for (const f of flowsCache) {
      for (const t of f.tags || []) {
        tagCounts.set(t.name, (tagCounts.get(t.name) || 0) + 1);
      }
    }
    const topTags = ['全部', ...[...tagCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map((x) => x[0])];

    const kw = flowSearch.trim().toLowerCase();
    const filtered = flowsCache.filter((f) => {
      const matchTag = flowActiveTag === '全部' || (f.tags || []).some((t) => t.name === flowActiveTag);
      if (!matchTag) return false;
      if (!kw) return true;
      const hay = `${f.plugin_id} ${f.name} ${f.summary} ${f.creator_name} ${(f.tags || []).map((t) => t.name).join(' ')}`.toLowerCase();
      return hay.includes(kw);
    });

    content.innerHTML = `
      <div class="chip-list" style="margin-bottom:16px;" id="flow-tag-chips">
        ${topTags
          .map(
            (t) => `<button class="filter-chip ${flowActiveTag === t ? 'active' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`
          )
          .join('')}
      </div>

      ${
        filtered.length === 0
          ? `<div class="empty-state"><h3>没有匹配的工作流</h3><p>试试清除关键词或切换标签筛选。</p></div>`
          : `<div class="flow-grid">
              ${filtered
                .map(
                  (f) => `
                  <article class="flow-card" data-flow-id="${esc(f.plugin_id)}">
                    <div class="flow-cover-wrap">
                      <img src="${esc(f.cover_url)}" referrerpolicy="no-referrer" loading="lazy" alt="${esc(f.name)}" />
                      <span class="flow-id-chip">#${esc(f.plugin_id)}</span>
                      <div class="flow-ratio-chips">
                        ${(f.aspect_ratios || []).map((r) => `<span class="flow-ratio-chip">${esc(r)}</span>`).join('')}
                      </div>
                    </div>
                    <div class="flow-card-body">
                      <h3 class="flow-card-title">${esc(f.name)}</h3>
                      <p class="flow-card-summary">${esc(f.summary || '')}</p>
                      <div class="flow-tags">
                        ${(f.tags || [])
                          .slice(0, 4)
                          .map((t) => `<span class="flow-tag">${esc(t.name)}</span>`)
                          .join('')}
                      </div>
                      <div class="flow-card-footer">
                        <div class="creator-chip">
                          ${
                            f.creator_face
                              ? `<img src="${esc(f.creator_face)}" referrerpolicy="no-referrer" alt="" />`
                              : ''
                          }
                          <span>${esc(f.creator_name || '花生创作者')}</span>
                        </div>
                        <div class="mono tabular" style="font-size:11.5px;">
                          ${f.est_cost ? `${f.est_cost.min}-${f.est_cost.max}分` : ''}
                          ${f.use_count ? ` · ${f.use_count}用` : ''}
                        </div>
                      </div>
                    </div>
                  </article>`
                )
                .join('')}
            </div>`
      }
    `;

    content.querySelectorAll('#flow-tag-chips .filter-chip').forEach((btn) => {
      btn.onclick = () => {
        flowActiveTag = btn.dataset.tag;
        fetchAndDraw(false);
      };
    });

    content.querySelectorAll('.flow-card').forEach((card) => {
      card.onclick = () => openFlowDetailDrawer(card.dataset.flowId, ctx);
    });
  };

  searchInput?.addEventListener('input', () => {
    flowSearch = searchInput.value;
    fetchAndDraw(false);
  });
  document.getElementById('flow-reload-btn')?.addEventListener('click', () => fetchAndDraw(true));
  await fetchAndDraw(false);
}

async function openFlowDetailDrawer(flowId, ctx) {
  const backdrop = document.getElementById('flow-drawer-backdrop');
  const drawer = document.getElementById('flow-slide-drawer');
  backdrop.classList.remove('hidden');
  backdrop.onclick = (e) => {
    if (e.target === backdrop) backdrop.classList.add('hidden');
  };

  drawer.innerHTML = `<div class="modal-header"><h2>工作流 #${esc(flowId)}</h2><button class="icon-btn" id="close-flow-drawer">✕</button></div>
    <div class="modal-body"><div class="empty-state"><span class="spinner"></span> 正在执行 <code>hs flow show ${esc(flowId)} --json</code>…</div></div>`;
  document.getElementById('close-flow-drawer').onclick = () => backdrop.classList.add('hidden');

  const r = await api(`/api/flows/${encodeURIComponent(flowId)}`);
  const info = r.data?.info || flowsCache?.find((x) => String(x.plugin_id) === String(flowId));
  if (!info) {
    drawer.querySelector('.modal-body').innerHTML = `<div class="notice-bar notice-danger">${esc(r.error?.message || '无法加载工作流详情')}</div>`;
    return;
  }

  drawer.innerHTML = `
    <div class="modal-header">
      <div>
        <h2 style="margin:0;">${esc(info.name)}</h2>
        <span class="mono" style="font-size:12px;color:var(--ink-muted);">Flow #${esc(info.plugin_id)} · 作者 ${esc(info.creator_name || '')}</span>
      </div>
      <button class="icon-btn" id="close-flow-drawer">✕</button>
    </div>
    <div class="modal-body" style="flex:1;">
      ${
        info.cover_url
          ? `<img src="${esc(info.cover_url)}" referrerpolicy="no-referrer" alt="${esc(info.name)}" style="width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:var(--radius-md);background:var(--bg-subtle);" />`
          : ''
      }
      <div class="grid-3">
        <div class="stat-card" style="padding:10px 12px;">
          <div class="stat-label">预估消耗</div>
          <div class="stat-value" style="font-size:16px;">${info.est_cost ? `${info.est_cost.min}–${info.est_cost.max} 积分` : '按实计费'}</div>
        </div>
        <div class="stat-card" style="padding:10px 12px;">
          <div class="stat-label">预估耗时</div>
          <div class="stat-value" style="font-size:16px;">${info.est_duration ? `${info.est_duration.min}–${info.est_duration.max} 分钟` : '—'}</div>
        </div>
        <div class="stat-card" style="padding:10px 12px;">
          <div class="stat-label">累计使用</div>
          <div class="stat-value" style="font-size:16px;">${info.use_count ?? '—'}</div>
        </div>
      </div>

      ${
        info.guide_text
          ? `<div class="notice-bar notice-info" style="margin:0;flex-direction:column;align-items:flex-start;gap:4px;">
              <strong>输入引导：</strong>
              <span>${esc(info.guide_text)}</span>
            </div>`
          : ''
      }

      <div>
        <div class="field-label" style="margin-bottom:6px;">工作流简介</div>
        <div style="white-space:pre-wrap;font-size:13.5px;color:var(--ink-secondary);line-height:1.65;">${esc(info.summary || '暂无简介')}</div>
      </div>

      ${
        info.description
          ? `<div>
              <div class="field-label" style="margin-bottom:6px;">详细说明</div>
              <div class="markdown-body">${renderMarkdown(info.description)}</div>
            </div>`
          : ''
      }

      <div class="cli-preview-box">
        <code><span class="prompt-sigil">$</span>hs project create --flow ${esc(info.plugin_id)} --script "你的创作需求"</code>
        <button class="btn btn-ghost btn-xs" id="drawer-copy-cmd">复制</button>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-outline" id="drawer-close-btn">关闭</button>
      <button class="btn btn-primary" id="drawer-use-flow-btn">用此工作流开始创作 →</button>
    </div>
  `;

  document.getElementById('close-flow-drawer').onclick = () => backdrop.classList.add('hidden');
  document.getElementById('drawer-close-btn').onclick = () => backdrop.classList.add('hidden');
  document.getElementById('drawer-copy-cmd').onclick = () =>
    copyText(`hs project create --flow ${info.plugin_id} --script "你的创作需求"`);
  document.getElementById('drawer-use-flow-btn').onclick = () => {
    prefillStudioWithFlow(info);
    backdrop.classList.add('hidden');
    ctx.navigate('studio');
    toast(`已载入工作流 #${info.plugin_id}「${info.name}」`, 'success');
  };
}

async function renderMyFlows(container, ctx) {
  const content = document.getElementById('flows-content');
  if (!ctx.state.auth?.signedIn) {
    content.innerHTML = `
      <div class="empty-state">
        <h3>查看我的工作流需要登录 B 站账号</h3>
        <p>登录后可通过 <code>hs flow ls --mine</code> 管理你创建的自见、审核中与已公开工作流。</p>
        <button class="btn btn-primary" id="myflow-login-btn">立即登录 B 站</button>
      </div>`;
    document.getElementById('myflow-login-btn').onclick = () => ctx.openAuthModal();
    return;
  }

  const r = await api('/api/flows?mine=1&state=all&limit=50');
  if (!r.ok) {
    content.innerHTML = `<div class="notice-bar notice-danger">${esc(r.error?.message || '读取失败')}</div>`;
    return;
  }
  const rows = r.data?.list || [];
  if (rows.length === 0) {
    content.innerHTML = `<div class="empty-state"><h3>还没有发布过工作流</h3><p>切换到「本地开发工具」使用 <code>hs flow init</code> 创建你的第一个工作流工程。</p></div>`;
    return;
  }

  content.innerHTML = `
    <div class="panel">
      <table class="data-table">
        <thead>
          <tr><th>ID</th><th>名称</th><th>状态</th><th>简介</th><th>操作</th></tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (f) => `
              <tr>
                <td class="mono">#${esc(f.plugin_id || f.id)}</td>
                <td><strong>${esc(f.name)}</strong></td>
                <td><span class="badge badge-neutral">${esc(f.listing_status || f.status || '—')}</span></td>
                <td style="max-width:360px;color:var(--ink-secondary);">${esc((f.summary || '').slice(0, 90))}</td>
                <td>
                  <button class="btn btn-outline btn-xs" data-use-myflow="${esc(f.plugin_id || f.id)}">用于创作</button>
                  <button class="btn btn-danger-soft btn-xs" data-rm-myflow="${esc(f.plugin_id || f.id)}">删除</button>
                </td>
              </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  content.querySelectorAll('[data-use-myflow]').forEach((btn) => {
    btn.onclick = () => {
      const f = rows.find((x) => String(x.plugin_id || x.id) === btn.dataset.useMyflow);
      if (f) {
        prefillStudioWithFlow(f);
        ctx.navigate('studio');
      }
    };
  });
  content.querySelectorAll('[data-rm-myflow]').forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.rmMyflow;
      const ok = await confirmAction({
        title: `永久删除工作流 #${id}`,
        message: '此操作将永久删除该工作流，无法恢复。',
        command: `hs flow rm ${id}`,
        confirmText: '确认删除',
        danger: true,
      });
      if (!ok) return;
      const dr = await api(`/api/flows/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (dr.ok) {
        toast('已删除工作流', 'success');
        renderMyFlows(container, ctx);
      } else {
        toast(dr.error?.message || '删除失败', 'error');
      }
    };
  });
}

function renderFlowDevTools(container, ctx) {
  const content = document.getElementById('flows-content');
  content.innerHTML = `
    <div class="grid-2">
      <div class="panel">
        <div class="panel-header"><h2 class="panel-title">初始化工作流项目 (hs flow init)</h2></div>
        <div class="panel-body" style="display:flex;flex-direction:column;gap:12px;">
          <div class="field">
            <label class="field-label">目标目录路径</label>
            <input class="input mono" id="fdev-init-dir" placeholder="./my-huasheng-flow" />
          </div>
          <div class="grid-2">
            <div class="field">
              <label class="field-label">包名 (--name)</label>
              <input class="input" id="fdev-init-name" placeholder="可选" />
            </div>
            <div class="field">
              <label class="field-label">模板 (--template)</label>
              <select class="select" id="fdev-init-tpl">
                <option value="default">default · 旁白视频入门模板</option>
                <option value="blank">blank · 空白极简骨架</option>
              </select>
            </div>
          </div>
          <button class="btn btn-primary" id="fdev-init-btn">执行 hs flow init</button>
          <div style="font-size:12px;color:var(--ink-muted);">注：本地运行 Runtime (init/dev/pack) 官方支持 macOS 13+ 与 Windows WSL 2；Linux 仅浏览与调用云端已发布工作流。</div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header"><h2 class="panel-title">打包校验 & SDK 检查 (pack / upgrade)</h2></div>
        <div class="panel-body" style="display:flex;flex-direction:column;gap:12px;">
          <div class="field">
            <label class="field-label">工作流源码目录 (--dir)</label>
            <input class="input mono" id="fdev-dir" placeholder="包含 huasheng-flow.json 的目录路径" />
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-secondary" id="fdev-pack-btn">校验并打包 (hs flow pack)</button>
            <button class="btn btn-outline" id="fdev-upcheck-btn">检查 SDK 更新 (--check)</button>
            <button class="btn btn-ghost" id="fdev-specs-btn">查看运行规格 (specs)</button>
            <button class="btn btn-ghost" id="fdev-fields-btn">查看展示字段 (fields)</button>
          </div>
          <pre class="console-output" id="fdev-output" style="min-height:140px;margin:0;">执行结果将显示在这里…</pre>
        </div>
      </div>
    </div>
  `;

  const out = document.getElementById('fdev-output');
  const showOut = (r) => {
    out.textContent = JSON.stringify(r.ok ? r.data : r.error, null, 2);
  };

  document.getElementById('fdev-init-btn').onclick = async () => {
    const dir = document.getElementById('fdev-init-dir').value.trim();
    if (!dir) return toast('请填写目标目录', 'warning');
    out.textContent = '正在执行 hs flow init…';
    const r = await api('/api/flows/init', {
      method: 'POST',
      body: {
        directory: dir,
        name: document.getElementById('fdev-init-name').value.trim(),
        template: document.getElementById('fdev-init-tpl').value,
      },
    });
    showOut(r);
  };

  document.getElementById('fdev-pack-btn').onclick = async () => {
    out.textContent = '正在执行 hs flow pack…';
    const r = await api('/api/flows/pack', {
      method: 'POST',
      body: { dir: document.getElementById('fdev-dir').value.trim() },
    });
    showOut(r);
  };

  document.getElementById('fdev-upcheck-btn').onclick = async () => {
    out.textContent = '正在检查 SDK 升级…';
    const r = await api('/api/flows/upgrade-check', {
      method: 'POST',
      body: { dir: document.getElementById('fdev-dir').value.trim() },
    });
    showOut(r);
  };

  document.getElementById('fdev-specs-btn').onclick = async () => {
    out.textContent = '正在查询 hs flow specs…';
    showOut(await api('/api/flows-meta/specs'));
  };

  document.getElementById('fdev-fields-btn').onclick = async () => {
    out.textContent = '正在查询 hs flow fields…';
    showOut(await api('/api/flows-meta/fields'));
  };
}
