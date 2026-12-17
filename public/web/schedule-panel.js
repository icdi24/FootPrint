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
        // e937：融合页双击收荔（本段语义）；单击 280ms 进详情由引擎手势统一判别
        onHarvestAt: (b, el) => window.FP_HARVEST?.quickComplete(b, el),
        dropZoneEl: ensureDropZone(),
        onDragStateChange: (s) => dropZoneState(s),
        onUnschedule: (block) => unscheduleBlock(block),
        onPainted: () => window.FP_HARVEST?.sync(state.date),
        onDetail: (b) => openDetail(b),
      });
      lockHeight(wrap, timeline, pxH);
      // 松手放置后保持放大（老板规则 3），重绘后还原放大视野
      if (keepZoom && zoomCenter != null) timeline.zoomAt(zoomCenter);
    }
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
      deleteBlock: (id, revision) => A.deleteBlock(id, revision),
      unscheduleBlock: (id, revision) => A.unscheduleBlock(id, revision),
    };
  }

  /* 桌面「移回手牌」落区：动态挂到 #schPool，叠加显示（不改 index.html） */
  function ensureDropZone() {
    const pool = $('#schPool');
    if (!pool) return null;
    let el = pool.querySelector('.sch-drop-zone');
    if (!el) {
      el = document.createElement('div');
      el.className = 'sch-drop-zone';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<span class="dz-label">拖到这里取消排程</span>';
      pool.appendChild(el);
    }
    return el;
  }

  function dropZoneState(s) {
    const pool = $('#schPool');
    if (!pool) return;
    const el = pool.querySelector('.sch-drop-zone') || ensureDropZone();
    if (!el) return;
    el.classList.toggle('is-active', !!s.active);
    el.classList.toggle('is-drop-ready', !!s.hit);
  }

  function refreshReminders() {
    window.FP_SCHEDULE_ASSISTANT?.resumeNotifications?.();
  }

  async function unscheduleBlock(block) {
    const A = window.FP_API;
    try {
      const res = await A.unscheduleBlock(block.id, block.revision);
      await refresh();
      refreshReminders();
      toast(block.sourceType === 'todo'
        ? (res.active_block_count > 0 ? `已移回手牌，剩余 ${res.remaining_minutes} 分钟` : '已移回手牌')
        : '已取消本次排程，原目标已保留', false);
      return true;
    } catch (e) {
      if (e.payload?.code !== 'session_changed') toast(e.message || '移回手牌失败', true);
      return false;
    }
  }

  function defaultTodoMinutes(t) {
    if (!t) return 30;
    if (t.activeBlockCount > 0) return Math.max(15, t.remainingMinutes || 0);
    return Math.max(15, t.estimatedMinutes || 30);
  }

  function fmtDuration(min) {
    if (min < 60) return `${min} 分钟`;
    const h = Math.floor(min / 60); const m = min % 60;
    return m ? `${h} 小时 ${m} 分钟` : `${h} 小时`;
  }

  const POOL_GROUPS = [
    { key: 'commission', name: '自由委托' },
    { key: 'daily', name: '每日修行' },
    { key: 'bounty', name: '阶段悬赏' },
    { key: 'mainline', name: '长期主线' },
  ];

  function poolCard(t) {
    return `<div class="sch-pool-card" data-id="${t.uid}" data-source-type="${esc(t.sourceType)}" role="button" tabindex="0"
         aria-label="${esc(t.groupName || '手牌')} ${esc(t.title)}，点击排入日程，或拖到时间轴落位">
      <div class="pc-title">${esc(t.title)}</div>
      <div class="pc-meta">${t.estimatedMinutes ? t.estimatedMinutes + '′' : '待排'}${t.dueDate ? ' · 截 ' + fmtDateShort(t.dueDate) : ''}</div>
      ${t.note && t.note.trim() ? `<div class="pc-note">✎ ${esc(t.note.trim())}</div>` : ''}
      ${t.activeBlockCount > 0 && t.remainingMinutes > 0 ? `<span class="pc-remain">剩余 ${t.remainingMinutes} 分钟</span>` : ''}
    </div>`;
  }

  function renderPool() {
    const list = $('#schPoolList'); const cnt = $('#schPoolCount');
    if (cnt) cnt.textContent = `${state.pool.length} 项`;
    if (!list) return;
    if (!state.pool.length) {
      list.innerHTML = '<div class="sch-pool-empty">四类手牌都已排完，去「任务」页新建</div>';
      if (handDrag) { handDrag.destroy(); handDrag = null; }
      return;
    }
    list.innerHTML = POOL_GROUPS.map((g) => {
      const items = state.pool.filter((x) => x.group === g.key);
      return items.length
        ? `<div class="sch-pool-group" data-group="${g.key}"><div class="sch-pool-group-title">${g.name}</div>${items.map(poolCard).join('')}</div>`
        : '';
    }).join('');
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
        durationOf: (id) => { const t = state.pool.find((x) => x.uid === id); return defaultTodoMinutes(t); },
        onDrop: (uid, start, dur) => placeAt(uid, start, dur),
      });
    }
  }

  /* 拖拽落位：按指针分钟创建时间块 */
  async function placeAt(uid, startMin, durMin) {
    const E = window.SCH_ENGINE; const A = window.FP_API;
    const t = state.pool.find((x) => x.uid === uid);
    if (!t) return;
    const dur = Math.max(15, durMin || 30);
    const start = Math.max(0, Math.min(1440 - dur, startMin));
    try {
      await A.createBlock({ block_date: state.date, start_min: start, duration_min: dur, source_type: t.sourceType || 'todo', source_id: t.id, title: t.title });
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

  async function quickPlace(uid) {
    const E = window.SCH_ENGINE; const A = window.FP_API;
    const t = state.pool.find((x) => x.uid === uid); if (!t) return;
    const dur = defaultTodoMinutes(t);
    const start = E.firstQuickSlot(state.date, dur, state.blocks);
    if (start == null) return toast('当天没有足够空档，请换一天', true);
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
    back.innerHTML = `<div class="sheet" style="max-width:440px;width:min(440px,calc(100vw - 32px));">
      <div class="sheet-head"><h2>新建时间块</h2></div>
      <div class="sheet-body" style="display:flex;flex-direction:column;gap:8px;">
        <input id="qcTitle" placeholder="名称" maxlength="60" style="padding:6px 8px;border:2px solid var(--wood-deep);font-size:12px;">
        <input id="qcStart" type="time" value="${E.minToHHMM(E.snapMin(E.nowMin()))}" style="padding:6px 8px;border:2px solid var(--wood-deep);font-size:12px;">
        <select id="qcDur" style="padding:6px 8px;border:2px solid var(--wood-deep);font-size:12px;">
          ${[15, 30, 45, 60, 90, 120].map((m) => `<option value="${m}">${m} 分钟</option>`).join('')}
        </select>
        <div class="sd-section sd-note-card">
          <div class="sd-sec-head">
            <label class="sd-sec-title" for="qc-note">📝 描述（选填）</label>
            <span class="sd-note-count" id="qc-note-count">0 / 1000</span>
          </div>
          <textarea id="qc-note" class="sd-note-input" rows="3" maxlength="1000" placeholder="补充具体步骤、参考要点或注意事项…"></textarea>
        </div>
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
    const noteEl = back.querySelector('#qc-note');
    const noteCount = back.querySelector('#qc-note-count');
    noteEl.addEventListener('input', () => {
      const n = noteEl.value.length;
      noteCount.textContent = `${n} / 1000`;
      noteCount.classList.toggle('is-warn', n >= 900);
    });
    back.querySelector('[data-ok]').addEventListener('click', async () => {
      const title = back.querySelector('#qcTitle').value.trim();
      if (!title) { toast('请填名称', true); return; }
      const start = E.hhmmToMin(back.querySelector('#qcStart').value);
      const dur = Number(back.querySelector('#qcDur').value);
      const note = noteEl.value.trim();
      try {
        await window.FP_API.createBlock({ block_date: state.date, start_min: start, duration_min: dur, source_type: 'custom', title, note });
        close(); E.dust(window.innerWidth / 2, window.innerHeight / 2, { count: 8 }); toast('已创建');
        await refresh();
      } catch (e) { toast(e.message || '创建失败', true); }
    });
  }

  function openDetail(block) {
    const E = window.SCH_ENGINE; const A = window.FP_API;
    const layer = document.getElementById('sheetLayer'); if (!layer) return;
    const canReturn = E.canReturnToHand(block);
    // e937 定稿：整项完成仅对 single-segment todo（wholeAllowed 由收成接口判定）开放；
    // schedule blocks DTO 不带该字段，从收成数据按块 id 补齐，未同步时保守不给。
    const wholeAllowed = block.sourceType === 'todo' && !block.done
      && window.FP_HARVEST?._itemFor?.(block.id)?.wholeAllowed === true;
    const startMin = Number(block.startMin) || 0;
    const endMin = startMin + (Number(block.durationMin) || 0);
    const endIs24 = endMin >= 1440;
    const typeInfo = { label: { daily: '每日目标', mini: '阶段目标', big: '长期主线', todo: '待办', custom: '手动日程' }[block.sourceType] || '自定义', cls: block.sourceType || 'custom' };
    const noteHint = block.sourceType === 'todo'
      ? '✎ 保存后同步更新到原待办，退回手牌不丢失'
      : (['daily', 'mini', 'big'].includes(block.sourceType)
        ? '✎ 仅记在本次日程安排，不改动原目标内容'
        : '✎ 可随时补充或修改本次日程说明');

    const back = document.createElement('div');
    back.className = 'sheet-backdrop';
    back.dataset.scheduleSheet = '';
    back.innerHTML = `<div class="sheet" style="max-width:440px;width:min(440px,calc(100vw - 32px));">
      <div class="sheet-head"><h2>${esc(block.title)}</h2></div>
      <div class="sheet-body sch-detail">
        <div class="sd-meta-bar">
          <span class="sd-tag sd-tag-${typeInfo.cls}">${typeInfo.label}</span>
          <span class="sd-status-pill${block.done ? ' is-done' : ''}">${block.done ? '已完成' : '进行中'}</span>
        </div>
        <div class="sd-section sd-time-card">
          <div class="sd-sec-head">
            <span class="sd-sec-title">⏰ 排程时段</span>
            <span class="sd-dur-pill" id="sd-duration"></span>
          </div>
          <div class="sd-time-grid">
            <label class="sd-time-field"><span class="sd-label">开始时间</span>
              <input type="time" id="sd-start" value="${E.minToHHMM(startMin)}" inputmode="numeric"></label>
            <label class="sd-time-field"><span class="sd-label">结束时间</span>
              <span class="sd-time-end">
                <input type="time" id="sd-end" value="${E.minToHHMM(endIs24 ? 1439 : endMin)}" ${endIs24 ? 'disabled' : ''} inputmode="numeric">
                <span class="sd-end24"><input type="checkbox" id="sd-end24" ${endIs24 ? 'checked' : ''}><i>24:00</i></span>
              </span></label>
          </div>
        </div>
        <div class="sd-section sd-note-card">
          <div class="sd-sec-head">
            <label class="sd-sec-title" for="sd-note">📝 描述 / 备注</label>
            <span class="sd-note-count" id="sd-note-count"></span>
          </div>
          <textarea id="sd-note" class="sd-note-input" rows="3" maxlength="1000" placeholder="记录具体步骤、参考要点或执行备注…">${esc(block.note || '')}</textarea>
          <div class="sd-note-hint">${noteHint}</div>
        </div>
        <div class="sd-error" id="sd-error" hidden></div>
      </div>
      <div class="sheet-actions sd-sheet-actions">
        <div class="sd-aux-actions">
          <button class="text-btn" type="button" data-toggle>${block.done ? '标记未完成' : '完成本段'}</button>
          ${wholeAllowed ? '<button class="text-btn" type="button" data-whole>完成整项</button>' : ''}
          <button class="wood-btn wood-btn-danger" type="button" data-remove>${canReturn ? '移回手牌' : '删除日程'}</button>
        </div>
        <div class="sd-main-actions">
          <button class="text-btn" type="button" data-cancel>取消</button>
          <button class="wood-btn" type="button" data-save>保存</button>
        </div>
      </div></div>`;
    layer.appendChild(back);
    requestAnimationFrame(() => back.classList.add('is-on'));
    const close = () => { back.classList.remove('is-on'); setTimeout(() => back.remove(), 220); };
    back.addEventListener('click', (e) => { if (e.target === back) close(); });

    const startInput = back.querySelector('#sd-start');
    const endInput = back.querySelector('#sd-end');
    const end24 = back.querySelector('#sd-end24');
    const durEl = back.querySelector('#sd-duration');
    const errEl = back.querySelector('#sd-error');
    const noteEl = back.querySelector('#sd-note');
    const noteCount = back.querySelector('#sd-note-count');

    const updateNoteCount = () => {
      const n = noteEl.value.length;
      noteCount.textContent = `${n} / 1000`;
      noteCount.classList.toggle('is-warn', n >= 900);
    };
    noteEl.addEventListener('input', updateNoteCount);
    updateNoteCount();

    const readTime = () => {
      const s = E.hhmmToMin(startInput.value);
      const e = end24.checked ? 1440 : E.hhmmToMin(endInput.value);
      return { startMin: s, endMin: e, durationMin: (s == null || e == null) ? null : e - s };
    };
    const validate = () => {
      const s = readTime();
      if (s.startMin == null || s.endMin == null) { errEl.textContent = '请填写有效的开始与结束时间'; errEl.hidden = false; return null; }
      if (s.endMin <= s.startMin) { errEl.textContent = '结束时间必须晚于开始时间'; errEl.hidden = false; return null; }
      if (s.durationMin < 15) { errEl.textContent = '持续时长不能少于 15 分钟'; errEl.hidden = false; return null; }
      if (s.endMin > 1440 || s.startMin > 1439) { errEl.textContent = '超出当日 00:00–24:00 边界'; errEl.hidden = false; return null; }
      errEl.hidden = true; errEl.textContent = '';
      return s;
    };
    const refreshDur = () => {
      const s = readTime();
      if (s.startMin == null || s.endMin == null || s.endMin <= s.startMin || s.durationMin < 15 || s.endMin > 1440 || s.startMin > 1439) {
        durEl.textContent = '—';
        durEl.classList.add('is-invalid');
        return;
      }
      durEl.classList.remove('is-invalid');
      durEl.textContent = `${s.durationMin} 分钟`;
    };
    end24.addEventListener('change', () => { endInput.disabled = end24.checked; refreshDur(); });
    [startInput, endInput].forEach((el) => el.addEventListener('input', refreshDur));
    refreshDur();

    back.querySelector('[data-cancel]').addEventListener('click', close);
    back.querySelector('[data-toggle]').addEventListener('click', async () => {
      if (block.done) {
        // e937 定稿：已完成不反转（撤销走手牌区「撤销上一步」令牌链路）
        toast('已完成时段不支持反转为未完成', true);
        return;
      }
      // 收成语义：完成本段；todo 整项走 data-whole；失败保持面板可重试
      const ok = await window.FP_HARVEST?._complete({ id: block.id, revision: block.revision }, null, 'segment');
      if (ok) { close(); await refresh(); }
    });
    const wholeBtn = back.querySelector('[data-whole]');
    if (wholeBtn) wholeBtn.addEventListener('click', async () => {
      const ok = await window.FP_HARVEST?._complete({ id: block.id, revision: block.revision }, null, 'whole');
      if (ok) { close(); await refresh(); }
    });
    back.querySelector('[data-remove]').addEventListener('click', async () => {
      if (canReturn) {
        try {
          const res = await A.unscheduleBlock(block.id, block.revision);
          close(); await refresh(); refreshReminders();
          toast(block.sourceType === 'todo'
            ? (res.active_block_count > 0 ? `已移回手牌，剩余 ${res.remaining_minutes} 分钟` : '已移回手牌')
            : '已取消本次排程，原目标已保留', false);
        } catch (e) { toast(e.message || '移回手牌失败', true); }
      } else {
        if (!confirm('删除这个时间块？')) return;
        try { await A.deleteBlock(block.id, block.revision); close(); await refresh(); refreshReminders(); }
        catch (e) { toast(e.message || '删除失败', true); }
      }
    });
    back.querySelector('[data-save]').addEventListener('click', async () => {
      const s = validate();
      if (!s) return; // 保持弹窗打开、保留填写值
      const note = noteEl.value.trim();
      const timeChanged = s.startMin !== startMin || s.durationMin !== block.durationMin;
      if (!timeChanged && note === (block.note || '').trim()) { close(); return; }
      const patch = { note, revision: block.revision };
      if (timeChanged) { patch.start_min = s.startMin; patch.duration_min = s.durationMin; }
      try {
        await A.updateBlock(block.id, patch);
        close(); await refresh(); refreshReminders();
        toast(timeChanged ? '日程已更新' : '描述已更新');
      } catch (e) {
        errEl.textContent = e.message || '保存失败'; errEl.hidden = false;
      }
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
      if (window.FP_HARVEST) window.FP_HARVEST.sync(state.date);
      if (window.FP_SCHEDULE_ASSISTANT) window.FP_SCHEDULE_ASSISTANT.resumeNotifications();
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

  window.FP_SCH_PANEL = { refresh, state, openBlockDetail: (b) => openDetail(b), resume() { sessionReady = true; } };
  window.addEventListener('footprint:auth-change', clearSchedule);
  // 首次进入今日页时自动渲染
  document.addEventListener('DOMContentLoaded', () => {
    if (!signedIn()) clearSchedule();
  });
})();
