/* ═══════════════════════════════════════════════════════════════
   schedule-engine.js · Tab1 像素拖拽日程表核心引擎（分段密度 + Dwell-Zoom）
   零依赖（仅用全局 gsap 可选）；Pointer Events 统一鼠标+触摸拖拽。
   红线：时间块只改排程落点/完成态，绝不写 point_ledger；
        日常目标打卡走 goals 既有链路（含积分）。
   本轮（Phase A）新增：
     ① 分段密度时间轴 SEGMENTS：minToY / yToMin 双向映射，默认 07:00–24:00（17h）× 32px/h；
     ② Dwell-Zoom：手牌拖拽停留在时间轴 1.5 秒 → 指针前后 ±2h 平滑放大到 112px/h（15′ 刻度），
        锚点补偿保证指针下的时间点零漂移；边缘自动跟滚；松手保持放大、调时长免二次放大；
     ③ 手牌 → 时间轴真跨区拖拽（makeHandDrag），点击快排（quickPlace）保留为无障碍兜底；
     ④ 30 分 / 15 分双档渲染密度。
   老板微调（默认一整块 07:00–24:00 首屏完整可见，细节交给 Dwell-Zoom 放大去调）：
     默认窗口 07:00–24:00（17 小时），紧凑 ~32px/h（随首屏余量自适应 30–34），
     底部 22:00–24:00 夜间折叠条取消；只有块越到 07:00 之前才出现顶部凌晨折叠条。
   导出：window.SCH_ENGINE / window.SCH_TIMELINE
   ═══════════════════════════════════════════════════════════════ */
