import {
  api,
  esc,
  toast,
  confirmAction,
  fmtDuration,
  fmtBytes,
  uploadFile,
  openModal,
  closeModal,
} from './api.js';
import {
  DEMO_MATERIALS,
  DEMO_PREFS,
  DEMO_VOICES,
  DEMO_ACCOUNT,
  DEMO_BILL,
} from './demo-data.js';

let matFolder = '0';
let matTab = 'library'; // 'library' | 'uploads' | 'prefs'

// ══════════════════════════════════════════════════
// MATERIALS & STYLE PREFERENCES
// ══════════════════════════════════════════════════
export async function renderMaterialsView(container, ctx) {
  const demo = ctx.state.demoMode;
  const signedIn = ctx.state.auth?.signedIn;

  if (!demo && !signedIn) {
    container.innerHTML = `
      <div class="view-container">
        <div class="empty-state">
          <h3>登录后管理你的素材库与风格偏好</h3>
          <p>支持文件夹整理、上传本地视频/图片入库（入库前可先 <code>--estimate</code> 询价），以及保存可复用的风格偏好。</p>
          <div style="display:flex;gap:10px;justify-content:center;">
            <button class="btn btn-primary" id="mat-login">登录 B 站账号</button>
            <button class="btn btn-outline" id="mat-demo">开启示例预览</button>
          </div>
        </div>
      </div>`;
    document.getElementById('mat-login').onclick = () => ctx.openAuthModal();
    document.getElementById('mat-demo').onclick = () => ctx.setDemoMode(true);
    return;
  }

  container.innerHTML = `
    <div class="view-container">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:16px;">
        <div class="seg-tabs" id="mat-tabs">
          <button class="seg-tab ${matTab === 'library' ? 'active' : ''}" data-mtab="library">我的素材库 (material ls)</button>
          <button class="seg-tab ${matTab === 'uploads' ? 'active' : ''}" data-mtab="uploads">编辑临时上传 (--uploads)</button>
          <button class="seg-tab ${matTab === 'prefs' ? 'active' : ''}" data-mtab="prefs">风格偏好 (pref ls)</button>
        </div>
        <div style="display:flex;gap:8px;">
          ${
            matTab !== 'prefs'
              ? `<button class="btn btn-outline btn-sm" id="btn-mat-mkdir">+ 新建文件夹</button>
                 <button class="btn btn-primary btn-sm" id="btn-mat-add">+ 添加素材 (支持先询价)</button>`
              : `<button class="btn btn-primary btn-sm" id="btn-pref-add">+ 新建风格偏好</button>`
          }
        </div>
      </div>
      <div id="mat-content"><div class="empty-state"><span class="spinner"></span> 正在加载…</div></div>
    </div>
  `;

  container.querySelectorAll('#mat-tabs .seg-tab').forEach((btn) => {
    btn.onclick = () => {
      matTab = btn.dataset.mtab;
      renderMaterialsView(container, ctx);
    };
  });

  if (matTab === 'prefs') {
    await renderPrefsSection(document.getElementById('mat-content'), ctx);
    document.getElementById('btn-pref-add')?.addEventListener('click', () => openPrefModal(ctx, null, () => renderMaterialsView(container, ctx)));
    return;
  }

  document.getElementById('btn-mat-mkdir')?.addEventListener('click', () => {
    openModal(`
      <div class="modal-header"><h2>新建素材文件夹 (hs material mkdir)</h2><button class="icon-btn" id="m-x">✕</button></div>
      <div class="modal-body">
        <div class="field"><label class="field-label">文件夹名称</label><input class="input" id="mkdir-name" placeholder="例如 杭州实拍空镜" /></div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-outline" id="m-c">取消</button>
        <button class="btn btn-primary" id="m-ok">创建</button>
      </div>
    `);
    document.getElementById('m-x').onclick = closeModal;
    document.getElementById('m-c').onclick = closeModal;
    document.getElementById('m-ok').onclick = async () => {
      const name = document.getElementById('mkdir-name').value.trim();
      if (!name) return;
      if (demo) {
        closeModal();
        return toast(`示例模式：已创建文件夹「${name}」`, 'success');
      }
      const r = await api('/api/materials/folder', { method: 'POST', body: { action: 'mkdir', name } });
      closeModal();
      if (r.ok) {
        toast('文件夹已创建', 'success');
        renderMaterialsView(container, ctx);
      } else toast(r.error?.message || '创建失败', 'error');
    };
  });

  document.getElementById('btn-mat-add')?.addEventListener('click', () => {
    openAddMaterialModal(ctx, () => renderMaterialsView(container, ctx));
  });

  const content = document.getElementById('mat-content');
  let data = DEMO_MATERIALS;
  if (!demo) {
    const url = matTab === 'uploads' ? '/api/materials?uploads=1' : `/api/materials?folder=${encodeURIComponent(matFolder)}`;
    const r = await api(url);
    if (!r.ok) {
      content.innerHTML = `<div class="notice-bar notice-danger">${esc(r.error?.message || '读取素材库失败')}</div>`;
      return;
    }
    data = r.data || { folders: [], materials: [] };
  }

  const folders = data.folders || [];
  const materials = data.materials || [];

  content.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:14px;">
      ${
        matTab === 'library'
          ? `<div class="chip-list">
              <button class="filter-chip ${matFolder === '0' ? 'active' : ''}" data-folder="0">全部根目录</button>
              ${folders
                .map(
                  (f) =>
                    `<button class="filter-chip ${String(matFolder) === String(f.id) ? 'active' : ''}" data-folder="${esc(f.id)}">📁 ${esc(f.name)} (${f.file_count ?? 0})</button>`
                )
                .join('')}
            </div>`
          : ''
      }

      <div class="panel">
        <table class="data-table">
          <thead>
            <tr><th>ID</th><th>素材名称</th><th>类型</th><th>状态</th><th>时长 / 大小</th><th>分析花费</th><th>操作</th></tr>
          </thead>
          <tbody>
            ${
              materials.length === 0
                ? `<tr><td colspan="7" style="text-align:center;color:var(--ink-muted);padding:32px;">当前目录下暂无素材</td></tr>`
                : materials
                    .map(
                      (m) => `
                      <tr>
                        <td class="mono">${esc(m.id)}</td>
                        <td><strong>${esc(m.name)}</strong></td>
                        <td><span class="badge badge-neutral">${esc(m.kind || 'file')}</span></td>
                        <td><span class="badge ${m.status === 'ready' ? 'badge-success' : m.status === 'failed' ? 'badge-danger' : 'badge-warning'}">${esc(m.status_label || m.status)}</span></td>
                        <td class="mono">${m.duration_s ? fmtDuration(m.duration_s) + ' · ' : ''}${fmtBytes(m.bytes)}</td>
                        <td class="mono">${m.credits_spent ?? 0} 积分</td>
                        <td>
                          <button class="btn btn-danger-soft btn-xs mat-rm-btn" data-id="${esc(m.id)}" data-name="${esc(m.name)}">删除</button>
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

  content.querySelectorAll('[data-folder]').forEach((btn) => {
    btn.onclick = () => {
      matFolder = btn.dataset.folder;
      renderMaterialsView(container, ctx);
    };
  });

  content.querySelectorAll('.mat-rm-btn').forEach((btn) => {
    btn.onclick = async () => {
      if (demo) return toast('示例模式不执行真实删除', 'warning');
      const ok = await confirmAction({
        title: `永久删除素材 #${btn.dataset.id}`,
        message: `确认从素材库中永久删除「${btn.dataset.name}」吗？`,
        command: `hs material rm ${btn.dataset.id}`,
        confirmText: '确认删除',
        danger: true,
      });
      if (!ok) return;
      const r = await api('/api/materials', { method: 'DELETE', body: { id: btn.dataset.id } });
      if (r.ok) {
        toast('素材已删除', 'success');
        renderMaterialsView(container, ctx);
      } else toast(r.error?.message || '删除失败', 'error');
    };
  });
}

