/* ═══════════════════════════════════════════════════════════════
   schedule-engine.js · Tab1 像素拖拽日程表核心引擎
   零依赖（仅用全局 gsap 可选）；Pointer Events 统一鼠标+触摸拖拽。
   红线：时间块只改排程落点/完成态，绝不写 point_ledger；
        日常目标打卡走 goals 既有链路（含积分）。
   导出：window.SCH_ENGINE
   ═══════════════════════════════════════════════════════════════ */
(() => {
  'use strict';
  const PX_PER_MIN = 1.4;          // 每分钟像素高度（可调）
  const SNAP_MIN = 15;             // 15 分钟磁吸
  const MIN_DUR = 15;              // 最小时长
  const HOUR_START = 0;            // 0 点起
  const HOUR_END = 24;             // 24 点止
  const EDGE_SCROLL_ZONE = 44;     // 视口边缘自动滚动触发区
  const EDGE_SCROLL_SPEED = 6;     // px / frame

  /* ── 时间换算 ───────────────────────────────────────────── */
  const pad = (n) => String(n).padStart(2, '0');
  function minToHHMM(m) {
    m = Math.max(0, Math.min(1439, Math.round(m)));
    return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  }
  function hhmmToMin(s) {
    const mt = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s || ''));
    return mt ? Number(mt[1]) * 60 + Number(mt[2]) : null;
  }
  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function addDaysStr(dateStr, delta) {
    const d = new Date(dateStr + 'T00:00:00');
    d.setDate(d.getDate() + delta);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function wdayCN(dateStr) {
    return '日一二三四五六'[new Date(dateStr + 'T00:00:00').getDay()];
  }
  function fmtDateCN(dateStr) {
    const [, m, d] = dateStr.split('-');
    return `${Number(m)}月${Number(d)}日`;
  }
  function nowMin() {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  }
  function snapMin(m) { return Math.round(m / SNAP_MIN) * SNAP_MIN; }
  function totalHeightPx() { return (HOUR_END - HOUR_START) * 60 * PX_PER_MIN; }

  /* ── 重叠块并排布局：区间分组分列 ─────────────────────── */
  // 返回每个 block 增加 _col / _cols（第几列 / 总列数）
  function layoutColumns(blocks) {
    const arr = blocks.slice().sort((a, b) => a.startMin - b.startMin || a.id - b.id);
    // 活跃列：{ col, end } 按结束时间堆叠
    const cols = []; // 每列当前最后结束分钟
    const assignments = new Map();
    for (const b of arr) {
      let placed = false;
      for (let c = 0; c < cols.length; c++) {
        if (cols[c] <= b.startMin) { cols[c] = b.startMin + b.durationMin; assignments.set(b.id, c); placed = true; break; }
      }
      if (!placed) { assignments.set(b.id, cols.length); cols.push(b.startMin + b.durationMin); }
    }
    // 计算每个区间组（相互重叠的连通分量）的总列数，用于等宽分列
    const groups = groupOverlaps(arr);
    for (const grp of groups) {
      const maxCol = Math.max(...grp.map((b) => assignments.get(b.id))) + 1;
      for (const b of grp) { b._col = assignments.get(b.id); b._cols = maxCol; }
    }
    return arr;
  }
  function groupOverlaps(sorted) {
    const groups = []; let cur = []; let curEnd = -1;
    for (const b of sorted) {
      if (cur.length && b.startMin >= curEnd) { groups.push(cur); cur = []; }
      cur.push(b);
      curEnd = Math.max(curEnd, b.startMin + b.durationMin);
    }
    if (cur.length) groups.push(cur);
    return groups;
  }

  /* ── 像素尘土粒子（扩展 motion.burst 的轻量版） ─────────── */
  function dust(x, y, opts = {}) {
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;
    if (window.FP_MOTION && typeof window.FP_MOTION.burst === 'function') {
      try { window.FP_MOTION.burst({ x, y }, { count: opts.count || 8 }); return; } catch (_) { /* fall through */ }
    }
    const palette = ['#F5C451', '#7CBF55', '#E8C89A', '#FFF8E7'];
    const n = opts.count || 8;
    for (let i = 0; i < n; i++) {
      const p = document.createElement('i');
      p.className = 'fp-burst';
      const ang = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.7;
      const dist = 24 + Math.random() * 36;
      const size = 2 + Math.floor(Math.random() * 3);
      Object.assign(p.style, {
        position: 'fixed', left: (x - size / 2) + 'px', top: (y - size / 2) + 'px',
        width: size + 'px', height: size + 'px', background: palette[i % palette.length],
        border: '1px solid var(--outline)', zIndex: 9999, pointerEvents: 'none',
      });
      p.style.setProperty('--dx', Math.round(Math.cos(ang) * dist) + 'px');
      p.style.setProperty('--dy', Math.round(Math.sin(ang) * dist + 16) + 'px');
      p.style.setProperty('--dur', (460 + Math.random() * 240) + 'px');
      p.style.animation = 'fp-burst-fly ' + (460 + Math.random() * 240) + 'ms steps(8, end) forwards';
      document.body.appendChild(p);
      p.addEventListener('animationend', () => p.remove(), { once: true });
      setTimeout(() => p.remove(), 1200);
    }
  }

  /* ── stagger 入场（GSAP 可选） ──────────────────────────── */
  function staggerIn(els, opts = {}) {
    if (!els || !els.length) return;
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) { els.forEach((el) => { el.style.opacity = 1; el.style.transform = 'none'; }); return; }
    if (window.gsap) {
      try {
        window.gsap.fromTo(els, { autoAlpha: 0, y: 10, scale: 0.97 },
          { autoAlpha: 1, y: 0, scale: 1, duration: 0.32, ease: 'back.out(1.4)',
            stagger: opts.step || 0.035, overwrite: 'auto', clearProps: 'transform,opacity,visibility' });
        return;
      } catch (_) { /* fall through */ }
    }
    els.forEach((el, i) => {
      el.style.opacity = 0; el.style.transform = 'translateY(8px)';
      el.style.transition = 'opacity .26s steps(4,end), transform .26s steps(4,end)';
      el.style.transitionDelay = (i * (opts.step || 0.035)) + 's';
      requestAnimationFrame(() => { el.style.opacity = 1; el.style.transform = 'none'; });
    });
  }

  window.SCH_ENGINE = {
    PX_PER_MIN, SNAP_MIN, MIN_DUR, HOUR_START, HOUR_END,
    EDGE_SCROLL_ZONE, EDGE_SCROLL_SPEED,
    minToHHMM, hhmmToMin, todayStr, addDaysStr, wdayCN, fmtDateCN,
    nowMin, snapMin, totalHeightPx, layoutColumns, groupOverlaps,
    dust, staggerIn,
  };

  /* ═══════════════════════════════════════════════════════════════
     Timeline 渲染器 + Pointer Events 拖拽引擎
     用法：SCH_TIMELINE.mount(container, { date, blocks, api, onChange, onCheckin })
     ═══════════════════════════════════════════════════════════════ */
  const ST_ICO = {
    daily: () => (window.icon ? window.icon('flame') : '🔥'),
    mini: () => (window.icon ? window.icon('target') : '🎯'),
    todo: () => (window.icon ? window.icon('check') : '✓'),
    custom: () => (window.icon ? window.icon('star') : '★'),
  };
  const ST_LABEL = { daily: '日常', mini: '小目标', todo: '待办', custom: '自定义' };

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function buildAxis(container, totalH) {
    const axis = document.createElement('div');
    axis.className = 'sch-axis';
    for (let h = HOUR_START; h <= HOUR_END; h++) {
      const tick = document.createElement('div');
      tick.className = 'sch-axis-tick';
      tick.textContent = (h % 24 === 0 ? '24' : String(h).padStart(2, '0')) + ':00';
      tick.style.top = (h * 60 * PX_PER_MIN) + 'px';
      axis.appendChild(tick);
    }
    axis.style.height = totalH + 'px';
    container.appendChild(axis);
    return axis;
  }

  function buildLanes(container, totalH) {
    const lanes = document.createElement('div');
    lanes.className = 'sch-lanes';
    for (let h = HOUR_START; h <= HOUR_END; h++) {
      const line = document.createElement('div');
      line.className = 'sch-lane-line';
      line.style.top = (h * 60 * PX_PER_MIN) + 'px';
      lanes.appendChild(line);
      if (h < HOUR_END) {
        const half = document.createElement('div');
        half.className = 'sch-lane-line half';
        half.style.top = ((h * 60 + 30) * PX_PER_MIN) + 'px';
        lanes.appendChild(half);
      }
    }
    lanes.style.height = totalH + 'px';
    container.appendChild(lanes);
    return lanes;
  }

  function buildNowLine(container) {
    const now = nowMin();
    if (now < HOUR_START * 60 || now > HOUR_END * 60) return null;
    const line = document.createElement('div');
    line.className = 'sch-now';
    line.style.top = (now * PX_PER_MIN) + 'px';
    container.appendChild(line);
    return line;
  }

  function blockEl(block, state) {
    const el = document.createElement('div');
    el.className = 'sch-block' + (block.done ? ' done' : '');
    el.dataset.id = block.id;
    el.dataset.st = block.sourceType || 'custom';
    const top = block.startMin * PX_PER_MIN;
    const height = Math.max(block.durationMin * PX_PER_MIN - 4, 20);
    el.style.top = top + 'px';
    el.style.height = height + 'px';
    // 并排分列宽度
    const cols = block._cols || 1;
    const col = block._col || 0;
    if (cols > 1) {
      el.style.width = `calc((100% - ${(cols - 1) * 6}px) / ${cols})`;
      el.style.left = `calc(46px + ${col} * ((100% - 46px - ${(cols - 1) * 6}px) / ${cols} + 6px))`;
    }
    el.innerHTML = `
      <span class="sb-bar"></span>
      <div class="sb-title">${esc(block.title)}</div>
      <div class="sb-time">${minToHHMM(block.startMin)}–${minToHHMM(block.startMin + block.durationMin)}</div>
      ${block.done ? `<span class="sb-check is-done">${window.icon ? window.icon('check') : '✓'}</span>` : ''}
      <div class="sch-handle top"></div>
      <div class="sch-handle bot"></div>`;
    return el;
  }

  /* ── 拖拽引擎核心 ───────────────────────────────────────── */
  function makeDrag(ctx) {
    const { container, scrollParent, api, date, onChange } = ctx;
    let drag = null; // { mode:'move'|'resize-top'|'resize-bot', block, el, startY, origStart, origDur, ghost, snap, scrollRAF }

    function onPointerDown(e) {
      const blockEl = e.target.closest('.sch-block');
      if (!blockEl) return;
      const handle = e.target.closest('.sch-handle');
      const id = Number(blockEl.dataset.id);
      const block = ctx.blocks.find((b) => b.id === id);
      if (!block) return;
      e.preventDefault();
      blockEl.setPointerCapture(e.pointerId);
      const mode = handle ? (handle.classList.contains('top') ? 'resize-top' : 'resize-bot') : 'move';
      drag = {
        mode, block, el: blockEl, pointerId: e.pointerId,
        startY: e.clientY, origStart: block.startMin, origDur: block.durationMin,
        moved: false, scrollRAF: null,
      };
      blockEl.classList.add('dragging');
    }

    function onPointerMove(e) {
      if (!drag || drag.pointerId !== e.pointerId) return;
      const dy = e.clientY - drag.startY;
      const dMin = snapMin(dy / PX_PER_MIN);
      if (Math.abs(dy) > 4) drag.moved = true;

      if (drag.mode === 'move') {
        let newStart = drag.origStart + dMin;
        newStart = Math.max(0, Math.min(1440 - drag.origDur, newStart));
        drag.el.style.top = (newStart * PX_PER_MIN) + 'px';
        drag.el.querySelector('.sb-time').textContent =
          `${minToHHMM(newStart)}–${minToHHMM(newStart + drag.origDur)}`;
        drag._newStart = newStart;
      } else if (drag.mode === 'resize-top') {
        let newStart = drag.origStart + dMin;
        let newDur = drag.origDur - dMin;
        if (newDur < MIN_DUR) { newDur = MIN_DUR; newStart = drag.origStart + drag.origDur - MIN_DUR; }
        if (newStart < 0) { newStart = 0; }
        drag.el.style.top = (newStart * PX_PER_MIN) + 'px';
        drag.el.style.height = Math.max(newDur * PX_PER_MIN - 4, 20) + 'px';
        drag.el.querySelector('.sb-time').textContent =
          `${minToHHMM(newStart)}–${minToHHMM(newStart + newDur)}`;
        drag._newStart = newStart; drag._newDur = newDur;
        showResizeTip(e, newStart, newDur);
      } else if (drag.mode === 'resize-bot') {
        let newDur = drag.origDur + dMin;
        newDur = Math.max(MIN_DUR, newDur);
        if (drag.origStart + newDur > 1440) newDur = 1440 - drag.origStart;
        drag.el.style.height = Math.max(newDur * PX_PER_MIN - 4, 20) + 'px';
        drag.el.querySelector('.sb-time').textContent =
          `${minToHHMM(drag.origStart)}–${minToHHMM(drag.origStart + newDur)}`;
        drag._newDur = newDur;
        showResizeTip(e, drag.origStart, newDur);
      }
      edgeScroll(e);
    }

    function onPointerUp(e) {
      if (!drag || drag.pointerId !== e.pointerId) return;
      const d = drag; drag = null;
      d.el.classList.remove('dragging');
      if (d.scrollRAF) cancelAnimationFrame(d.scrollRAF);
      hideResizeTip();
      if (!d.moved) { // tap → detail
        ctx.onTap && ctx.onTap(d.block);
        return;
      }
      const patch = {};
      if (d.mode === 'move') { patch.start_min = d._newStart; }
      else if (d.mode === 'resize-top') { patch.start_min = d._newStart; patch.duration_min = d._newDur; }
      else if (d.mode === 'resize-bot') { patch.duration_min = d._newDur; }
      commit(d.block, patch);
    }

    async function commit(block, patch) {
      try {
        const updated = await api.updateBlock(block.id, patch);
        Object.assign(block, updated.block || updated);
        dust(window.innerWidth / 2, window.innerHeight / 2, { count: 6 });
        onChange && onChange();
      } catch (e) {
        if (window.UI && UI.toast) UI.toast(e.message || '保存失败', 'err');
        onChange && onChange(); // 回滚重绘
      }
    }

    // 视口边缘自动滚动
    function edgeScroll(e) {
      if (!scrollParent) return;
      const rect = scrollParent.getBoundingClientRect();
      let delta = 0;
      if (e.clientY < rect.top + EDGE_SCROLL_ZONE) delta = -EDGE_SCROLL_SPEED;
      else if (e.clientY > rect.bottom - EDGE_SCROLL_ZONE) delta = EDGE_SCROLL_SPEED;
      if (delta === 0) { if (drag && drag.scrollRAF) { cancelAnimationFrame(drag.scrollRAF); drag.scrollRAF = null; } return; }
      if (drag && !drag.scrollRAF) {
        const step = () => {
          scrollParent.scrollTop += delta;
          drag.startY -= delta; // 抵消滚动位移
          if (drag && drag.scrollRAF) drag.scrollRAF = requestAnimationFrame(step);
        };
        drag.scrollRAF = requestAnimationFrame(step);
      }
    }

    // 拉伸提示
    let tipEl = null;
    function showResizeTip(e, start, dur) {
      if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'sch-resize-tip'; document.body.appendChild(tipEl); }
      tipEl.textContent = `${minToHHMM(start)}–${minToHHMM(start + dur)} (${dur}′)`;
      tipEl.style.left = (e.clientX + 12) + 'px';
      tipEl.style.top = (e.clientY - 24) + 'px';
    }
    function hideResizeTip() { if (tipEl) { tipEl.remove(); tipEl = null; } }

    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('pointermove', onPointerMove);
    container.addEventListener('pointerup', onPointerUp);
    container.addEventListener('pointercancel', onPointerUp);
    return { destroy() { container.removeEventListener('pointerdown', onPointerDown); container.removeEventListener('pointermove', onPointerMove); container.removeEventListener('pointerup', onPointerUp); container.removeEventListener('pointercancel', onPointerUp); } };
  }

  /* ── 主渲染入口 ─────────────────────────────────────────── */
  function mount(container, opts) {
    const E = window.SCH_ENGINE;
    const totalH = E.totalHeightPx();
    container.innerHTML = '';
    container.className = 'sch-grid-wrap';
    container.style.height = totalH + 'px';

    const ctx = {
      container, scrollParent: opts.scrollParent || container.parentElement,
      blocks: opts.blocks, api: opts.api, date: opts.date,
      onChange: opts.onChange, onTap: opts.onTap,
    };

    buildAxis(container, totalH);
    buildLanes(container, totalH);
    buildNowLine(container);

    // 布局并渲染块
    const laid = E.layoutColumns(opts.blocks.slice());
    const els = [];
    for (const b of laid) { const el = blockEl(b, ctx); container.appendChild(el); els.push(el); }
    E.staggerIn(els, { step: 0.03 });

    makeDrag(ctx);
    return ctx;
  }

  window.SCH_TIMELINE = { mount, makeDrag, blockEl, buildNowLine };
})();
