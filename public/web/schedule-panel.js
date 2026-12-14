/* ═══════════════════════════════════════════════════════════════
   schedule-panel.js · 桌面工作台像素日程表面板
   依赖：FP_API（桌面 API）、SCH_ENGINE / SCH_TIMELINE（共享引擎）。
   红线：时间块只改排程/完成态；日常打卡走 goals 既有链路。
   暴露：window.FP_SCH_PANEL.refresh(date?)
   ═══════════════════════════════════════════════════════════════ */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDateShort = (s) => { if (!s) return ''; const [, m, d] = s.split('-'); return `${Number(m)}/${Number(d)}`; };

  const state = { date: null, blocks: [], pool: [] };
  let timeline = null;      // 时间轴实例（Dwell-Zoom + 边缘跟滚都在里面）
  let handDrag = null;      // 手牌 → 时间轴拖拽
  let loadVersion = 0;
  let sessionReady = false;
  const signedIn = () => sessionReady && document.body.classList.contains('is-logged-in');

  async function load() {
    const api = window.FP_API; const E = window.SCH_ENGINE;
    if (!api || !E || !signedIn()) return false;
    state.date = state.date || E.todayStr();
    const version = ++loadVersion;
    const generation = api.generation;
    const range = await api.scheduleGetRange(state.date, state.date);
    if (version !== loadVersion || generation !== api.generation || !signedIn()) return false;
    state.blocks = (range.blocks || []).map((b) => ({
      id: b.id, sourceType: b.sourceType, sourceId: b.sourceId,
      title: b.title, note: b.note, startMin: b.startMin, durationMin: b.durationMin,
      done: !!b.done, remind: !!b.remind, revision: b.revision,
    }));
    state.pool = range.pool || [];
    return true;
  }

  function render() {
    const E = window.SCH_ENGINE; if (!E) return;
    const label = $('#schDateLabel');
    if (label) label.textContent = `${E.fmtDateCN(state.date)} 周${E.wdayCN(state.date)}`;
    const grid = $('#schGrid'); const wrap = $('#schScrollWrap');
    const keepZoom = !!(timeline && timeline.segstate && timeline.segstate.zoomed);
    const zoomCenter = keepZoom ? timeline.segstate.zoomCenter : null;
    handDrag?.destroy();
    timeline?.destroy();
    handDrag = null;
    timeline = null;
    // 桌面工作台：默认窗口 07:00–24:00（17h），按 1280×900 首屏余量自适应 30–34px/h 一整块完整可见
    const pxH = fitPxPerHour(wrap);
    if (grid && window.SCH_TIMELINE) {
      timeline = SCH_TIMELINE.mount(grid, {
        date: state.date, blocks: state.blocks, api: makeApi(),
        scrollParent: wrap, pxPerHour: pxH, onChange: scheduleFeedback,
        onTap: (b) => openDetail(b),
        onDrop: (todoId, start, dur) => placeAt(todoId, start, dur),
      });
      lockHeight(wrap, timeline, pxH);
      // 松手放置后保持放大（老板规则 3），重绘后还原放大视野
      if (keepZoom && zoomCenter != null) timeline.zoomAt(zoomCenter);
    }
    centerBoard(wrap);
    renderPool();
    bindButtons();
  }

  /* 桌面端每小时像素：按「视口 - 面板顶端 - 面板头 - 底部留白」的余高平分 17 小时，夹在 30–34。 */
  function fitPxPerHour(wrap) {
    const E = window.SCH_ENGINE;
    const board = wrap && (wrap.closest('.board') || wrap.parentElement);
    if (!board) return E.timelinePxPerHourFor();
    const vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight || 900;
    // 面板头（约 44px）+ 容器边框 / 标题行：先从余高里扣掉，再按 17h 分
    const chrome = Math.max(0, wrap.getBoundingClientRect().height - (parseFloat(wrap.style.maxHeight) || 0));
    return E.compactPxPerHour(vh - board.getBoundingClientRect().top - chrome - 16);
  }

  /* 桌面站是「今日待办 + 日程表」的顺序长页：若日程表落在首屏之外，把页面滚到刚好显示整块
     07:00–24:00（不动用户已手动滚动的位置）。 */
  function centerBoard(wrap) {
    const board = wrap && (wrap.closest('.board') || wrap.parentElement);
    if (!board) return;
    const vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight || 900;
    const r = board.getBoundingClientRect();
    if (!r.width || !r.height) return;
    if (r.top >= 0 && r.bottom <= vh - 8) return;              // 已经整块可见
    const target = Math.max(0, window.scrollY + r.top - 16);
    window.scrollTo(0, Math.round(target));
  }

  /* 让「07:00–24:00 一整块」严格落在一屏内：只有块越到 07:00 之前扩窗时才允许滚动 */
  function lockHeight(wrap, tl, pxH) {
    if (!wrap || !tl || !tl.segstate) return;
    const win = tl.segstate.win || window.SCH_ENGINE.windowFor(state.blocks);
    const need = ((win.to - win.from) / 60) * pxH + 24;
    wrap.style.maxHeight = Math.round(need) + 'px';
    wrap.dataset.pxHour = String(pxH);
  }

  /* 点击日程面板空白处 → 平滑回缩到紧凑总览（老板规则 3） */
  function bindBlankClick() {
    const board = $('#schBoard');
    if (!board || board.dataset.blankBound) return;
    board.dataset.blankBound = '1';
    board.addEventListener('pointerdown', (ev) => {
      if (!timeline || !timeline.segstate || !timeline.segstate.zoomed) return;
      if (ev.target.closest('#schGrid') || ev.target.closest('.sch-pool-card')) return;
      timeline.clearZoom(true);
    });
  }

  function makeApi() {
    const A = window.FP_API;
    return {
      updateBlock: (id, patch) => A.updateBlock(id, patch),
      createBlock: (payload) => A.createBlock(payload),
      deleteBlock: (id) => A.deleteBlock(id),
    };
  }

  function renderPool() {
    const list = $('#schPoolList'); const cnt = $('#schPoolCount');
    if (cnt) cnt.textContent = `${state.pool.length} 项`;
    if (!list) return;
    if (!state.pool.length) { list.innerHTML = '<div class="sch-pool-empty">手牌都打出去了</div>'; if (handDrag) { handDrag.destroy(); handDrag = null; } return; }
    list.innerHTML = state.pool.map((t) => `
      <div class="sch-pool-card" data-id="${t.id}" role="button" tabindex="0"
           aria-label="待办 ${esc(t.title)}，点击排入日程，或拖到时间轴落位">
        <div class="pc-title">${esc(t.title)}</div>
        <div class="pc-meta">${t.estimatedMinutes ? t.estimatedMinutes + '′' : '待办'}${t.dueDate ? ' · 截 ' + fmtDateShort(t.dueDate) : ''}</div>
      </div>`).join('');
    list.querySelectorAll('.sch-pool-card').forEach((card) => {
      card.addEventListener('click', () => quickPlace(Number(card.dataset.id)));
      card.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); quickPlace(Number(card.dataset.id)); }
      });
    });
    // 手牌 → 时间轴真跨区拖拽（桌面右侧手牌栏）
    if (handDrag) { handDrag.destroy(); handDrag = null; }
    if (timeline && window.SCH_TIMELINE.makeHandDrag) {
      handDrag = window.SCH_TIMELINE.makeHandDrag({
        handRoot: list,
        timeline,
        durationOf: (id) => { const t = state.pool.find((x) => x.id === id); return Math.max(15, (t && t.estimatedMinutes) || 30); },
        onDrop: (todoId, start, dur) => placeAt(todoId, start, dur),
      });
    }
  }

  /* 拖拽落位：按指针分钟创建时间块 */
  async function placeAt(todoId, startMin, durMin) {
    const E = window.SCH_ENGINE; const A = window.FP_API;
    const t = state.pool.find((x) => x.id === todoId);
    const dur = Math.max(15, durMin || 30);
    const start = Math.max(0, Math.min(1440 - dur, startMin));
    try {
      await A.createBlock({ block_date: state.date, start_min: start, duration_min: dur, source_type: 'todo', source_id: todoId, title: (t && t.title) || '待办' });
      E.dust(window.innerWidth / 2, window.innerHeight / 2, { count: 8 });
      await scheduleFeedback('success', `已放 ${E.minToHHMM(start)}–${E.minToHHMM(start + dur)}`);
    } catch (e) {
      if (e.payload?.code !== 'session_changed') await scheduleFeedback('conflict', e.message || '落位失败');
    }
  }

  async function scheduleFeedback(kind, message) {
    if (!signedIn()) return;
    toast(message, kind !== 'success');
    if (await refresh()) timeline?.signal(kind, kind === 'success' ? '放好啦' : '没放成');
  }

  async function quickPlace(todoId) {
    const E = window.SCH_ENGINE; const A = window.FP_API;
    const t = state.pool.find((x) => x.id === todoId); if (!t) return;
    const dur = Math.max(15, t.estimatedMinutes || 30);
    const start = E.firstQuickSlot(state.date, dur, state.blocks);
    if (start == null) return toast('当天没有足够空档，请换一天', true);
    try {
      await A.createBlock({ block_date: state.date, start_min: start, duration_min: dur, source_type: 'todo', source_id: todoId, title: t.title });
      E.dust(window.innerWidth / 2, window.innerHeight / 2, { count: 8 });
      toast(`已排入 ${E.minToHHMM(start)}`);
      await refresh();
    } catch (e) { toast(e.message || '排入失败', true); }
  }

  let bound = false;
  function bindButtons() {
    bindBlankClick();
    if (bound) return; bound = true;
    const E = window.SCH_ENGINE;
    $('#schPrev')?.addEventListener('click', () => { state.date = E.addDaysStr(state.date, -1); refresh(); });
    $('#schNext')?.addEventListener('click', () => { state.date = E.addDaysStr(state.date, 1); refresh(); });
    $('#schImport')?.addEventListener('click', () => importDaily());
    $('#schAdd')?.addEventListener('click', () => quickCreate());
  }

  async function importDaily() {
    const A = window.FP_API;
    try {
      const res = await A.importDaily(state.date);
      const n = res.imported || 0;
      const skipped = res.skippedConflicts || 0;
      toast(skipped ? `导入 ${n} 项，跳过 ${skipped} 项冲突或跨日安排`
        : n ? `导入 ${n} 个日常目标` : '没有可导入的新日常', !n);
      if (n > 0) await refresh();
    } catch (e) { toast(e.message || '导入失败', true); }
  }

  function quickCreate() {
    const E = window.SCH_ENGINE;
    const layer = document.getElementById('sheetLayer');
    if (!layer) return;
    const back = document.createElement('div');
    back.className = 'sheet-backdrop';
    back.dataset.scheduleSheet = '';
    back.innerHTML = `<div class="sheet" style="max-width:380px;">
      <div class="sheet-head"><h2>新建时间块</h2></div>
      <div class="sheet-body" style="display:flex;flex-direction:column;gap:8px;">
        <input id="qcTitle" placeholder="名称" maxlength="60" style="padding:6px 8px;border:2px solid var(--wood-deep);font-size:12px;">
        <input id="qcStart" type="time" value="${E.minToHHMM(E.snapMin(E.nowMin()))}" style="padding:6px 8px;border:2px solid var(--wood-deep);font-size:12px;">
        <select id="qcDur" style="padding:6px 8px;border:2px solid var(--wood-deep);font-size:12px;">
          ${[15, 30, 45, 60, 90, 120].map((m) => `<option value="${m}">${m} 分钟</option>`).join('')}
        </select>
      </div>
      <div class="sheet-actions">
        <button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok>创建</button>
      </div></div>`;
    layer.appendChild(back);
    requestAnimationFrame(() => back.classList.add('is-on'));
    const close = () => { back.classList.remove('is-on'); setTimeout(() => back.remove(), 220); };
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    back.querySelector('[data-cancel]').addEventListener('click', close);
    back.querySelector('[data-ok]').addEventListener('click', async () => {
      const title = back.querySelector('#qcTitle').value.trim();
      if (!title) { toast('请填名称', true); return; }
      const start = E.hhmmToMin(back.querySelector('#qcStart').value);
      const dur = Number(back.querySelector('#qcDur').value);
      try {
        await window.FP_API.createBlock({ block_date: state.date, start_min: start, duration_min: dur, source_type: 'custom', title });
        close(); E.dust(window.innerWidth / 2, window.innerHeight / 2, { count: 8 }); toast('已创建');
        await refresh();
      } catch (e) { toast(e.message || '创建失败', true); }
    });
  }

  function openDetail(block) {
    const E = window.SCH_ENGINE; const A = window.FP_API;
    const layer = document.getElementById('sheetLayer'); if (!layer) return;
    const back = document.createElement('div');
    back.className = 'sheet-backdrop';
    back.dataset.scheduleSheet = '';
    const typeLabel = { daily: '日常修行', mini: '小目标', todo: '待办', custom: '自定义' }[block.sourceType] || '自定义';
    back.innerHTML = `<div class="sheet" style="max-width:380px;">
      <div class="sheet-head"><h2>${esc(block.title)}</h2></div>
      <div class="sheet-body" style="font-size:13px;line-height:1.8;">
        <div><b>时段：</b>${E.minToHHMM(block.startMin)}–${E.minToHHMM(block.startMin + block.durationMin)}</div>
        <div><b>时长：</b>${block.durationMin} 分钟</div>
        <div><b>类型：</b>${typeLabel}</div>
        <div><b>状态：</b>${block.done ? '已完成' : '进行中'}</div>
        ${block.note ? `<div><b>备注：</b>${esc(block.note)}</div>` : ''}
        <p style="font-size:11px;color:var(--ink-3);margin:8px 0 0;">拖拽移动改时段，拖顶/底把手改时长。</p>
      </div>
      <div class="sheet-actions">
        <button class="text-btn" type="button" data-cancel>关闭</button>
        <button class="text-btn" type="button" data-toggle>${block.done ? '标记未完成' : '标记完成'}</button>
        <button class="wood-btn wood-btn-danger" type="button" data-del>删除</button>
      </div></div>`;
    layer.appendChild(back);
    requestAnimationFrame(() => back.classList.add('is-on'));
    const close = () => { back.classList.remove('is-on'); setTimeout(() => back.remove(), 220); };
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    back.querySelector('[data-cancel]').addEventListener('click', close);
    back.querySelector('[data-toggle]').addEventListener('click', async () => {
      try { await A.updateBlock(block.id, { done: !block.done, revision: block.revision }); close(); await refresh(); }
      catch (e) { toast(e.message || '失败', true); }
    });
    back.querySelector('[data-del]').addEventListener('click', async () => {
      if (!confirm('删除这个时间块？')) return;
      try { await A.deleteBlock(block.id, block.revision); close(); await refresh(); }
      catch (e) { toast(e.message || '删除失败', true); }
    });
  }

  let toastTimer = null;
  function toast(msg, isErr) {
    const t = document.getElementById('toast'); if (!t) return;
    t.textContent = msg; t.className = 'toast is-on' + (isErr ? ' err' : '');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('is-on'), 2600);
  }

  async function refresh(date) {
    if (!signedIn()) return false;
    $('#schBoard').inert = false;
    if (date) state.date = date;
    try {
      if (!await load()) return false;
      render();
      return true;
    } catch (error) {
      if (error.payload?.code !== 'session_changed' && signedIn()) toast(error.message, true);
      return false;
    }
  }

  function clearSchedule() {
    sessionReady = false;
    loadVersion++;
    handDrag?.destroy();
    timeline?.destroy();
    handDrag = null;
    timeline = null;
    Object.assign(state, { date: window.SCH_ENGINE.todayStr(), blocks: [], pool: [] });
    $('#schBoard').inert = true;
    $('#schGrid')?.replaceChildren();
    $('#schPoolList')?.replaceChildren();
    $('#schPoolCount').textContent = '0 项';
    $('#schDateLabel').textContent = '—';
    document.querySelectorAll('[data-schedule-sheet]').forEach((sheet) => sheet.remove());
  }

  window.FP_SCH_PANEL = { refresh, state, resume() { sessionReady = true; } };
  window.addEventListener('footprint:auth-change', clearSchedule);
  // 首次进入今日页时自动渲染
  document.addEventListener('DOMContentLoaded', () => {
    if (!signedIn()) clearSchedule();
  });
})();