function openAddMaterialModal(ctx, onDone) {
  openModal(`
    <div class="modal-header"><h2>添加素材到库 (hs material add)</h2><button class="icon-btn" id="ma-x">✕</button></div>
    <div class="modal-body">
      <div class="field">
        <label class="field-label">本地文件上传 或 公开 URL</label>
        <div style="display:flex;gap:8px;">
          <input class="input mono" id="ma-ref" placeholder="https://example.com/clip.mp4 或上传本地文件" />
          <label class="btn btn-outline" style="cursor:pointer;">
            选择文件
            <input type="file" id="ma-file" accept="video/*,image/*" hidden />
          </label>
        </div>
        <span class="field-hint">视频按秒计费分析画面，图片免费入库。建议先点「查看预估费用」。</span>
      </div>
      <div class="field">
        <label class="field-label">素材显示名称 (--name，可选)</label>
        <input class="input" id="ma-name" placeholder="留空默认使用文件名" />
      </div>
      <div id="ma-quote" class="notice-bar notice-info hidden" style="margin:0;"></div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-outline" id="ma-est">先查报价 (--estimate)</button>
      <button class="btn btn-primary" id="ma-go">确认入库</button>
    </div>
  `);

  document.getElementById('ma-x').onclick = closeModal;
  document.getElementById('ma-file').onchange = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    toast(`正在上传 ${f.name}…`);
    const up = await uploadFile(f);
    if (up.ok) {
      document.getElementById('ma-ref').value = up.path;
      toast('文件已暂存，可先点击「先查报价」', 'success');
    }
  };

  const runAdd = async (estimate) => {
    const ref = document.getElementById('ma-ref').value.trim();
    if (!ref) return toast('请提供文件或 URL', 'warning');
    if (ctx.state.demoMode) {
      if (estimate) {
        const qb = document.getElementById('ma-quote');
        qb.classList.remove('hidden');
        qb.textContent = '示例预估：约 18 积分（图片免费，视频按秒计费）';
      } else {
        closeModal();
        toast('示例模式：素材已添加', 'success');
      }
      return;
    }
    const qb = document.getElementById('ma-quote');
    qb.classList.remove('hidden');
    qb.textContent = estimate ? '正在询价…' : '正在上传并入库…';
    const r = await api('/api/materials/add', {
      method: 'POST',
      body: {
        ref,
        name: document.getElementById('ma-name').value.trim() || undefined,
        folder: matFolder !== '0' ? matFolder : undefined,
        estimate,
      },
    });
    if (estimate) {
      qb.textContent = r.ok
        ? `预估总费用：${r.data?.estimated_credits_total ?? 0} 积分 ${r.data?.note || ''}`
        : `询价失败：${r.error?.message}`;
    } else {
      closeModal();
      if (r.ok) {
        toast('素材已提交入库！', 'success');
        onDone();
      } else toast(r.error?.message || '入库失败', 'error');
    }
  };

  document.getElementById('ma-est').onclick = () => runAdd(true);
  document.getElementById('ma-go').onclick = () => runAdd(false);
}

