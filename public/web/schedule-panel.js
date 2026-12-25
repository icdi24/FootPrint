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

  function today() {
    const E = window.SCH_ENGINE; return E ? E.todayStr() : (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; })();
  }

  let loadVersion = 0;
  async function load(version) {
    const api = window.FP_API; const E = window.SCH_ENGINE;
    if (!api || !E) return;
    state.date = state.date || E.todayStr();
    try {
      const range = await api.scheduleGetRange(state.date, state.date);
      const pool = range.pool ?? (await api.scheduleGetPool()).pool;
      if (version !== loadVersion || document.body.classList.contains('is-guest')) return false;
      state.blocks = (range.blocks || []).map((b) => ({
        id: b.id, sourceType: b.sourceType, sourceId: b.sourceId, activityId: b.activityId,
        title: b.title, note: b.note, startMin: b.startMin, durationMin: b.durationMin,
        done: !!b.done, remind: !!b.remind, revision: b.revision,
      }));
      state.pool = pool || [];
    } catch (e) { toast(e.message || '日程刷新失败', true); return false; }
  }

  function render() {
    const E = window.SCH_ENGINE; if (!E) return;
    // 游客：时间表只读，不挂拖拽/编辑/手牌，也不渲染任何假数据
    const isGuest = document.body.classList.contains('is-guest');
    const label = $('#schDateLabel');
    if (label) label.textContent = `${E.fmtDateCN(state.date)} 周${E.wdayCN(state.date)}`;
    const grid = $('#schGrid'); const wrap = $('#schScrollWrap');
    const keepZoom = !!(timeline && timeline.segstate && timeline.segstate.zoomed);
    const zoomCenter = keepZoom ? timeline.segstate.zoomCenter : null;
    if (handDrag) { handDrag.destroy(); handDrag = null; }
    if (timeline) { timeline.destroy(); timeline = null; }
    // 桌面工作台：默认窗口 07:00–24:00（17h），按 1280×900 首屏余量自适应 30–34px/h 一整块完整可见
    const pxH = fitPxPerHour(wrap);
    if (grid && window.SCH_TIMELINE) {
      timeline = SCH_TIMELINE.mount(grid, {
        date: state.date, blocks: state.blocks, api: window.FP_API,
        scrollParent: wrap, pxPerHour: pxH, onChange: () => refresh(),
        onError: (err) => toast(err.message || '保存失败', true),
        onTap: (b) => openDetail(b),
        onDrop: (todoId, start, dur) => placeAt(todoId, start, dur),
        readOnly: isGuest, pool: isGuest ? null : $('#schPool'),
        onNotice: (msg) => toast(msg),
      });
      lockHeight(wrap, timeline, pxH);
      // 松手放置后保持放大（老板规则 3），重绘后还原放大视野
      if (!isGuest && keepZoom && zoomCenter != null) timeline.zoomAt(zoomCenter);
    }
    // 游客页只有这一块，别把全局导航滚出视口
    if (!isGuest) { centerBoard(wrap); renderPool(); bindButtons(); }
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

  function renderPool() {
    const list = $('#schPoolList'); const cnt = $('#schPoolCount');
    if (cnt) cnt.textContent = `${state.pool.length} 项`;
    if (!list) return;
    if (!state.pool.length) { list.innerHTML = '<div class="sch-pool-empty">手牌都打出去了</div>'; if (handDrag) { handDrag.destroy(); handDrag = null; } return; }
    list.innerHTML = state.pool.map((t) => `
      <div class="sch-pool-card${t.activityId ? ' is-official' : ''}" data-id="${t.uid ?? t.id}" data-source-type="${t.sourceType || 'todo'}" role="button" tabindex="0"
           aria-label="${t.activityId ? '学院活动' : (t.groupName || '待办')} ${esc(t.title)}，点击排入日程，或拖到时间轴落位">
        <div class="pc-title">${t.activityId ? '📚 ' : ''}${esc(t.title)}</div>
        <div class="pc-meta">${t.activityId ? '学院活动 · ' : (t.groupName ? esc(t.groupName) + ' · ' : '')}${t.estimatedMinutes ? t.estimatedMinutes + '′' : '待办'}${t.dueDate ? (t.activityId ? ' · 安排 ' : ' · 截 ') + fmtDateShort(t.dueDate) : ''}</div>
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
        durationOf: (id) => { const t = state.pool.find((x) => (x.uid ?? x.id) === id); return Math.max(15, t?.remainingMinutes || t?.estimatedMinutes || 30); },
        onDrop: (todoId, start, dur) => placeAt(todoId, start, dur),
      });
    }
  }

  /* 拖拽落位：按指针分钟创建时间块 */
  async function placeAt(todoId, startMin, durMin) {
    const E = window.SCH_ENGINE; const A = window.FP_API;
    const t = state.pool.find((x) => (x.uid ?? x.id) === todoId);
    if (!t) return;
    const dur = Math.max(15, durMin || 30);
    const start = Math.max(0, Math.min(1440 - dur, E.snapMin(startMin)));
    try {
      await A.createBlock({ block_date: state.date, start_min: start, duration_min: dur, source_type: t.sourceType || 'todo', source_id: t.id, title: t.title });
      E.dust(window.innerWidth / 2, window.innerHeight / 2, { count: 8 });
      toast(`已放 ${E.minToHHMM(start)}–${E.minToHHMM(start + dur)}`);
      await refresh();
    } catch (e) { toast(e.message || '落位失败', true); }
  }

  async function quickPlace(todoId) {
    const E = window.SCH_ENGINE; const A = window.FP_API;
    const t = state.pool.find((x) => (x.uid ?? x.id) === todoId); if (!t) return;
    let start = E.snapMin(E.nowMin());
    const dur = Math.max(15, t.remainingMinutes || t.estimatedMinutes || 30);
    for (const b of state.blocks.slice().sort((a, b2) => a.startMin - b2.startMin)) {
      if (start + dur <= b.startMin) break;
      start = E.snapMin(Math.max(start, b.startMin + b.durationMin));
    }
    if (start + dur > 1440) start = E.snapMin(Math.max(0, 1440 - dur));
    try {
      await A.createBlock({ block_date: state.date, start_min: start, duration_min: dur, source_type: t.sourceType || 'todo', source_id: t.id, title: t.title });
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
      toast(n > 0 ? `导入 ${n} 个日常目标` : '今天没有可导入的新日常', n === 0);
      if (n > 0) await refresh();
    } catch (e) { toast(e.message || '导入失败', true); }
  }

  function quickCreate() {
    const E = window.SCH_ENGINE;
    const layer = document.getElementById('sheetLayer');
    if (!layer) return;
    const back = document.createElement('div');
    back.className = 'sheet-backdrop';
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
    let closed = false, pressedBackdrop = false;
    const showFrame = requestAnimationFrame(() => { if (!closed) back.classList.add('is-on'); });
    const close = () => {
      if (closed) return;
      closed = true; cancelAnimationFrame(showFrame);
      back.classList.remove('is-on'); setTimeout(() => back.remove(), 220);
    };
    back.addEventListener('pointerdown', (e) => { pressedBackdrop = e.target === back; });
    back.addEventListener('pointercancel', () => { pressedBackdrop = false; });
    back.addEventListener('click', (e) => {
      // Only a gesture begun on this backdrop can dismiss it.
      if (e.target === back && pressedBackdrop) close();
      pressedBackdrop = false;
    });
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
    const typeLabel = block.activityId ? '学院活动' : { daily: '日常修行', mini: '小目标', big: '大目标', todo: '待办', custom: '自定义' }[block.sourceType] || '自定义';
    back.innerHTML = `<div class="sheet" style="max-width:380px;">
      <div class="sheet-head"><h2>${esc(block.title)}</h2></div>
      <div class="sheet-body" style="font-size:13px;line-height:1.8;">
        <div><b>时段：</b>${E.minToHHMM(block.startMin)}–${E.minToHHMM(block.startMin + block.durationMin)}</div>
        <div><b>时长：</b>${block.durationMin} 分钟</div>
        <div><b>类型：</b>${typeLabel}</div>
        <div><b>状态：</b>${block.done ? '已完成' : '进行中'}</div>
        ${block.note ? `<div><b>备注：</b>${esc(block.note)}</div>` : ''}
        <p style="font-size:11px;color:var(--ink-3);margin:8px 0 0;">${block.activityId ? '日程完成不计分，请在「学院活动」提交打卡。' : ''}拖动改时段，右侧把手调起止。双击只收本段，再双击撤销。</p>
      </div>
      <div class="sheet-actions">
        <button class="text-btn" type="button" data-cancel>关闭</button>
        <button class="text-btn" type="button" data-toggle>${block.done ? '标记未完成' : '标记完成'}</button>
        <button class="wood-btn wood-btn-danger" type="button" data-del>删除</button>
      </div></div>`;
    layer.appendChild(back);
    let closed = false, pressedBackdrop = false;
    const showFrame = requestAnimationFrame(() => { if (!closed) back.classList.add('is-on'); });
    const close = () => {
      if (closed) return;
      closed = true; cancelAnimationFrame(showFrame);
      back.classList.remove('is-on'); setTimeout(() => back.remove(), 220);
    };
    back.addEventListener('pointerdown', (e) => { pressedBackdrop = e.target === back; });
    back.addEventListener('pointercancel', () => { pressedBackdrop = false; });
    back.addEventListener('click', (e) => {
      // Only a gesture begun on this backdrop can dismiss it.
      if (e.target === back && pressedBackdrop) close();
      pressedBackdrop = false;
    });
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
    const version = ++loadVersion;
    if (date) state.date = date;
    if (document.body.classList.contains('is-guest')) {
      state.date = state.date || today();
      state.blocks = []; state.pool = [];
      $('#schPoolList')?.replaceChildren();
    } else if (await load(version) === false || version !== loadVersion) return;
    render();
  }

  function destroy() {
    ++loadVersion;
    if (handDrag) { handDrag.destroy(); handDrag = null; }
    if (timeline) { timeline.destroy(); timeline = null; }
  }
  window.addEventListener('footprint:auth-change', () => {
    destroy();
    state.blocks = []; state.pool = [];
    $('#schGrid')?.replaceChildren();
    $('#schPoolList')?.replaceChildren();
  });
  window.FP_SCH_PANEL = { refresh, state, destroy };
  // 首次进入今日页时自动渲染
  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => { if (!window.FP_API) return; refresh().catch(() => {}); }, 600);
  });
})();