(() => {
  'use strict';

  /* ── 一、常量（全部集中，改风格只改这里） ─────────────────── */
  const PX_PER_MIN = 1.4;          // 旧版常量，保留导出兼容外部引用
  const SNAP_MIN = 15;             // 15 分钟磁吸
  const MIN_DUR = 15;              // 最小时长
  const HOUR_START = 0;            // 日程表可落位时间下界（0 点）
  const HOUR_END = 24;             // 日程表可落位时间上界（24 点）
  const EDGE_SCROLL_ZONE = 44;     // 视口边缘自动滚动触发区
  const EDGE_SCROLL_SPEED = 6;     // px / frame（基础速度）

  // 三档密度：compact 一屏总览 / zoom 局部精修 / week 手机整周
  // compact 只是「默认值」：两端都会按首屏剩余高度传入 30–34 的自适应值（见 mount 的 pxPerHour），
  // 所以窗口内每一段都以「该段自己的 pxPerHour」判定档位，绝不拿常量去比。
  const DENSITY = {
    compact: 32,                   // px / 小时（默认值） → 17h × 32 = 544px（07:00–24:00 零滚动）
    zoom: 112,                     // px / 小时 → ±2h 共 4h × 112 = 448px
    week: 30,                      // px / 小时 → 17h × 30 = 510px（手机整周栅格）
    foldH: 21,                     // 凌晨折叠条高度（条内文字 10px，21px 放得下）（可点击展开，拖拽时不可落位；尽量紧凑）
  };
  // 判定阈值集中在两个函数里，任何自适应密度都不会被误判成「放大档」或「不插整点线」
  const isZoomDensity = (px) => px >= DENSITY.zoom;
  const isCompactDensity = (px) => px > 0 && px < DENSITY.zoom && px >= 20;
  // 老板拍板：默认一整块 07:00–24:00（17 小时，早 7 点到晚 12 点），细调交给 Dwell-Zoom
  const WINDOW = { defStart: 7 * 60, defEnd: 24 * 60 };
  // 手机整周栅格窗口：与日视图同一套 07:00–24:00，纵轴=时间、横轴=周一到周日
  const WEEK_WINDOW = { start: 7 * 60, end: 24 * 60 };
  // 紧凑档刻度：每 2 小时一档，且最后一档必须落在窗口末尾（24:00）
  const AXIS_STEP_MIN = 120;
  const PAD_Y = 12;               // 时间轴容器上下内边距（吸附后与 CSS padding 保持一致）
  const ZOOM = {
    dwellMs: 1500,                 // 停留触发时长：按住 1.5 秒才局部放大（避免路过误触发）
    dwellResetPx: 12,              // 停留期内位移 > 12px 视为「路过」，重置计时器
    halfSpan: 120,                 // 放大窗口 = 指针前后各 2 小时
    inMs: 260,                     // 展开补间
    outMs: 180,                    // 回缩补间（松手保持，仅点击空白/换牌时回缩）
    foldPad: 60,                   // 顶部折叠条兜底 padding 上限
  };
  const DRAG_ARM_PX = 6;           // 手牌拿起阈值（<6px 视为点击 → quickPlace）

  /* ── 二、时间换算 ───────────────────────────────────────── */
  const pad = (n) => String(n).padStart(2, '0');
  function hourLabel(h) { return (h >= 24 ? '24' : pad(h)) + ':00'; }
  function minToHHMM(m) {
    m = Math.max(0, Math.min(1440, Math.round(m)));
    return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  }
  function hhmmToMin(s) {
    const mt = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s || ''));
    return mt ? Number(mt[1]) * 60 + Number(mt[2]) : null;
  }
  function todayStr() {
    return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  }
  function dateStrOf(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function addDaysStr(dateStr, delta) {
    const d = new Date(dateStr + 'T00:00:00');
    d.setDate(d.getDate() + delta);
    return dateStrOf(d);
  }
  function wdayCN(dateStr) {
    return '日一二三四五六'[new Date(dateStr + 'T00:00:00').getDay()];
  }
  function fmtDateCN(dateStr) {
    const [, m, d] = dateStr.split('-');
    return `${Number(m)}月${Number(d)}日`;
  }
  function nowMin() {
    const d = new Date(Date.now() + 8 * 3600000);
    return d.getUTCHours() * 60 + d.getUTCMinutes();
  }
  function snapMin(m) { return Math.round(m / SNAP_MIN) * SNAP_MIN; }
  // 周一为一周起点（与 goals.js 的 _monday 一致）
  function mondayOf(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    const off = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - off);
    return dateStrOf(d);
  }
  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /* ── 三、分段密度：窗口与双向映射 ⭐核心 ────────────────── */
  /* 首屏剩余高度 → 紧凑态 px/h（两端共用同一套公式，避免手机/桌面各算一套）。
     默认窗口 07:00–24:00 = 17h；clamp 在 30–34，保证首屏完整落在可视区并留余量。 */
  function compactPxPerHour(availPx, hours) {
    const hh = hours || (WINDOW.defEnd - WINDOW.defStart) / 60;
    const px = ((Number(availPx) || 0) - PAD_Y * 2) / hh;
    return Math.max(30, Math.min(34, Math.floor(px)));
  }
  /* 桌面工作台：1280×900 首屏 → 7:00–24:00 一整块（30–34px/h） */
  function timelinePxPerHourFor(availPx) {
    const vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight || 900;
    const avail = Number(availPx) > 0 ? Number(availPx) : vh - 96;
    return compactPxPerHour(avail);
  }
  // 计算当天默认窗口：默认 07:00–24:00；有块越界则向下/向上取整到整点扩窗
  // （白天块不再触发扩窗，只有 07:00 之前的凌晨块才会展开顶部折叠条）
  function windowFor(blocks) {
    let from = WINDOW.defStart;
    let to = WINDOW.defEnd;
    for (const b of (blocks || [])) {
      const s = Number(b.startMin) || 0;
      const e = s + (Number(b.durationMin) || 0);
      if (s < from) from = Math.max(0, Math.floor(s / 60) * 60);
      if (e > to) to = Math.min(1440, Math.ceil(e / 60) * 60);
    }
    if (to - from < 60) to = Math.min(1440, from + 60);
    return { from, to };
  }
  function compactSegments(from, to, pxPerHour) {
    return [{ from, to, y: 0, h: ((to - from) / 60) * (pxPerHour || DENSITY.compact), pxPerHour: pxPerHour || DENSITY.compact, collapsed: false }];
  }
  // 由多条「时间跨度 + 目标密度」拼出 segments，y 自动累加；collapsed 段高度固定 foldH
  function buildSegments(specs) {
    const out = [];
    let acc = 0;
    for (const s of specs) {
      if (s.to <= s.from) continue;
      const h = s.collapsed ? DENSITY.foldH : Math.max(0, ((s.to - s.from) / 60) * s.pxPerHour);
      if (h <= 0) continue;
      out.push({ from: s.from, to: s.to, y: acc, h, pxPerHour: s.pxPerHour, collapsed: !!s.collapsed });
      acc += h;
    }
    return out;
  }
  /* 单向映射：分钟 → 像素 y（相对容器内容区顶部） */
  function minToY(min, segments) {
    const segs = segments && segments.length ? segments : [{ from: 0, to: 1440, y: 0, h: 1440 * PX_PER_MIN, pxPerHour: PX_PER_MIN * 60, collapsed: false }];
    let acc = 0;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (min >= s.to) { acc += s.h; continue; }
      if (min <= s.from) return acc;
      if (s.collapsed) {
        // 折叠条内的时间值：返回条内按比例的「估计位置」，但必须与 yToMin 的外推
        // 保持单调一致（同一分钟换算回来仍是同一分钟），且不越过本条边界。
        // 屏上真实位置由折叠条元素承担，块本身落在折叠段时应被遮挡而不是被拉伸到条中心。
        const ratio = (min - s.from) / Math.max(1, s.to - s.from);
        return acc + Math.max(0, Math.min(s.h, ratio * s.h));
      }
      return acc + ((min - s.from) / 60) * s.pxPerHour;
    }
    return acc;
  }
  /* 新增落位专用的严格读数：折叠条 → null（提示「点这里展开」，从根上杜绝错位） */
  function strictToMin(y, segments) {
    const segs = segments && segments.length ? segments : [];
    let acc = 0;
    for (const s of segs) {
      if (y < acc + s.h) return s.collapsed ? null : (y <= acc ? s.from : s.from + ((y - acc) / s.pxPerHour) * 60);
      acc += s.h;
    }
    // 越过最后一段：最后一段若是折叠条 → 同样不可落位
    const last = segs[segs.length - 1];
    return last && !last.collapsed ? last.to : null;
  }
  /* 反向映射：像素 y → 分钟（拖拽读数，必须处处连续）
     折叠段（collapsed: true）是 28px 的「条」，代表的时间跨度远大于 28px，
     这里按相邻放大段密度做线性外推，保证「指针压到哪里，读数就在哪里」，
     绝不存在「读不到 / 读成 null → 块跳到旧位置」的断层。
     需要「不可落位」语义时请用 strictToMin()。 */
  function yToMin(y, segments) {
    const segs = segments && segments.length ? segments : [{ from: 0, to: 1440, y: 0, h: 1440 * PX_PER_MIN, pxPerHour: PX_PER_MIN * 60, collapsed: false }];
    let acc = 0;
    for (const s of segs) {
      const isLast = s === segs[segs.length - 1];
      if (y < acc) return s.from;                  // 只在第一段可能发生（防御）
      // 段区间左闭右开；只有最后一段包含底边。
      // （若按闭区间判断，y 恰好落在「折叠条底 / 放大段顶」时会被误判进折叠条 → 落点丢失）
      if (y >= acc + s.h && !isLast) { acc += s.h; continue; }
      if (s.collapsed) {
        // 折叠条：不「新增落位」（新落位用 strictToMin → null）；
        // 但「拖拽中的块/卡」必须能连续读数，否则压到折叠条会读成 null → 块跳。
        // 这里与 minToY 的折叠段分支互为反函数（条内线性比例），保证互逆不越界。
        const ratio = Math.max(0, Math.min(1, (y - acc) / Math.max(1, s.h)));
        return s.from + ratio * (s.to - s.from);
      }
      if (y <= acc) return s.from;
      // ⚠ 不做右边界夹取：非折叠段与下一条折叠条的边界 y 必须连续可读，
      // 否则指针压在这一像素上会读到「段终点」，放大后块会跳（实测 8min 漂移）。
      // 夹取只发生在整条时间轴的最末端（见函数末尾）。
      return s.from + ((y - acc) / s.pxPerHour) * 60;
    }
    const last = segs[segs.length - 1];
    return last && !last.collapsed ? last.to : null;
  }
  function segmentsHeight(segments) {
    return segments.reduce((a, s) => a + s.h, 0);
  }
  /* 生成「放大态」：凌晨折叠条（如有）/ ±2h 放大段 / 其余时段折叠条
     边界处理：放大中心 T 距窗口两端不足 2h 时，放大段夹到窗口边界（不越界）；
     窗口本身 < 4h 时整体放大，不做折叠。
     ⚠ 只有「真的存在」的时段才生成折叠条：默认窗口 07:00–24:00 本身就是一整块，
     放大 07:xx 时上方只剩一条（00:00 起才有）凌晨条，放大 23:xx 时下方不再出现空折叠条。 */
  function buildZoomSegments(centerMin, win) {
    const from = win.from;
    const to = win.to;
    const T = Math.max(from, Math.min(to, centerMin));
    if (to - from <= ZOOM.halfSpan * 2) {
      return buildSegments([{ from, to, pxPerHour: DENSITY.zoom, collapsed: false }]);
    }
    let zFrom = Math.max(from, T - ZOOM.halfSpan);
    let zTo = Math.min(to, T + ZOOM.halfSpan);
    if (zTo - zFrom < ZOOM.halfSpan) {           // 极端夹取后至少保留 2h 可读区
      if (zFrom === from) zTo = Math.min(to, zFrom + ZOOM.halfSpan);
      else zFrom = Math.max(from, zTo - ZOOM.halfSpan);
    }
    const specs = [];
    if (zFrom > from) specs.push({ from, to: zFrom, pxPerHour: DENSITY.compact, collapsed: true });
    specs.push({ from: zFrom, to: zTo, pxPerHour: DENSITY.zoom, collapsed: false });
    if (to > zTo) specs.push({ from: zTo, to, pxPerHour: DENSITY.compact, collapsed: true });
    return buildSegments(specs);
  }

  /* ── 四、重叠块并排布局：区间分组分列 ─────────────────── */
  function layoutColumns(blocks) {
    const arr = blocks.slice().sort((a, b) => a.startMin - b.startMin || a.id - b.id);
    const cols = [];
    const assignments = new Map();
    for (const b of arr) {
      let placed = false;
      for (let c = 0; c < cols.length; c++) {
        if (cols[c] <= b.startMin) { cols[c] = b.startMin + b.durationMin; assignments.set(b.id, c); placed = true; break; }
      }
      if (!placed) { assignments.set(b.id, cols.length); cols.push(b.startMin + b.durationMin); }
    }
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

  /* ── 五、像素尘土粒子（扩展 motion.burst 的轻量版） ─────── */
  function dust(x, y, opts = {}) {
    if (reducedMotion()) return;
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

  /* ── 六、stagger 入场（GSAP 可选） ──────────────────────── */
  function staggerIn(els, opts = {}) {
    if (!els || !els.length) return;
    if (reducedMotion()) { els.forEach((el) => { el.style.opacity = 1; el.style.transform = 'none'; }); return; }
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

  /* ── 七、tab2 排入日程的公共入口（两端共用，消除重复实现） ── */
  function firstQuickSlot(date, dur, blocks) {
    const snapUp = (minute) => Math.ceil(minute / SNAP_MIN) * SNAP_MIN;
    let start = date === todayStr() ? Math.max(WINDOW.defStart, snapUp(nowMin() + 1)) : WINDOW.defStart;
    for (const block of [...blocks].sort((a, b) => a.startMin - b.startMin)) {
      if (start + dur <= block.startMin) break;
      start = Math.max(start, snapUp(block.startMin + block.durationMin));
    }
    return start + dur <= 1440 ? start : null;
  }

  // src: { title, durationMin }；返回创建好的 block（失败抛出）
  async function scheduleFrom(src, apiLike, opts = {}) {
    const date = opts.date || todayStr();
    const dur = Math.max(MIN_DUR, Number(src && src.durationMin) || 30);
    const { blocks } = await apiLike.scheduleGetRange(date, date);
    const start = opts.startMin ?? firstQuickSlot(date, dur, blocks || []);
    if (start == null || start + dur > 1440) throw new Error('当天没有足够空档，请换个时段');
    const res = await apiLike.createBlock({
      block_date: date, start_min: start, duration_min: dur,
      source_type: src.sourceType || 'todo', source_id: src.id || null, title: src.title || '',
    });
    return res;
  }

  /* 判断某时间块能否「拖回手牌 / 取消排程」：
     按来源类型判断：待办/每日目标/阶段目标/长期主线大目标均可退回手牌（不因 fixed 拦截，
     固定只是排程助手防覆盖标记）；仅手动独立块 custom 不可退回。
     resize-top / resize-bot 拉伸永远不触发本判断。 */
  function canReturnToHand(block) {
    return !!block
      && (block.sourceType === 'todo' || block.sourceType === 'daily'
        || block.sourceType === 'mini' || block.sourceType === 'big');
  }

  window.SCH_ENGINE = {
    PX_PER_MIN, SNAP_MIN, MIN_DUR, HOUR_START, HOUR_END,
    EDGE_SCROLL_ZONE, EDGE_SCROLL_SPEED, DENSITY, WINDOW, WEEK_WINDOW, ZOOM, DRAG_ARM_PX,
    minToHHMM, hhmmToMin, todayStr, addDaysStr, wdayCN, fmtDateCN, mondayOf, dateStrOf,
    nowMin, snapMin, layoutColumns, groupOverlaps, dust, staggerIn,
    windowFor, compactSegments, buildSegments, minToY, yToMin, strictToMin, segmentsHeight, buildZoomSegments,
    compactPxPerHour, timelinePxPerHourFor, AXIS_STEP_MIN,
    totalHeightPx: () => (WINDOW.defEnd - WINDOW.defStart) / 60 * DENSITY.compact,
    scheduleFrom, firstQuickSlot, reducedMotion, canReturnToHand,
  };

  /* ═══════════════════════════════════════════════════════════════
     Timeline 渲染器 + Pointer Events 拖拽引擎
     用法：SCH_TIMELINE.mount(container, { date, blocks, api, onChange, onTap, onDrop })
     ═══════════════════════════════════════════════════════════════ */
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  // 手牌落点预览元素：全局唯一（同一时刻只有一次手牌拖拽）。
  // 必须在 makeHandDrag 定义之前声明——它被 makeHandDrag 内部的 showPreview() 引用，
  // 放在文件末尾会导致 TDZ（Cannot access before initialization / is not defined）。
  let previewEl = null;

  /* 一次挂载一个时间轴实例；所有几何都走 segstate.segs */
  function mount(container, opts) {
    const E = window.SCH_ENGINE;
    opts = opts || {};
    const blocks = opts.blocks || [];
    const scrollParent = opts.scrollParent || container.parentElement;
    const win = opts.window || E.windowFor(blocks);
    // 紧凑档密度可由调用方指定（两端按首屏剩余高度自适应 30–34px/h）；缺省 32
    const pxCompact = (Number(opts.pxPerHour) > 0 ? Number(opts.pxPerHour) : DENSITY.compact);
    const instance = {
      container, scrollParent, blocks,
      api: opts.api, date: opts.date,
      onChange: opts.onChange, onTap: opts.onTap, onDrop: opts.onDrop,
      // e937：融合页双击收荔手势回调（宿主挂了才启用单击 280ms/双击判别）。
      onHarvestAt: opts.onHarvestAt,
      // 拖回手牌：宿主视图提供落区矩形查询钩子、拖拽态回调与取消排程回调。
      getDropZoneRect: opts.getDropZoneRect || (opts.dropZoneEl
        ? () => (opts.dropZoneEl.isConnected ? opts.dropZoneEl.getBoundingClientRect() : null) : null),
      onDragStateChange: opts.onDragStateChange,
      onUnschedule: opts.onUnschedule,
      opts,
      pxCompact,
      segstate: {
        segs: E.compactSegments(win.from, win.to, pxCompact),
        win, zoomed: false, zoomCenter: null, animating: false,
      },
      els: new Map(),
      foldBars: [],
    };
    container.innerHTML = '';
    container.className = 'sch-grid-wrap';
    container.dataset.density = 'compact';

    instance.refresh = () => paint(instance);
    instance.clearZoom = (animate) => clearZoom(instance, animate);
    instance.zoomAt = (min, optsZ) => applyZoomAt(instance, min, optsZ || {});
    instance.signal = (kind, message) => liziSignal(instance, kind, message);
    const onBlankPointer = (ev) => {
      if (ev.target.closest('.sch-block') || ev.target.closest('.sch-fold-bar')) return;
      if (instance.segstate.zoomed) clearZoom(instance, true);
    };
    instance.destroy = () => {
      instance.destroyed = true;
      container.removeEventListener('pointerdown', onBlankPointer);
      if (instance._drag) instance._drag.destroy();
      if (instance._hand) instance._hand.destroy();
      instance.segstate.animGen = (instance.segstate.animGen || 0) + 1;
      instance.segstate.tl?.kill();
      clearTimeout(instance.segstate.safetyTimer);
      clearScrollParentRoom(instance);
      if (instance._phaseTimer) { clearInterval(instance._phaseTimer); instance._phaseTimer = null; }
      if (instance._lizi && instance._lizi._signalTimer) clearTimeout(instance._lizi._signalTimer);
    };

    paint(instance);
    setupScene(instance);
    instance._drag = makeDrag(instance);
    // 点击空白（时间轴内非块区）→ 收起放大，回到紧凑总览
    container.addEventListener('pointerdown', onBlankPointer);
    return instance;
  }

  /* ── 渲染：轴 + 车道 + 折叠条 + 块 + 当前时间线 ──────────── */
  function paint(inst) {
    const E = window.SCH_ENGINE;
    const segs = inst.segstate.segs;
    const totalH = Math.max(1, E.segmentsHeight(segs));
    // 容器含上下各 12px 内边距（让首尾刻度不被裁切），故高度 = 内容高 + 24
    inst.container.style.height = (totalH + PAD_Y * 2) + 'px';
    inst.container.dataset.density = inst.segstate.zoomed ? 'zoom' : 'compact';
    ['sch-axis', 'sch-lanes', 'sch-fold-layer', 'sch-now'].forEach((c) => {
      const old = inst.container.querySelector('.' + c);
      if (old) old.remove();
    });
    const grabbed = inst._drag?.activeElement();
    Array.from(inst.container.querySelectorAll('.sch-block')).forEach((el) => { if (el !== grabbed) el.remove(); });
    Array.from(inst.container.querySelectorAll('.sch-empty-hint')).forEach((el) => el.remove());

    buildAxis(inst, segs);
    buildLanes(inst, segs);
    buildFoldBars(inst, segs);
    buildNowLine(inst, segs);

    const laid = E.layoutColumns(inst.blocks.slice());
    const els = [];
    inst.els.clear();
    for (const b of laid) {
      if (grabbed?.dataset.id === String(b.id)) {
        inst.els.set(b.id, grabbed);
        continue;
      }
      const el = blockEl(b, segs);
      inst.container.appendChild(el);
      inst.els.set(b.id, el);
      els.push(el);
    }
    if (!inst.blocks.length && !inst.segstate.zoomed) buildEmptyHint(inst);

    // 入场只播一次，之后重绘直接落定（避免 Jitter）
    if (!inst._paintedOnce) {
      inst._paintedOnce = true;
      E.staggerIn(els, { step: 0.03 });
    }
    publishDebug(inst);
    // 事项36：宿主（收成模块）在重绘后补挂进度/高亮等装饰
    inst.opts?.onPainted?.(inst);
  }

  function publishDebug(inst) {
    // 供验收脚本读取（T1-1 / T1-2 判定用），不参与业务
    window.__SCH_DEBUG = {
      segments: inst.segstate.segs.map((s) => ({ from: s.from, to: s.to, y: s.y, h: s.h, pxPerHour: s.pxPerHour, collapsed: s.collapsed })),
      zoomed: inst.segstate.zoomed,
      height: window.SCH_ENGINE.segmentsHeight(inst.segstate.segs),
    };
  }

  function buildAxis(inst, segs) {
    const E = window.SCH_ENGINE;
    const axis = document.createElement('div');
    axis.className = 'sch-axis';
    const zoomed = inst.segstate.zoomed;
    const lastTo = segs[segs.length - 1].to;
    for (const s of segs) {
      if (s.collapsed) continue;
      const zoom = isZoomDensity(s.pxPerHour);
      // 紧凑档每 2 小时标一次（07/09/…/21），但窗口末尾（24:00）必须明确标出；
      // 放大档每小时标一次
      const stepH = zoom ? 1 : (isCompactDensity(s.pxPerHour) ? AXIS_STEP_MIN / 60 : 1);
      const startH = Math.ceil(s.from / 60);
      const hrs = [];
      for (let h = startH; h * 60 <= s.to; h += stepH) {
        if (h * 60 === s.to && (s.to !== 1440 || h * 60 !== lastTo)) continue;
        hrs.push(h);
      }
      // 窗口末端补一个整点刻度（17h 窗口 07→23 步进 2 停在 21，这里补 24:00）
      if (s.to === lastTo && hrs[hrs.length - 1] * 60 !== s.to) hrs.push(s.to / 60);
      for (const h of hrs) {
        const tick = document.createElement('div');
        tick.className = 'sch-axis-tick';
        tick.textContent = hourLabel(h % 24 === 0 && h > 0 ? 24 : h);
        tick.style.top = E.minToY(h * 60, segs) + 'px';
        // 首尾刻度改为向内对齐，防止被容器上下边缘裁掉半行（24:00 标在 tb-bot 边界上）。
        if (h * 60 === segs[0].from) tick.classList.add('edge-top');
        else if (h * 60 === s.to) tick.classList.add('edge-bot');
        axis.appendChild(tick);
      }
      if (zoomed && zoom) {
        // 放大窗口随指针偏移。刻度仍对齐日历上的整刻，与网格线共用分钟落点。
        for (let m = Math.ceil(s.from / E.SNAP_MIN) * E.SNAP_MIN; m <= s.to; m += E.SNAP_MIN) {
          if (m % 60 === 0 || (m === s.to && s.to !== lastTo)) continue;
          const tk = document.createElement('div');
          tk.className = 'sch-axis-tick sch-tick-minor';
          tk.textContent = E.minToHHMM(m);
          tk.style.top = E.minToY(m, segs) + 'px';
          axis.appendChild(tk);
        }
      }
    }
    axis.style.height = E.segmentsHeight(segs) + 'px';
    inst.container.appendChild(axis);
  }

  function buildLanes(inst, segs) {
    const E = window.SCH_ENGINE;
    const lanes = document.createElement('div');
    lanes.className = 'sch-lanes';
    for (const s of segs) {
      if (s.collapsed) continue;
      const zoomed = isZoomDensity(s.pxPerHour);
      const stepMin = zoomed ? 15 : 60;      // 紧凑档（30–34px/h）下只留整点线，30 分线太密
      const lastSeg = s === segs[segs.length - 1];
      for (let m = Math.ceil(s.from / stepMin) * stepMin; m <= s.to; m += stepMin) {
        // 末段的收尾线（24:00）要画出来，作为整块日程的下边界
        if (m === s.to && !(lastSeg && s.to === 1440)) continue;
        const line = document.createElement('div');
        const hour = m % 60 === 0;
        line.className = 'sch-lane-line' + (hour ? '' : zoomed ? ' minor' : ' half');
        line.style.top = E.minToY(m, segs) + 'px';
        lanes.appendChild(line);
      }
    }
    lanes.style.height = E.segmentsHeight(segs) + 'px';
    inst.container.appendChild(lanes);
  }

  // 折叠条：显示「▲ 05:00–07:00 共 N 项」，点击把放大中心移过去
  // （只在凌晨块把窗口扩出 07:00 之前时出现；默认 07:00–24:00 一整块不产生折叠条）
  function buildFoldBars(inst, segs) {
    inst.foldBars = [];
    if (!inst.segstate.zoomed) return;
    const E = window.SCH_ENGINE;
    const picks = segs.filter((s) => s.collapsed);
    if (!picks.length) return;
    const layer = document.createElement('div');
    layer.className = 'sch-fold-layer';
    for (const s of picks) {
      const n = inst.blocks.filter((b) => b.startMin < s.to && b.startMin + b.durationMin > s.from).length;
      const bar = document.createElement('div');
      bar.className = 'sch-fold-bar';
      bar.dataset.from = s.from;
      bar.dataset.to = s.to;
      bar.style.top = s.y + 'px';
      bar.style.height = s.h + 'px';
      bar.innerHTML = `<span class="sfb-ico">${s.y === 0 ? '▲' : '▼'}</span>
        <span class="sfb-text">${minToHHMM(s.from)}–${minToHHMM(s.to)}</span>
        <span class="sfb-count">共 ${n} 项</span>
        <span class="sfb-hint">点这里展开</span>`;
      bar.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation(); ev.preventDefault();
        applyZoomAt(inst, Math.round((s.from + s.to) / 2), { force: true });
      });
      layer.appendChild(bar);
      inst.foldBars.push(bar);
    }
    inst.container.appendChild(layer);
  }

  function buildNowLine(inst, segs) {
    const now = nowMin();
    const prev = inst.container.querySelector('.sch-now');
    if (prev) prev.remove();
    const y = minToYForNow(inst, now, segs);
    if (y == null) return null;
    const line = document.createElement('div');
    line.className = 'sch-now';
    line.style.top = y + 'px';
    inst.container.appendChild(line);
    return line;
  }
  function minToYForNow(inst, now, segs) {
    const E = window.SCH_ENGINE;
    const win = inst.segstate.win;
    if (now < win.from || now > win.to) return null;
    const hit = segs.find((s) => now >= s.from && now < s.to);
    if (hit && hit.collapsed) return null;      // 折叠条内不画当前时间线，避免误导
    return E.minToY(now, segs);
  }

  function buildEmptyHint(inst) {
    const E = window.SCH_ENGINE;
    const hint = document.createElement('div');
    hint.className = 'sch-empty-hint';
    hint.style.top = (E.minToY(9 * 60, inst.segstate.segs)) + 'px';
    hint.innerHTML = '<span>🃏 拖一张手牌上来</span><span class="seh-sub">停留 1.5 秒自动放大</span>';
    inst.container.appendChild(hint);
  }

  function hOf(block, segs) {
    const E = window.SCH_ENGINE;
    const top = E.minToY(block.startMin, segs);
    const bot = E.minToY(block.startMin + block.durationMin, segs);
    return Math.max(2, bot - top);
  }

  function blockEl(block, segs) {
    const E = window.SCH_ENGINE;
    const segsUse = segs || E.compactSegments(WINDOW.defStart, WINDOW.defEnd, DENSITY.compact);
    const el = document.createElement('div');
    el.className = 'sch-block' + (block.done ? ' done' : '');
    el.dataset.id = block.id;
    el.dataset.st = block.sourceType || 'custom';
    const top = E.minToY(block.startMin, segsUse);
    const height = Math.max(hOf(block, segsUse) - 2, 4);
    el.style.top = top + 'px';
    el.style.height = height + 'px';
    // 紧凑档 15 分钟块只有 9px：改色条态，靠 hover 时间胶囊补全信息
    if (height < 18) el.classList.add('tiny');
    else if (height < 26) el.classList.add('short');
    const cols = block._cols || 1;
    const col = block._col || 0;
    if (cols > 1) {
      el.style.width = `calc((100% - var(--sch-axis-w) - ${(cols - 1) * 6}px) / ${cols})`;
      el.style.left = `calc(var(--sch-axis-w) + ${col} * ((100% - var(--sch-axis-w) - ${(cols - 1) * 6}px) / ${cols} + 6px))`;
    }
    el.dataset.tip = `${minToHHMM(block.startMin)}–${minToHHMM(block.startMin + block.durationMin)} · ${esc(block.title)}`;
    // 短块显示紧凑名，读屏与悬停保留完整名称与时段。
    el.setAttribute('aria-label', `${block.title || '日程'}，${minToHHMM(block.startMin)} 至 ${minToHHMM(block.startMin + block.durationMin)}，${block.durationMin} 分钟`);
    // e937：块内按钮移除后块本体要能被键盘触达（Tab 聚焦，Enter/Space 进已有详情）。
    el.tabIndex = 0;
    const noteText = String(block.note || '').trim();
    if (noteText) el.classList.add('has-note');
    // e937：块内不再放勾选框/对勾/回手牌按钮/详情覆盖热区。
    // 单击进已有详情、双击收荔由 makeDrag 的 tap 手势统一判别；完成/回牌入口全在详情面板。
    const past = block.startMin + block.durationMin <= E.nowMin();
    el.innerHTML = `
      <span class="sb-bar"></span>
      <div class="sb-title">${esc(block.title)}${noteText ? `<span class="sch-b-note-ico" aria-label="有描述">✎</span>` : ''}</div>
      ${noteText && Number(block.durationMin) >= 45 ? `<div class="sch-b-note">${esc(noteText)}</div>` : ''}
      <div class="sb-time">${minToHHMM(block.startMin)}–${minToHHMM(block.startMin + block.durationMin)} · ${block.done ? '已完成' : past ? '时段已过' : ''}</div>
      <div class="sch-handle top" title="调整开始时间"></div>
      <div class="sch-handle bot" title="调整结束时间"></div>`;
    return el;
  }

  /* ── 时间轴内现有块的移动与拉伸 ── */
  function gridY(inst, clientY) {
    const { container } = inst;
    return clientY - container.getBoundingClientRect().top - container.clientTop;
  }

  function makeDrag(inst) {
    const { container } = inst;
    let drag = null;
    let tipEl = null;
    let saving = false;
    // 事项36 e937：融合页双击收荔手势（仅宿主挂了 onHarvestAt 时启用）。
    // 单击延迟 280ms 进已有详情；二击按下时暂停首击计时，判双击成功后取消首击详情。
    // 取消/拖动/拉伸/多指/跨块/切日/卸载都清掉待判手势，防误完成。
    let tap = null; // { block, el, timer, twoDown }
    const TAP_MS = 280;

    function tapCancel() {
      if (!tap) return;
      if (tap.timer) { clearTimeout(tap.timer); tap.timer = null; }
      tap = null;
    }

    function tapHarvest(t) {
      tapCancel();
      const block = inst.blocks.find((b) => b.id === Number(t.el.dataset.id));
      // 已完成与否交给收成模块按最新数据裁决（撤销后 inst.blocks 可能短暂陈旧，
      // 在这里用旧值拦截会让「撤销→立刻再收」被静默吞掉）。
      if (!block || saving) return;
      saving = true;
      try { inst.onHarvestAt?.(block, t.el); } finally { saving = false; }
    }

    function tapOpenDetail(t) {
      tapCancel();
      const block = inst.blocks.find((b) => b.id === Number(t.el.dataset.id));
      if (block) inst.onTap?.(block);
    }

    function onPointerDown(e) {
      if (drag || saving || e.button !== 0 || !e.isPrimary) return;
      const segments = inst.segstate.segs;
      let handle = e.target.closest('.sch-handle');
      if (handle) {
        // 相邻短块的触屏热区可能相交，优先抓离按下位置最近的时间边界。
        const y = gridY(inst, e.clientY);
        const distance = (node) => {
          const block = inst.blocks.find((b) => b.id === Number(node.closest('.sch-block').dataset.id));
          const minute = node.classList.contains('top') ? block.startMin : block.startMin + block.durationMin;
          return Math.abs(y - minToY(minute, segments));
        };
        handle = document.elementsFromPoint(e.clientX, e.clientY)
          .filter((node) => node.matches('.sch-handle') && container.contains(node))
          .sort((a, b) => distance(a) - distance(b))[0] || handle;
      }
      const el = (handle || e.target).closest('.sch-block');
      if (!el) return;
      const block = inst.blocks.find((b) => b.id === Number(el.dataset.id));
      if (!block) return;
      e.preventDefault();
      // 多指：任何第二指针落下即作废待判手势与首击计时。
      // 注意：capture 层 onTapDown 先建 tap，这里绝不能无条件 tapCancel()——
      // 否则首击手势被同一事件的 bubble 相位清掉，单击进详情/双击收荔全部失效。
      if (!e.isPrimary) tapCancel();
      const mode = handle ? (handle.classList.contains('top') ? 'resize-top' : 'resize-bot') : 'move';
      const start = block.startMin;
      const end = start + block.durationMin;
      const edge = mode === 'resize-bot' ? end : start;
      // 放大后的折叠条没有等比例刻度，现有块在抓取的可见时段内调整。
      const visible = segments.find((s) => !s.collapsed && edge >= s.from && edge <= s.to);
      drag = {
        mode, block, el, start, end, edge, segments,
        edgeY: minToY(edge, segments), snapped: edge,
        min: Math.max(visible?.from ?? segments[0].from, mode === 'resize-bot' ? start + MIN_DUR : 0),
        max: Math.min(visible?.to ?? 1440, mode === 'resize-top' ? end - MIN_DUR : mode === 'move' ? 1440 - block.durationMin : 1440),
        pointerId: e.pointerId, pressY: e.clientY, moved: false,
        threshold: e.pointerType === 'touch' ? 8 : 4,
        dropActive: false, dropHit: false,
      };
      // 先结束可能仍在播放的布局动画。重绘保留抓取节点与当前指针。
      if (inst.segstate.animating) inst.segstate.tl?.progress(1);
      try { el.setPointerCapture(e.pointerId); } catch (_) { /* document 监听仍能收尾 */ }
      el.addEventListener('lostpointercapture', cancelDrag);
      document.addEventListener('pointermove', onPointerMove);
      document.addEventListener('pointerup', onPointerUp);
      document.addEventListener('pointercancel', cancelDrag);
      document.addEventListener('keydown', onKeyDown);
    }

    /* 单击/双击判别（仅融合页）：
       首击抬起后 280ms 内无二击 → 进已有详情；二击按下暂停首击计时，抬起仍在同块 → 双击收荔。
       拖动/拉伸（位移超阈值）、取消、多指、跨块、切日、卸载都清掉待判手势。
       键盘 Enter/Space 保留详情入口，不进双击判别。 */
    function onTapDown(e) {
      if (!e.isPrimary) { tapCancel(); return; }   // 多指：第二指针作废待判手势
      if (e.button !== 0 || !inst.onHarvestAt) return;
      if (e.target.closest('.sch-handle, .sch-fold-bar')) return;
      const el = e.target.closest('.sch-block');
      if (!el || !container.contains(el)) { tapCancel(); return; }
      if (tap) {
        if (el === tap.el && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= 12 && tap.timer) {
          clearTimeout(tap.timer);
          tap.timer = null;
          tap.twoDown = true;   // 二击按下：暂停首击计时
          return;
        }
        tapCancel();            // 跨块或远离：待判手势作废
        return;
      }
      const block = inst.blocks.find((b) => b.id === Number(el.dataset.id));
      if (!block) return;
      tap = { block, el, x: e.clientX, y: e.clientY, twoDown: false, timer: null };
    }

    function onTapMove(e) {
      // 拖动/拉伸取消：拖拽本体在位移超阈值时清手势（onPointerMove），
      // 这里只拦 capture 层超出 12px 的滚动/甩动，避免未超阈值的小抖动把单击误判成位移。
      if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 12) tapCancel();
    }

    function onTapUp(e) {
      if (!tap) return;
      if (tap.twoDown) {
        if (e.target.closest('.sch-block') === tap.el && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= 12) {
          tapHarvest(tap);      // 双击收荔
        } else tapCancel();     // 二击拖走/跨块：整个手势作废，不误完成
        return;
      }
      // 首击抬起（未拖动）：此刻才启动 280ms 等二击计时，到点进已有详情。
      // bubble 层 onPointerUp 已在 capture 之前跑完 finishDrag（未拖动时不清 tap）。
      if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= 12 && !tap.timer) {
        tap.timer = setTimeout(() => {
          if (tap && !tap.twoDown) tapOpenDetail(tap);
        }, TAP_MS);
      }
    }

    function onTapKey(e) {
      if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
      const el = e.target.closest('.sch-block');
      if (!el || !container.contains(el)) return;
      e.preventDefault();
      tapCancel();
      const block = inst.blocks.find((b) => b.id === Number(el.dataset.id));
      if (block) inst.onTap?.(block);
    }

    function slot(d, edge) {
      if (d.mode === 'move') return { startMin: edge, durationMin: d.end - d.start };
      if (d.mode === 'resize-top') return { startMin: edge, durationMin: d.end - edge };
      return { startMin: d.start, durationMin: edge - d.start };
    }

    function onKeyDown(e) {
      if (e.key === 'Escape') cancelDrag();
    }

    // 指针是否命中「移回手牌」落区（4px 容差，便于手指命中）
    function hitDropZone(e) {
      if (!inst.getDropZoneRect) return false;
      const rect = inst.getDropZoneRect();
      if (!rect || !rect.width || !rect.height) return false;
      const pad = 4;
      return e.clientX >= rect.left - pad && e.clientX <= rect.right + pad
        && e.clientY >= rect.top - pad && e.clientY <= rect.bottom + pad;
    }

    function updateDropZone(d, e) {
      if (d.mode !== 'move' || !canReturnToHand(d.block)) {
        // 不可退回的块（custom / fixed）：不激活落区
        if (d.dropActive) {
          d.dropActive = false; d.dropHit = false;
          d.el.classList.remove('is-returning');
          inst.onDragStateChange?.({ active: false, hit: false });
        }
        return;
      }
      if (!d.dropActive) {
        d.dropActive = true;
        inst.onDragStateChange?.({ active: true, hit: false });
      }
      const hit = hitDropZone(e);
      if (hit !== d.dropHit) {
        d.dropHit = hit;
        d.el.classList.toggle('is-returning', hit);
        inst.onDragStateChange?.({ active: true, hit });
      }
    }

    function onPointerMove(e) {
      const d = drag;
      if (!d || d.pointerId !== e.pointerId) return;
      // 拖动/拉伸一旦确认（超阈值）：待判手势作废，不触发完成。
      const delta = e.clientY - d.pressY;
      if (!d.moved) {
        if (Math.abs(delta) < d.threshold) return;
        d.moved = true;
        tapCancel();
        d.el.classList.add('dragging');
        container.classList.add('is-dragging');
      }
      const clamp = (value) => Math.max(d.min, Math.min(d.max, value));
      // 始终使用按下时的边界/抓取偏移，视觉跟随原始位移，吸附仅用于预览和保存。
      const raw = clamp(yToMin(d.edgeY + delta, d.segments));
      const nearest = clamp(snapMin(raw));
      // 两个候选刻度的中点两侧留 2 分钟回差，避免手抖让预览来回换档。
      if (raw === d.min || raw === d.max) d.snapped = raw;
      else if (Math.abs(raw - d.snapped) - Math.abs(raw - nearest) >= 4) d.snapped = nearest;
      const visual = slot(d, raw);
      d.el.style.top = minToY(visual.startMin, d.segments) + 'px';
      d.el.style.height = Math.max(hOf(visual, d.segments) - 2, 4) + 'px';
      const { startMin, durationMin } = slot(d, d.snapped);
      const label = `${minToHHMM(startMin)}–${minToHHMM(startMin + durationMin)}`;
      d.el.querySelector('.sb-time').textContent = label;
      inst._pointer = { x: e.clientX, y: e.clientY };
      showTip(e, d.mode === 'move' ? label : `${label} · ${durationMin}′`);
      showPreview(inst, startMin, durationMin, d.block.id);
      // 移动模式下实时命中「移回手牌」落区（拉伸模式绝不触发）
      updateDropZone(d, e);
    }

    function finishDrag() {
      const d = drag;
      drag = null;
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointercancel', cancelDrag);
      document.removeEventListener('keydown', onKeyDown);
      d.el.removeEventListener('lostpointercapture', cancelDrag);
      try { d.el.releasePointerCapture(d.pointerId); } catch (_) { /* 指针已结束 */ }
      d.el.classList.remove('dragging');
      d.el.classList.remove('is-returning');
      container.classList.remove('is-dragging');
      hideTip();
      if (d.moved) hidePreview();
      if (d.dropActive) {
        d.dropActive = false; d.dropHit = false;
        inst.onDragStateChange?.({ active: false, hit: false });
      }
      return d;
    }

    function cancelDrag(e) {
      if (!drag || (e && drag.pointerId !== e.pointerId)) return;
      const d = finishDrag();
      if (d.moved && !inst.destroyed) paint(inst);
    }

    function onPointerUp(e) {
      if (!drag || drag.pointerId !== e.pointerId) return;
      // 触屏的最后一次位移有时只出现在 pointerup。
      onPointerMove(e);
      const dropHit = drag.dropHit && drag.mode === 'move';
      const d = finishDrag();
      const { startMin, durationMin } = slot(d, d.snapped);
      if (window.__SCH_DEBUG_ON) {
        window.__SCH_LAST_DRAG = { mode: d.mode, moved: d.moved, origStart: d.start,
          newStart: startMin, origDur: d.end - d.start, newDur: durationMin, droppedToHand: dropHit };
      }
      if (!d.moved) {
        // e937：未拖动的快速抬起交给 tap 手势（capture 层）做 280ms/双击判别，这里不再取消。
        return;
      }
      // 命中明确落区 → 移回手牌 / 取消排程（松手在普通外部区域走下方复原分支）
      if (dropHit) { void unschedule(d.block); return; }
      if (!hitAxis(inst, e)) { paint(inst); return; }
      const patch = {};
      if (startMin !== d.start) patch.start_min = startMin;
      if (durationMin !== d.end - d.start) patch.duration_min = durationMin;
      if (!Object.keys(patch).length) { paint(inst); return; }
      patch.revision = d.block.revision;
      d.el.style.top = minToY(startMin, d.segments) + 'px';
      d.el.style.height = Math.max(hOf({ startMin, durationMin }, d.segments) - 2, 4) + 'px';
      void commit(d.block, patch);
    }

    async function commit(block, patch) {
      saving = true;
      try {
        const updated = await inst.api.updateBlock(block.id, patch);
        if (inst.destroyed) return;
        Object.assign(block, updated.block || updated);
        paint(inst);
        dust(window.innerWidth / 2, window.innerHeight / 2, { count: 6 });
        await inst.onChange?.('success', '挪好啦');
      } catch (err) {
        if (!inst.destroyed) {
          paint(inst);
          await inst.onChange?.('conflict', err.message || '保存失败');
        }
      } finally {
        saving = false;
      }
    }

    /* 移回手牌：宿主 onUnschedule 负责请求/刷新/toast，返回 true 表示成功。
       失败返回 false 或抛错时，立即 paint() 复原到原位置，绝不残留拖动位移。 */
    async function unschedule(block) {
      saving = true;
      try {
        const ok = inst.onUnschedule ? await inst.onUnschedule(block) : false;
        if (!inst.destroyed && ok !== true) paint(inst);
      } catch (err) {
        if (!inst.destroyed) {
          paint(inst);
          await inst.onChange?.('conflict', (err && err.message) || '移回手牌失败');
        }
      } finally {
        saving = false;
      }
    }

    function showTip(e, text) {
      if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'sch-resize-tip'; document.body.appendChild(tipEl); }
      tipEl.textContent = text;
      tipEl.style.left = Math.min(window.innerWidth - 150, e.clientX + 12) + 'px';
      tipEl.style.top = (e.clientY - 26) + 'px';
    }
    function hideTip() { if (tipEl) { tipEl.remove(); tipEl = null; } }

    // 事项36 融合页手势监听：capture 下 pointerdown（先于拖拽），down/move/up 判单击双击。
    // 卸载时一并移除并清掉待判手势。
    container.addEventListener('pointerdown', onTapDown, true);
    container.addEventListener('pointermove', onTapMove, true);
    container.addEventListener('pointerup', onTapUp, true);
    container.addEventListener('pointercancel', tapCancel, true);
    container.addEventListener('keydown', onTapKey, true);

    container.addEventListener('pointerdown', onPointerDown);
    return {
      activeElement: () => drag?.el,
      destroy() {
        tapCancel();
        cancelDrag();
        container.removeEventListener('pointerdown', onTapDown, true);
        container.removeEventListener('pointermove', onTapMove, true);
        container.removeEventListener('pointerup', onTapUp, true);
        container.removeEventListener('pointercancel', tapCancel, true);
        container.removeEventListener('keydown', onTapKey, true);
        container.removeEventListener('pointerdown', onPointerDown);
      },
    };
  }

  /* ── Dwell 计时器：1.5 秒停留（位移 > 12px 重置） ─────────── */
  function makeDwell(inst, onFire) {
    let timer = null;
    let lastX = 0; let lastY = 0;
    let armedAt = 0;
    function cancel() {
      if (timer) { clearTimeout(timer); timer = null; }
      armedAt = 0;
    }
    function schedule(clientY, clientX) {
      if (inst.segstate.zoomed && inst.segstate.zoomCenter != null) {
        // 已放大：跟随指针平滑平移放大视野（不重复计时）
        keepZoomUnderPointer(inst, clientY, clientX);
        return;
      }
      if (reducedMotion()) return; // 减弱动效：不做停留放大
      if (armedAt && Math.hypot(clientX - lastX, clientY - lastY) > ZOOM.dwellResetPx) {
        cancel();                  // 手在动 → 视为路过，重新计时
      }
      lastX = clientX; lastY = clientY;
      if (timer) return;
      armedAt = Date.now();
      timer = setTimeout(() => {
        timer = null;
        if (!inst.container.isConnected || inst.segstate.zoomed) return;
        const E2 = window.SCH_ENGINE;
        const segs = inst.segstate.segs;
        const y = gridY(inst, clientY);
        const anchorMin = E2.yToMin(y, segs);
        if (anchorMin == null) return;                    // 在折叠条上：不放大
        // 锚点：指针分钟 + 指针当前屏幕位置；放大后必须回到同一屏幕 y
        applyZoomAt(inst, anchorMin, { anchorMin, anchorClientY: clientY });
        if (onFire) onFire(anchorMin);
      }, ZOOM.dwellMs);
    }
    return { schedule, cancel };
  }

  /* ⭐ 放大：生成四段 + 锚点补偿（指针下的时间点零漂移） */
  function applyZoomAt(inst, centerMin, slot) {
    if (inst._drag?.activeElement()) return;
    const E = window.SCH_ENGINE;
    const segs0 = inst.segstate.segs;
    const win = inst.segstate.win;
    const sp = inst.scrollParent;
    const slotUse = slot || {};
    const anchorMin = slotUse.anchorMin ?? centerMin;
    const anchorClientY = slotUse.anchorClientY ??
      inst.container.getBoundingClientRect().top + inst.container.clientTop + E.minToY(anchorMin, segs0);
    scrollParentRoom(inst, ZOOM.foldPad);
    // 2. 生成新分段
    const next = E.buildZoomSegments(centerMin, win);
    const focus = next.filter((s) => !s.collapsed)[0];
    if (!focus) return;
    inst.segstate.zoomed = true;
    inst.segstate.zoomCenter = centerMin;
    // 对齐新刻度的屏幕坐标，滚动父容器的偏移只计算一次。
    const align = () => {
      if (!sp) return;
      inst.container.style.minHeight = Math.round(E.segmentsHeight(next) + PAD_Y * 2) + 'px';
      const screenY = inst.container.getBoundingClientRect().top + inst.container.clientTop + E.minToY(anchorMin, next);
      sp.scrollTop += screenY - anchorClientY;
    };
    align();                       // 先对齐一次，动画起点就是正确位置
    animateSegments(inst, next, ZOOM.inMs, 'power2.out', () => {
      align();                     // 动画结束再对齐一次，消除任何累计误差
      announce(`时间轴已放大 ${minToHHMM(focus.from)}–${minToHHMM(focus.to)}`);
    });
  }

  /* 给滚动容器预留上下余量（临时加高内容），否则 anchor 贴顶/贴底时 scrollTop 会被夹住，
     导致「放大后指针下的时间点被顶走」。回缩时由 clearZoom 清掉。 */
  function scrollParentRoom(inst, room) {
    const sp = inst.scrollParent;
    if (!sp) return;
    const host = inst.container.parentElement;
    if (host && host !== sp) {
      host.style.paddingTop = room + 'px';
      host.style.paddingBottom = room + 'px';
      host.dataset.zoomRoom = '1';
    } else {
      inst.container.style.marginTop = room + 'px';
      inst.container.style.marginBottom = room + 'px';
      inst.container.dataset.zoomRoom = '1';
    }
  }
  function clearScrollParentRoom(inst) {
    const sp = inst.scrollParent;
    if (!sp) return;
    const host = inst.container.parentElement;
    const target = host && host !== sp ? host : inst.container;
    if (target.dataset.zoomRoom) {
      target.style.paddingTop = '';
      target.style.paddingBottom = '';
      target.style.marginTop = '';
      target.style.marginBottom = '';
      delete target.dataset.zoomRoom;
    }
  }

  /* 已放大时跟随指针：把放大窗口平滑移到指针所在 ±2h（视野不卡死） */
  function keepZoomUnderPointer(inst, clientY, clientX) {
    const E = window.SCH_ENGINE;
    const segs = inst.segstate.segs;
    const r = inst.container.getBoundingClientRect();
    if (clientX != null && clientX < r.left + 52) return;
    if (clientY < r.top || clientY > r.bottom) return;
    const y = gridY(inst, clientY);
    const seg = segs.find((s) => y >= s.y && y < s.y + s.h);
    if (!seg || seg.collapsed) return;              // 指针在折叠条上：不动
    const min = E.yToMin(y, segs);
    if (min == null) return;
    const center = inst.segstate.zoomCenter;
    if (center == null) return;
    if (Math.abs(min - center) > 30) {              // 移出 30 分钟才平移，避免抖动
      const next = E.buildZoomSegments(min, inst.segstate.win);
      inst.segstate.zoomCenter = min;
      animateSegments(inst, next, 120, 'sine.out');
    }
  }

  /* 放大态在滚到边缘后继续「往外拖」：平移放大视野 */
  function shiftZoom(inst, deltaMin) {
    const E = window.SCH_ENGINE;
    const center = inst.segstate.zoomCenter;
    if (center == null) return;
    const win = inst.segstate.win;
    const nc = Math.max(win.from + ZOOM.halfSpan, Math.min(win.to - ZOOM.halfSpan, center + deltaMin));
    if (nc === center) return;
    inst.segstate.zoomCenter = nc;
    animateSegments(inst, E.buildZoomSegments(nc, win), 140, 'sine.out');
  }

  /* 收起放大 → 紧凑总览（180ms） */
  function clearZoom(inst, animate) {
    if (!inst.segstate.zoomed || inst._drag?.activeElement()) return;
    const E = window.SCH_ENGINE;
    const win = inst.segstate.win;
    const next = E.compactSegments(win.from, win.to, inst.pxCompact || DENSITY.compact);
    inst.segstate.zoomed = false;
    inst.segstate.zoomCenter = null;
    inst.container.style.paddingTop = '';
    inst.container.style.minHeight = '';
    clearScrollParentRoom(inst);
    animateSegments(inst, next, animate === false ? 0 : ZOOM.outMs, 'power2.in');
    announce('时间轴已回到总览');
  }

  /* 段切换补间：逐块补 top/height（不用 scaleY，避免像素字变形）。
     ⚠ 动画被打断时（同一实例连点、或页面被重绘）GSAP 的 onComplete 可能不触发，
     导致 animating 永远为 true、后续所有补间退化成瞬间跳变（表现为「放大卡在半路」）。
     这里用「代次令牌 + 超时长兜底」保证状态一定复位。 */
  function animateSegments(inst, nextSegs, ms, ease, done) {
    const E = window.SCH_ENGINE;
    if (inst.segstate.tl && inst.segstate.tl.kill) {
      try { inst.segstate.tl.kill(); } catch (_) { /* ignore */ }
    }
    if (inst.segstate.safetyTimer) { clearTimeout(inst.segstate.safetyTimer); inst.segstate.safetyTimer = null; }
    const gen = (inst.segstate.animGen = (inst.segstate.animGen || 0) + 1);
    const useAnim = ms > 0 && !reducedMotion() && window.gsap;
    const finish = () => {
      // 只有最新一次动画有权收尾；旧动画的收尾全部丢弃
      if (inst.segstate.animGen !== gen) return;
      inst.segstate.animating = false;
      inst.segstate.tl = null;
      if (inst.segstate.safetyTimer) { clearTimeout(inst.segstate.safetyTimer); inst.segstate.safetyTimer = null; }
      paint(inst);
      if (done) done();
    };
    inst.segstate.animating = true;
    if (!useAnim) {
      inst.segstate.segs = nextSegs;
      finish();
      return;
    }
    // 1. 先按新几何重排所有非块元素（轴/车道/折叠条），块用 GSAP 补间
    inst.segstate.segs = nextSegs;
    Array.from(inst.container.querySelectorAll('.sch-axis, .sch-lanes, .sch-fold-layer, .sch-now, .sch-empty-hint')).forEach((el) => el.remove());
    buildAxis(inst, nextSegs);
    buildLanes(inst, nextSegs);
    buildFoldBars(inst, nextSegs);
    buildNowLine(inst, nextSegs);
    const tl = window.gsap.timeline({ onComplete: finish });
    inst.segstate.tl = tl;
    inst.blocks.forEach((b) => {
      const el = inst.els.get(b.id);
      if (!el) return;
      const top = E.minToY(b.startMin, nextSegs);
      const h = Math.max(hOf(b, nextSegs) - 2, 4);
      tl.to(el, { top, height: h, duration: ms / 1000, ease }, 0);
    });
    const folds = inst.container.querySelectorAll('.sch-fold-bar');
    if (folds.length) tl.fromTo(folds, { autoAlpha: 0, y: -6 }, { autoAlpha: 1, y: 0, duration: 0.18, stagger: 0.04 }, 0.04);
    const minors = inst.container.querySelectorAll('.sch-tick-minor');
    if (minors.length) tl.fromTo(minors, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.12, stagger: 0.012 }, 0.08);
    // 超时长兜底：即便 onComplete 丢失也一定收尾
    inst.segstate.safetyTimer = setTimeout(finish, ms + 400);
  }

  // 屏幕阅读器播报
  function announce(text) {
    let live = document.getElementById('schLive');
    if (!live) { live = document.createElement('div'); live.id = 'schLive'; live.className = 'sr-only'; live.setAttribute('aria-live', 'polite'); document.body.appendChild(live); }
    live.textContent = text;
  }

  /* ═══════════════════════════════════════════════════════════════
     手牌 → 时间轴 真跨区拖拽（Pointer Events）
     用法：SCH_TIMELINE.makeHandDrag({ handRoot, timeline, durationOf, getTitle, isBlocked })
     timeline = mount() 返回的实例
     ═══════════════════════════════════════════════════════════════ */
  function makeHandDrag(ctx) {
    const handRoot = ctx.handRoot;
    const inst = ctx.timeline;
    if (!handRoot || !inst) return { destroy() { } };
    let g = null;      // { card, id, ghost, startX, startY, armed, dwell, scrollRAF }
    let suppressClickUntil = 0;

    function onClickCapture(e) {
      if (e.detail && performance.now() < suppressClickUntil && e.target.closest('.sch-pool-card')) {
        e.preventDefault();
        e.stopPropagation();
      }
    }

    function onDown(e) {
      if (g || (e.button != null && e.button !== 0)) return;
      if (e.target.closest('[data-hv-act]')) return;
      const card = e.target.closest('.sch-pool-card');
      if (!card) return;
      if (inst.segstate.zoomed) {
        // 选中/拖起另一张卡 → 平滑回缩到紧凑总览（老板规则 3）
        clearZoom(inst, true);
      }
      handRoot.querySelectorAll('.sch-pool-card.is-selected').forEach((c) => c.classList.remove('is-selected'));
      card.classList.add('is-selected');
      g = {
        card, id: Number(card.dataset.id), pointerId: e.pointerId,
        startX: e.clientX, startY: e.clientY, armed: false,
        ghost: null, dwell: makeDwell(inst),
      };
      // 不 preventDefault：让浏览器仍可判定 click（无障碍快排兜底）
      document.addEventListener('pointermove', onMove, { passive: false });
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onUp);
    }

    function onMove(e) {
      if (!g || g.pointerId !== e.pointerId) return;
      const dx = e.clientX - g.startX; const dy = e.clientY - g.startY;
      if (!g.armed) {
        if (Math.hypot(dx, dy) < DRAG_ARM_PX) return;
        g.armed = true;
        g.ghost = makeGhost(g.card);
        g.card.classList.add('is-dragging-src');
        document.body.classList.add('sch-dragging');
        e.preventDefault();
      }
      moveGhost(g.ghost, e.clientX, e.clientY);
      inst._pointer = { x: e.clientX, y: e.clientY };
      liziLook(inst, e.clientX, e.clientY);
      const inside = hitAxis(inst, e);
      if (inside) {
        const segs = inst.segstate.segs;
        const y = gridY(inst, e.clientY);
        // 新增落位必须严格：落在折叠条上 = 不可落位（返回 null）
        const rawMin = window.SCH_ENGINE.strictToMin(y, segs);
        showPreview(inst, rawMin, ctx.durationOf ? ctx.durationOf(g.id) : 30);
        g.dwell.schedule(e.clientY, e.clientX);
        edgeScrollHand(e);
      } else {
        hidePreview();
        g.dwell.cancel();
        if (g.scrollRAF) {
          cancelAnimationFrame(g.scrollRAF);
          g.scrollRAF = null;
        }
      }
    }

    function onUp(e) {
      if (!g || g.pointerId !== e.pointerId) return;
      const cur = g; g = null;
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
      cur.dwell.cancel();
      if (cur.scrollRAF) cancelAnimationFrame(cur.scrollRAF);
      hidePreview();
      document.body.classList.remove('sch-dragging');
      cur.card.classList.remove('is-dragging-src');
      if (!cur.armed) { if (cur.ghost) removeGhost(cur.ghost); return; }  // 未起拖 → click 走快排
      suppressClickUntil = performance.now() + 350;
      const rawMin = e.type === 'pointerup' && hitAxis(inst, e)
        ? strictToMin(gridY(inst, e.clientY), inst.segstate.segs) : null;
      if (rawMin == null) {
        // 拖到轴外 / 落在折叠条 → 幽灵卡飞回，不创建块
        flyBack(cur.ghost, cur.card);
        return;
      }
      const dur = ctx.durationOf ? ctx.durationOf(cur.id) : 30;
      const start = fitStart(rawMin, dur);
      removeGhost(cur.ghost);
      if (ctx.onDrop) void ctx.onDrop(cur.id, start, dur);
      // 松手保持放大（不 clearZoom），方便紧接着调时长
    }

    function edgeScrollHand(e) {
      if (!g) return;
      const sp = inst.scrollParent;
      if (!sp) return;
      const r = sp.getBoundingClientRect();
      let dir = 0;
      if (e.clientY < r.top + EDGE_SCROLL_ZONE) dir = -1;
      else if (e.clientY > r.bottom - EDGE_SCROLL_ZONE) dir = 1;
      if (!dir) { if (g.scrollRAF) { cancelAnimationFrame(g.scrollRAF); g.scrollRAF = null; } return; }
      if (g.scrollRAF) return;
      const step = () => {
        if (!g) return;
        const maxScroll = Math.max(0, sp.scrollHeight - sp.clientHeight);
        if (dir > 0) {
          if (sp.scrollTop >= maxScroll - 0.5) {
            if (inst.segstate.zoomed) shiftZoom(inst, +SNAP_MIN);
            else { g.scrollRAF = null; return; }
          } else sp.scrollTop = Math.min(maxScroll, sp.scrollTop + EDGE_SCROLL_SPEED);
        } else {
          if (sp.scrollTop <= 0.5) {
            if (inst.segstate.zoomed) shiftZoom(inst, -SNAP_MIN);
            else { g.scrollRAF = null; return; }
          } else sp.scrollTop = Math.max(0, sp.scrollTop - EDGE_SCROLL_SPEED);
        }
        if (g) g.scrollRAF = requestAnimationFrame(step);
      };
      g.scrollRAF = requestAnimationFrame(step);
    }

    handRoot.addEventListener('pointerdown', onDown);
    handRoot.addEventListener('click', onClickCapture, true);
    return {
      destroy() {
        handRoot.removeEventListener('pointerdown', onDown);
        handRoot.removeEventListener('click', onClickCapture, true);
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onUp);
        if (g) {
          g.dwell.cancel();
          cancelAnimationFrame(g.scrollRAF);
          if (g.ghost) removeGhost(g.ghost);
          g.card.classList.remove('is-dragging-src');
          document.body.classList.remove('sch-dragging');
          g = null;
        }
        hidePreview();
      },
    };
  }

  function hitAxis(inst, e) {
    const r = inst.container.getBoundingClientRect();
    const visible = inst.scrollParent?.getBoundingClientRect() || r;
    if (e.clientX < r.left || e.clientX > r.right) return false;
    if (e.clientY < Math.max(r.top, visible.top) || e.clientY > Math.min(r.bottom, visible.bottom)) return false;
    const axisW = parseFloat(getComputedStyle(inst.container).getPropertyValue('--sch-axis-w')) || 46;
    return e.clientX - r.left >= axisW + 2;
  }

  function makeGhost(card) {
    const r = card.getBoundingClientRect();
    const el = card.cloneNode(true);
    el.className = 'sch-pool-card sch-ghost';
    el.style.width = r.width + 'px';
    el.style.height = r.height + 'px';
    document.body.appendChild(el);
    moveGhost(el, r.left + r.width / 2, r.top + r.height / 2);
    return el;
  }
  function moveGhost(el, x, y) {
    if (!el) return;
    el.style.left = (x - el.offsetWidth / 2) + 'px';
    el.style.top = (y - el.offsetHeight / 2) + 'px';
  }
  function removeGhost(el) { if (el && el.parentNode) el.parentNode.removeChild(el); }
  function flyBack(ghost, card) {
    if (!ghost) return;
    const r = card.getBoundingClientRect();
    if (window.gsap && !reducedMotion()) {
      window.gsap.to(ghost, {
        left: r.left + r.width / 2, top: r.top + r.height / 2, scale: 0.6, opacity: 0,
        duration: 0.18, ease: 'power2.in', onComplete: () => removeGhost(ghost),
      });
    } else removeGhost(ghost);
  }

  /* 落点预览：与真实块同一套 minToY 映射，绝不出现「预览在这、块在那」 */
  function fitStart(rawMin, duration) {
    return Math.max(0, Math.min(1440 - duration, snapMin(rawMin)));
  }

  function showPreview(inst, rawMin, durMin, ignoreId) {
    if (rawMin == null) { hidePreview(); return; }
    const E = window.SCH_ENGINE;
    const start = ignoreId == null ? fitStart(rawMin, durMin) : rawMin;
    if (!previewEl || !previewEl.isConnected) {
      previewEl = document.createElement('div');
      previewEl.className = 'sch-snap-preview';
      inst.container.appendChild(previewEl);
    }
    const top = E.minToY(start, inst.segstate.segs);
    const bot = E.minToY(start + durMin, inst.segstate.segs);
    previewEl.style.top = top + 'px';
    previewEl.style.height = Math.max(bot - top, 4) + 'px';
    previewEl.dataset.label = minToHHMM(start) + '–' + minToHHMM(start + durMin);
    const clash = previewClash(inst, start, durMin, ignoreId);
    previewEl.classList.toggle('is-conflict', clash);
    if (inst._lizi) {
      inst._lizi.classList.toggle('is-preview-conflict', clash);
      const bubble = inst._lizi.querySelector('.lz-bubble');
      if (bubble && clash) bubble.textContent = '时段重叠';
      if (bubble && !clash && !inst._lizi.classList.contains('is-success')) bubble.textContent = '';
      if (inst._pointer) liziLook(inst, inst._pointer.x, inst._pointer.y);
    }
  }
  function hidePreview() {
    if (previewEl) { previewEl.remove(); previewEl = null; }
    const marked = document.querySelector('.sch-lizi.is-preview-conflict');
    if (marked) {
      marked.classList.remove('is-preview-conflict');
      const bubble = marked.querySelector('.lz-bubble');
      if (bubble && !marked.classList.contains('is-conflict')) bubble.textContent = '';
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     沿途灯火：昼夜场景 + 荔子陪看（纯视觉，不碰排程业务与积分）
     像素细节只落在边缘留白；减弱动效 / 触屏由 CSS 降级。
     ═══════════════════════════════════════════════════════════════ */
  function phaseOf() {
    const h = Math.floor(nowMin() / 60);
    if (h >= 5 && h < 8) return 'dawn';    // 晨雾青绿
    if (h >= 8 && h < 17) return 'day';    // 白昼天蓝
    if (h >= 17 && h < 20) return 'dusk';  // 暮霞杏粉
    return 'night';                        // 夜晚靛青暖灯
  }

  function setupScene(inst) {
    const box = inst.container;
    box.dataset.phase = phaseOf();
    const host = inst.opts.liziHost || box;
    let lizi = host.querySelector('.sch-lizi');
    if (!lizi) {
      lizi = document.createElement('div');
      lizi.className = 'sch-lizi';
      lizi.setAttribute('aria-hidden', 'true');
      // 原创 16×16 像素荔子：叶子 / 果身 / 奶油高光 / 会看向落点的眼睛
      lizi.innerHTML = `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
        <rect x="7" y="0" width="4" height="1" fill="#3F7A34"/>
        <rect x="4" y="2" width="8" height="12" fill="#4E3220"/>
        <rect x="5" y="3" width="6" height="10" fill="#E2605A"/>
        <rect x="5" y="3" width="2" height="1" fill="#FFF6DC"/>
        <rect x="9" y="11" width="2" height="1" fill="#A83531"/>
        <g class="lz-eyes"><rect x="6" y="7" width="1" height="2" fill="#4E3220"/>
        <rect x="9" y="7" width="1" height="2" fill="#4E3220"/></g></svg>
        <span class="lz-bubble"></span>`;
      host.appendChild(lizi);
    }
    inst._lizi = lizi;
    if (!inst._phaseTimer) {
      inst._phaseTimer = setInterval(() => {
        if (!box.isConnected) { clearInterval(inst._phaseTimer); inst._phaseTimer = null; return; }
        const next = phaseOf();
        if (box.dataset.phase !== next) box.dataset.phase = next;
      }, 60000);
    }
  }

  function liziLook(inst, clientX, clientY) {
    const lizi = inst && inst._lizi;
    if (!lizi || reducedMotion() || clientX == null || clientY == null) return;
    const r = lizi.getBoundingClientRect();
    if (!r.width) return;
    const dx = clientX - (r.left + r.width / 2);
    const dy = clientY - (r.top + r.height / 2);
    const len = Math.max(1, Math.hypot(dx, dy));
    lizi.style.setProperty('--lz-x', Math.round(dx / len * 1.5) + 'px');
    lizi.style.setProperty('--lz-y', Math.round(dy / len * 1.5) + 'px');
  }

  function liziSignal(inst, kind, text) {
    const lizi = inst && inst._lizi;
    if (!lizi) return;
    lizi.classList.remove('is-conflict', 'is-success');
    void lizi.offsetWidth;               // 连续同类信号也能重播微光
    lizi.classList.add(kind === 'conflict' ? 'is-conflict' : 'is-success');
    const bubble = lizi.querySelector('.lz-bubble');
    if (bubble) bubble.textContent = text || (kind === 'conflict' ? '时段重叠' : '放好啦');
    clearTimeout(lizi._signalTimer);
    lizi._signalTimer = setTimeout(() => {
      lizi.classList.remove('is-conflict', 'is-success');
      lizi._signalTimer = null;
    }, 1100);
  }

  function previewClash(inst, start, durMin, ignoreId) {
    return (inst.blocks || []).some((b) => b.id !== ignoreId && start < b.startMin + b.durationMin && start + durMin > b.startMin);
  }

  window.SCH_TIMELINE = {
    mount, makeDrag, makeHandDrag, blockEl, buildAxis, buildLanes, buildNowLine,
    applyZoomAt, clearZoom, makeDwell,
  };
})();