async function renderPrefsSection(el, ctx) {
  let prefs = DEMO_PREFS;
  if (!ctx.state.demoMode) {
    const r = await api('/api/prefs');
    if (!r.ok) {
      el.innerHTML = `<div class="notice-bar notice-danger">${esc(r.error?.message || '读取风格偏好失败')}</div>`;
      return;
    }
    prefs = r.data?.preferences || [];
  }

  if (prefs.length === 0) {
    el.innerHTML = `<div class="empty-state"><h3>还没有保存风格偏好</h3><p>点击右上角「新建风格偏好」，新建视频时即可一键复用。</p></div>`;
    return;
  }

  el.innerHTML = `
    <div class="grid-2">
      ${prefs
        .map(
          (p) => `
          <div class="panel">
            <div class="panel-header">
              <div>
                <h3 class="panel-title">${esc(p.name)}</h3>
                <span class="mono" style="font-size:11px;color:var(--ink-muted);">ID ${esc(p.id)}</span>
              </div>
              <div style="display:flex;gap:6px;">
                <button class="btn btn-outline btn-xs pref-edit-btn" data-id="${esc(p.id)}">编辑</button>
                <button class="btn btn-danger-soft btn-xs pref-rm-btn" data-id="${esc(p.id)}">删除</button>
              </div>
            </div>
            <div class="panel-body" style="color:var(--ink-secondary);font-size:13.5px;white-space:pre-wrap;">${esc(p.content)}</div>
          </div>`
        )
        .join('')}
    </div>
  `;

  el.querySelectorAll('.pref-edit-btn').forEach((btn) => {
    btn.onclick = () => {
      const p = prefs.find((x) => String(x.id) === btn.dataset.id);
      openPrefModal(ctx, p, () => renderPrefsSection(el, ctx));
    };
  });

  el.querySelectorAll('.pref-rm-btn').forEach((btn) => {
    btn.onclick = async () => {
      if (ctx.state.demoMode) return toast('示例模式不执行删除', 'warning');
      const ok = await confirmAction({
        title: `删除风格偏好 #${btn.dataset.id}`,
        message: '确认永久删除这条风格偏好吗？',
        command: `hs pref rm ${btn.dataset.id}`,
        confirmText: '确认删除',
        danger: true,
      });
      if (!ok) return;
      const r = await api('/api/prefs', { method: 'POST', body: { action: 'rm', id: btn.dataset.id } });
      if (r.ok) {
        toast('已删除偏好', 'success');
        renderPrefsSection(el, ctx);
      } else toast(r.error?.message || '删除失败', 'error');
    };
  });
}

function openPrefModal(ctx, existing, onDone) {
  openModal(`
    <div class="modal-header"><h2>${existing ? '编辑风格偏好' : '新建风格偏好'}</h2><button class="icon-btn" id="px">✕</button></div>
    <div class="modal-body">
      <div class="field"><label class="field-label">名称 (最多 64 字)</label><input class="input" id="p-name" value="${esc(existing?.name || '')}" /></div>
      <div class="field"><label class="field-label">偏好内容 (最多 4096 字)</label><textarea class="textarea" id="p-content" rows="4">${esc(existing?.content || '')}</textarea></div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-outline" id="pc">取消</button>
      <button class="btn btn-primary" id="ps">保存</button>
    </div>
  `);
  document.getElementById('px').onclick = closeModal;
  document.getElementById('pc').onclick = closeModal;
  document.getElementById('ps').onclick = async () => {
    const name = document.getElementById('p-name').value.trim();
    const content = document.getElementById('p-content').value.trim();
    if (!name || !content) return toast('名称与内容不能为空', 'warning');
    if (ctx.state.demoMode) {
      closeModal();
      return toast('示例模式：已保存风格偏好', 'success');
    }
    const r = await api('/api/prefs', {
      method: 'POST',
      body: existing
        ? { action: 'edit', id: existing.id, name, content }
        : { action: 'add', name, content },
    });
    closeModal();
    if (r.ok) {
      toast('风格偏好已保存', 'success');
      onDone();
    } else toast(r.error?.message || '保存失败', 'error');
  };
}

// ══════════════════════════════════════════════════
// VOICES GALLERY & PICKER MODAL (hs voice ls)
// ══════════════════════════════════════════════════
let voicesCache = null;

function extractQuoteCredits(data) {
  if (!data || typeof data !== 'object') return null;
  const candidates = [
    data.estimated_credits,
    data.estimate,
    data.point,
    data.points,
    data.cost?.estimate,
    data.cost?.point,
    data.cost,
    data.credits,
    data.price,
  ];
  for (const val of candidates) {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim() !== '' && !Number.isNaN(Number(val))) return Number(val);
  }
  return null;
}

function getVoicePriceInfo(v, quoteMap = null, hasPid = false) {
  const q = quoteMap?.get(String(v.id));
  if (q) {
    if (q.credits === 0) {
      return {
        rank: 0,
        isFree: true,
        sortPrice: 0,
        badgeHtml: `<span class="badge badge-success">免费 · 0 积分</span>`,
      };
    }
    if (typeof q.credits === 'number') {
      return {
        rank: 2,
        isFree: false,
        sortPrice: q.credits,
        badgeHtml: `<span class="badge badge-warning">重录 ${q.credits} 积分</span>`,
      };
    }
  }

  // Check if hs voice ls JSON directly includes explicit price/free fields
  const rawPriceFields = [v.point, v.points, v.price, v.cost, v.credits, v.unit_price, v.fee];
  const explicitPrice = rawPriceFields.find((x) => typeof x === 'number' && Number.isFinite(x));
  const explicitFree = v.is_free === true || v.free === true || Boolean(v.free_reason) || explicitPrice === 0;

  if (explicitFree) {
    return {
      rank: 0,
      isFree: true,
      sortPrice: 0,
      badgeHtml: `<span class="badge badge-success">免费 · 0 积分${v.free_reason ? ` (${esc(v.free_reason)})` : ''}</span>`,
    };
  }

  if (typeof explicitPrice === 'number' && explicitPrice > 0) {
    return {
      rank: 2,
      isFree: false,
      sortPrice: explicitPrice,
      badgeHtml: `<span class="badge badge-warning">${explicitPrice} 积分${v.unit_price ? '/次' : ''}</span>`,
    };
  }

  if (v.vip_only || v.is_vip) {
    return {
      rank: 2.5,
      isFree: false,
      sortPrice: 999,
      badgeHtml: `<span class="badge badge-warning">会员 / 收费音色</span>`,
    };
  }

  // Standard hs voice ls schema: stock voices (type 0) vs cloned (type 2)
  if (v.type === 2) {
    return {
      rank: 1.8,
      isFree: false,
      sortPrice: 500,
      badgeHtml: `<span class="badge badge-accent">克隆音色 · 按字数计费</span>`,
    };
  }

  if (hasPid) {
    return {
      rank: v.is_default ? 0.5 : 1,
      isFree: true,
      sortPrice: 1,
      badgeHtml: `<span class="badge badge-success">${v.is_default ? '默认 · 选配免费' : '官方基础 · 点查价'}</span>`,
    };
  }

  return {
    rank: v.is_default ? 0.5 : 1,
    isFree: true,
    sortPrice: 0,
    badgeHtml: `<span class="badge badge-success">${v.is_default ? '免费选配 · 默认音色' : '免费选配 · 计入总报价'}</span>`,
  };
}

function sortVoicesFreeFirst(voices, quoteMap = null, hasPid = false) {
  return [...voices].sort((a, b) => {
    const pa = getVoicePriceInfo(a, quoteMap, hasPid);
    const pb = getVoicePriceInfo(b, quoteMap, hasPid);
    if (pa.rank !== pb.rank) return pa.rank - pb.rank;
    if (pa.sortPrice !== pb.sortPrice) return pa.sortPrice - pb.sortPrice;
    if (Boolean(b.is_default) !== Boolean(a.is_default)) return b.is_default ? 1 : -1;
    return 0;
  });
}

async function getVoicesList(demo) {
  if (demo) return { ok: true, voices: DEMO_VOICES };
  if (voicesCache) return { ok: true, voices: voicesCache };
  const r = await api('/api/voices');
  if (!r.ok) return { ok: false, error: r.error?.message || '获取音色失败' };
  voicesCache = (r.data?.voices || []).filter((v) => !v.offline);
  return { ok: true, voices: voicesCache };
}

export async function openVoicePickerModal({
  currentVoice = '',
  pid = null,
  demoMode = false,
  signedIn = false,
  onPick,
}) {
  if (!demoMode && !signedIn) {
    toast('请先登录 B 站账号后再读取音色列表', 'warning');
    return;
  }

  const hasPid = Boolean(pid);
  const quoteMap = new Map();

  openModal(`
    <div class="modal-header">
      <h2>选择配音音色（免费优先 · 支持试听）</h2>
      <button class="icon-btn" id="vp-close">✕</button>
    </div>
    <div class="modal-body" style="gap:12px;">
      <div class="notice-bar notice-info" style="margin:0;font-size:12px;">
        <span>${
          hasPid
            ? '<strong>计费说明：</strong>未开始生产前换音色<strong>免费（0 积分）</strong>；已生成分镜后换音色会重录全片并按字数计费。点每个音色的「查价」可实时查看精确积分（免费/低价已置顶）。'
            : '<strong>计费说明：</strong>新建视频选官方音色<strong>不收额外选音色费</strong>（配音统一计入分镜总报价，支持先看 <code>--estimate</code> 报价再决定）。已优先将免费/官方默认音色排在最前。'
        }</span>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <input class="input" id="vp-search" placeholder="搜索音色名称、风格（如 磁性 / 女声 / 科普 / 克隆）…" />
        <button class="btn btn-outline btn-sm" id="vp-reset">恢复默认</button>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <div class="chip-list" id="vp-filter-chips">
          <button class="filter-chip active" data-vtype="free_first">免费优先（全部）</button>
          <button class="filter-chip" data-vtype="free_only">仅看免费 / 官方基础</button>
          <button class="filter-chip" data-vtype="stock">官方音色</button>
          <button class="filter-chip" data-vtype="clone">我的克隆音色</button>
        </div>
        ${
          hasPid
            ? `<button class="btn btn-secondary btn-xs" id="vp-batch-quote">查前 5 个精确积分</button>`
            : ''
        }
      </div>
      <div id="vp-list" style="display:flex;flex-direction:column;gap:8px;max-height:48vh;overflow-y:auto;padding-right:4px;">
        <div class="empty-state" style="padding:24px;"><span class="spinner"></span> 正在通过 <code>hs voice ls</code> 加载音色列表…</div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-outline" id="vp-cancel">取消</button>
    </div>
  `);

  document.getElementById('vp-close').onclick = closeModal;
  document.getElementById('vp-cancel').onclick = closeModal;
  document.getElementById('vp-reset').onclick = () => {
    closeModal();
    onPick?.({ id: '', label: '' });
  };

  const res = await getVoicesList(demoMode);
  const listEl = document.getElementById('vp-list');
  if (!listEl) return;
  if (!res.ok) {
    listEl.innerHTML = `<div class="notice-bar notice-danger" style="margin:0;">${esc(res.error)}</div>`;
    return;
  }

  const allVoices = res.voices;
  let typeFilter = 'free_first';

  const quoteOneVoice = async (vid) => {
    if (demoMode) {
      const target = allVoices.find((x) => String(x.id) === String(vid));
      const pts = target?.point ?? (target?.type === 2 ? 60 : 0);
      quoteMap.set(String(vid), { credits: pts });
      return pts;
    }
    const r = await api(`/api/projects/${encodeURIComponent(pid)}/style`, {
      method: 'POST',
      body: { item: 'voice', value: String(vid), estimate: true },
    });
    if (r.ok) {
      const pts = extractQuoteCredits(r.data);
      quoteMap.set(String(vid), { credits: pts ?? 0, raw: r.data });
      return pts ?? 0;
    }
    toast(r.error?.message || '查价失败', 'error');
    return null;
  };

  const drawList = () => {
    const kw = (document.getElementById('vp-search')?.value || '').trim().toLowerCase();
    const sorted = sortVoicesFreeFirst(allVoices, quoteMap, hasPid);
    const filtered = sorted.filter((v) => {
      const pi = getVoicePriceInfo(v, quoteMap, hasPid);
      if (typeFilter === 'free_only' && !pi.isFree) return false;
      if (typeFilter === 'clone' && v.type !== 2) return false;
      if (typeFilter === 'stock' && v.type === 2) return false;
      if (!kw) return true;
      return `${v.id} ${v.desc} ${v.name} ${v.style}`.toLowerCase().includes(kw);
    });

    if (filtered.length === 0) {
      listEl.innerHTML = `<div style="text-align:center;color:var(--ink-muted);padding:24px;">没有匹配的音色</div>`;
      return;
    }

    listEl.innerHTML = filtered
      .slice(0, 80)
      .map((v) => {
        const display = v.desc || v.name || String(v.id);
        const selected = String(currentVoice) === String(v.id) || String(currentVoice) === display;
        const pi = getVoicePriceInfo(v, quoteMap, hasPid);
        return `
          <div style="border:1px solid ${selected ? 'var(--accent)' : 'var(--border)'};background:${selected ? 'var(--accent-soft)' : 'var(--bg-surface)'};border-radius:var(--radius-sm);padding:10px 12px;display:flex;flex-direction:column;gap:6px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <div style="min-width:0;">
                <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                  <strong style="font-size:13.5px;">${esc(display)}</strong>
                  <span class="mono" style="font-size:11px;color:var(--ink-muted);">#${esc(v.id)}</span>
                  ${pi.badgeHtml}
                </div>
                <div style="font-size:12px;color:var(--ink-secondary);margin-top:2px;">${esc(v.style || '通用旁白风格')}</div>
              </div>
              <div style="display:flex;gap:5px;flex-shrink:0;">
                ${
                  hasPid
                    ? `<button class="btn btn-outline btn-xs vp-quote-btn" data-vid="${esc(v.id)}">查价</button>`
                    : ''
                }
                <button class="btn ${selected ? 'btn-secondary' : 'btn-primary'} btn-xs vp-pick-btn" data-vid="${esc(v.id)}" data-vlabel="${esc(display)}">${selected ? '已选用' : '选用'}</button>
              </div>
            </div>
            ${v.preview_url ? `<audio controls preload="none" src="${esc(v.preview_url)}" style="width:100%;height:30px;"></audio>` : ''}
          </div>`;
      })
      .join('');

    listEl.querySelectorAll('.vp-pick-btn').forEach((btn) => {
      btn.onclick = () => {
        closeModal();
        onPick?.({ id: btn.dataset.vid, label: btn.dataset.vlabel });
      };
    });

    listEl.querySelectorAll('.vp-quote-btn').forEach((btn) => {
      btn.onclick = async () => {
        btn.disabled = true;
        btn.textContent = '查价中…';
        await quoteOneVoice(btn.dataset.vid);
        drawList();
      };
    });
  };

  document.getElementById('vp-batch-quote')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '正在询价…';
    const top5 = sortVoicesFreeFirst(allVoices, quoteMap, hasPid).slice(0, 5);
    for (const v of top5) {
      if (!quoteMap.has(String(v.id))) {
        await quoteOneVoice(v.id);
      }
    }
    btn.disabled = false;
    btn.textContent = '查前 5 个精确积分';
    drawList();
    toast('已完成前 5 个音色的实时积分查询（免费已置顶）', 'success');
  });

  document.getElementById('vp-search').oninput = drawList;
  document.querySelectorAll('#vp-filter-chips .filter-chip').forEach((chip) => {
    chip.onclick = () => {
      typeFilter = chip.dataset.vtype;
      document.querySelectorAll('#vp-filter-chips .filter-chip').forEach((c) => c.classList.toggle('active', c === chip));
      drawList();
    };
  });
  drawList();
}

export async function renderVoicesView(container, ctx) {
  const demo = ctx.state.demoMode;
  const signedIn = ctx.state.auth?.signedIn;

  if (!demo && !signedIn) {
    container.innerHTML = `
      <div class="view-container">
        <div class="empty-state">
          <h3>登录后试听并检索配音音色库</h3>
          <p><code>hs voice ls</code> 提供约 150 种花生官方音色以及你克隆的专属音色，支持关键词筛选、价格标注与音频试听。</p>
          <div style="display:flex;gap:10px;justify-content:center;">
            <button class="btn btn-primary" id="v-login">登录 B 站账号</button>
            <button class="btn btn-outline" id="v-demo">开启示例预览</button>
          </div>
        </div>
      </div>`;
    document.getElementById('v-login').onclick = () => ctx.openAuthModal();
    document.getElementById('v-demo').onclick = () => ctx.setDemoMode(true);
    return;
  }

  container.innerHTML = `<div class="view-container"><div class="empty-state"><span class="spinner"></span> 正在加载配音音色列表…</div></div>`;

  const res = await getVoicesList(demo);
  if (!res.ok) {
    container.innerHTML = `<div class="view-container"><div class="notice-bar notice-danger">${esc(res.error)}</div></div>`;
    return;
  }
  const voices = sortVoicesFreeFirst(res.voices, null, false);
  let voiceFilter = 'free_first';

  const draw = () => {
    const q = (document.getElementById('voice-search')?.value || '').trim().toLowerCase();
    const list = voices.filter((v) => {
      const pi = getVoicePriceInfo(v, null, false);
      if (voiceFilter === 'free_only' && !pi.isFree) return false;
      if (voiceFilter === 'clone' && v.type !== 2) return false;
      if (voiceFilter === 'stock' && v.type === 2) return false;
      return !q || `${v.id} ${v.desc} ${v.name} ${v.style}`.toLowerCase().includes(q);
    });
    const listEl = document.getElementById('voices-grid');
    if (!listEl) return;
    listEl.innerHTML = list
      .map((v) => {
        const pi = getVoicePriceInfo(v, null, false);
        return `
          <div class="panel" style="padding:14px 16px;display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
              <div>
                <strong style="font-size:15px;">${esc(v.desc || v.name)}</strong>
                <div class="mono" style="font-size:11.5px;color:var(--ink-muted);">ID ${esc(v.id)} · ${esc(v.name || '')}</div>
              </div>
              <div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;">
                ${pi.badgeHtml}
              </div>
            </div>
            <div style="font-size:12.5px;color:var(--ink-secondary);">${esc(v.style || '通用旁白风格')}</div>
            ${v.preview_url ? `<audio controls preload="none" src="${esc(v.preview_url)}" style="width:100%;height:34px;"></audio>` : ''}
            <div style="display:flex;justify-content:flex-end;padding-top:4px;border-top:1px solid var(--border);">
              <button class="btn btn-outline btn-xs voice-use-btn" data-vid="${esc(v.id)}" data-vlabel="${esc(v.desc || v.name)}">用此音色创作 →</button>
            </div>
          </div>`;
      })
      .join('');

    listEl.querySelectorAll('.voice-use-btn').forEach((btn) => {
      btn.onclick = () => {
        ctx.prefillVoice?.({ id: btn.dataset.vid, label: btn.dataset.vlabel });
        ctx.navigate('studio');
        toast(`已选中音色「${btn.dataset.vlabel}」`, 'success');
      };
    });
  };

  container.innerHTML = `
    <div class="view-container">
      <div class="notice-bar notice-info" style="font-size:12.5px;">
        <span><strong>音色积分规则：</strong>已按<strong>免费 / 官方默认优先</strong>排序。新建视频选官方基础音色免费（配音按字数计入分镜总报价，制作前可在报价单查看）；成片后再换全片音色需按字数重录，可在「项目编辑 → 外观与声音」里先点「查价」确认积分。</span>
      </div>
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;">
        <div class="chip-list" id="voices-page-chips">
          <button class="filter-chip active" data-vf="free_first">免费优先（全部 ${voices.length}）</button>
          <button class="filter-chip" data-vf="free_only">仅看免费 / 官方基础</button>
          <button class="filter-chip" data-vf="stock">官方音色</button>
          <button class="filter-chip" data-vf="clone">克隆音色</button>
        </div>
        <input class="input" id="voice-search" style="max-width:280px;" placeholder="搜索音色名称、风格或 ID…" />
      </div>
      <div class="grid-3" id="voices-grid"></div>
    </div>
  `;

  draw();
  document.getElementById('voice-search').oninput = draw;
  container.querySelectorAll('#voices-page-chips .filter-chip').forEach((chip) => {
    chip.onclick = () => {
      voiceFilter = chip.dataset.vf;
      container.querySelectorAll('#voices-page-chips .filter-chip').forEach((c) => c.classList.toggle('active', c === chip));
      draw();
    };
  });
}

// ══════════════════════════════════════════════════
// ACCOUNT & BILLING (hs account / hs account bill)
// ══════════════════════════════════════════════════
export async function renderAccountView(container, ctx) {
  const demo = ctx.state.demoMode;
  const signedIn = ctx.state.auth?.signedIn;

  if (!demo && !signedIn) {
    container.innerHTML = `
      <div class="view-container">
        <div class="empty-state">
          <h3>尚未登录 B 站花生账号</h3>
          <p>登录采用 Bilibili 官方授权页（<code>hs auth login --no-browser</code>），本工具与 hs CLI 永不接触你的 B 站密码。</p>
          <div style="display:flex;gap:10px;justify-content:center;">
            <button class="btn btn-primary" id="acc-login-btn">立即登录 B 站</button>
            <button class="btn btn-outline" id="acc-demo-btn">开启示例预览</button>
          </div>
        </div>
      </div>`;
    document.getElementById('acc-login-btn').onclick = () => ctx.openAuthModal();
    document.getElementById('acc-demo-btn').onclick = () => ctx.setDemoMode(true);
    return;
  }

  container.innerHTML = `<div class="view-container"><div class="empty-state"><span class="spinner"></span> 正在查询账户积分与账单…</div></div>`;

  let acc = DEMO_ACCOUNT;
  let bill = DEMO_BILL;

  if (!demo) {
    const [ar, br] = await Promise.all([api('/api/account'), api('/api/account/bill?limit=40&type=all')]);
    if (!ar.ok) {
      container.innerHTML = `<div class="view-container"><div class="notice-bar notice-danger">${esc(ar.error?.message || '查询账户失败')}</div></div>`;
      return;
    }
    acc = ar.data || {};
    bill = br.ok ? br.data || { records: [] } : { records: [] };
  }

  const batches = acc.batches || [];
  const records = bill.records || [];

  container.innerHTML = `
    <div class="view-container" style="display:flex;flex-direction:column;gap:18px;">
      <div class="grid-4">
        <div class="stat-card">
          <div class="stat-label">当前积分余额</div>
          <div class="stat-value" style="color:var(--accent);">${esc(acc.balance ?? '--')}</div>
          <div class="stat-sub">B 站 MID: <span class="mono">${esc(acc.mid ?? '--')}</span></div>
        </div>
        <div class="stat-card">
          <div class="stat-label">会员状态</div>
          <div class="stat-value" style="font-size:20px;">${acc.membership?.is_vip ? '花生 VIP' : '普通用户'}</div>
          <div class="stat-sub">${acc.membership?.expire_days ? `剩余 ${acc.membership.expire_days} 天` : '无有效订阅'}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">最近积分过期</div>
          <div class="stat-value" style="font-size:20px;">${acc.next_expire_days !== undefined && acc.next_expire_days !== null ? `${acc.next_expire_days} 天后` : '—'}</div>
          <div class="stat-sub">有效批次 ${batches.filter((b) => !b.expired).length} 个</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">本地会话操作</div>
          <div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap;">
            <button class="btn btn-outline btn-xs" id="acc-refresh-btn">续期会话 (refresh)</button>
            <button class="btn btn-danger-soft btn-xs" id="acc-logout-btn">退出登录</button>
          </div>
          <div class="stat-sub">凭据保存在 ~/.hs/credentials.json</div>
        </div>
      </div>

      ${
        batches.length > 0
          ? `<div class="panel">
              <div class="panel-header"><h3 class="panel-title">积分批次明细</h3></div>
              <table class="data-table">
                <thead><tr><th>批次名称</th><th>初始额度</th><th>剩余可用</th><th>有效期至</th><th>状态</th></tr></thead>
                <tbody>
                  ${batches
                    .map(
                      (b) => `
                      <tr>
                        <td><strong>${esc(b.title || b.id)}</strong></td>
                        <td class="mono">${esc(b.amount)}</td>
                        <td class="mono"><strong>${esc(b.remain)}</strong></td>
                        <td class="mono">${esc(b.expire_at || '—')}</td>
                        <td><span class="badge ${b.expired ? 'badge-neutral' : 'badge-success'}">${b.expired ? '已过期' : '有效'}</span></td>
                      </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
          : ''
      }

      <div class="panel">
        <div class="panel-header"><h3 class="panel-title">最近积分收支账单 (hs account bill)</h3></div>
        <table class="data-table">
          <thead><tr><th>时间</th><th>场景</th><th>说明 / 关联项目</th><th>明细</th><th style="text-align:right;">积分变动</th></tr></thead>
          <tbody>
            ${
              records.length === 0
                ? `<tr><td colspan="5" style="text-align:center;color:var(--ink-muted);padding:24px;">暂无账单记录</td></tr>`
                : records
                    .map(
                      (rec) => `
                      <tr>
                        <td class="mono" style="white-space:nowrap;">${esc(rec.at || '—')}</td>
                        <td>${esc(rec.scene || rec.kind || '')}</td>
                        <td>
                          <strong>${esc(rec.title || '—')}</strong>
                          ${rec.pid ? `<div class="mono" style="font-size:11px;color:var(--ink-muted);">PID ${esc(rec.pid)}</div>` : ''}
                        </td>
                        <td style="font-size:12px;color:var(--ink-secondary);">
                          ${(rec.details || []).map((d) => `${esc(d.name)} ×${d.count} (${d.amount})`).join(' · ') || '—'}
                        </td>
                        <td class="mono" style="text-align:right;font-weight:700;color:${Number(rec.amount) < 0 ? 'var(--accent)' : 'var(--success)'};">
                          ${Number(rec.amount) > 0 ? '+' : ''}${esc(rec.amount)}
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

  document.getElementById('acc-refresh-btn')?.addEventListener('click', async () => {
    if (demo) return toast('示例模式：会话已续期', 'success');
    const r = await api('/api/auth/refresh', { method: 'POST' });
    if (r.ok) {
      toast(`会话续期成功，剩余 ${r.data?.expires_in_days} 天`, 'success');
      ctx.refreshSystemStatus();
    } else toast(r.error?.message || '续期失败', 'error');
  });

  document.getElementById('acc-logout-btn')?.addEventListener('click', async () => {
    if (demo) return ctx.setDemoMode(false);
    const ok = await confirmAction({
      title: '退出登录',
      message: '将删除本机 ~/.hs/credentials.json 中的登录凭据。是否确认？',
      command: 'hs auth logout',
      confirmText: '确认退出',
      danger: true,
    });
    if (!ok) return;
    await api('/api/auth/logout', { method: 'POST' });
    toast('已清除本地凭据', 'success');
    await ctx.refreshSystemStatus();
    renderAccountView(container, ctx);
  });
}
