/* ═══════════════════════════════════════════════════════════════
   schedule-rpg-ui.js · Tab2「目标」两层架构共用的像素 RPG 视觉层
   第一层：星露谷 / 冒险者公会公告板风的四区总览板（木棕像素框 + 羊皮纸底 +
          边角铆钉 + 悬赏纸条卡 + steps(10) 像素进度条 + 像素彩旗统计条）
   第二层：全屏子页面骨架（顶部「← 返回总览」像素按钮）
   约定：零依赖、零构建链，手机端与桌面工作台共用同一份 HTML 片段，
        样式统一写在 public/css/schedule-rpg.css，避免两端各写一套。
   红线：本文件只渲染与发请求，绝不写 point_ledger；「通过验收」永远不会出现在这里。
   ═══════════════════════════════════════════════════════════════ */
(() => {
  'use strict';

  const E = () => window.SCH_ENGINE;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  /* ── 一、四区元信息（图标 / 副标题 / 提示 / 空态文案） ───────── */
  const ZONES = {
    commission: { key: 'commission', title: '自由委托', ico: 'edit', board: '公告板贴条',
      hint: '随时能做的杂事，不绑死今天', note: '打勾只标记完成 · 不计积分', addLabel: '贴一张' },
    daily: { key: 'daily', title: '每日修行', ico: 'flame', board: '日常修炼',
      hint: '每天要练的功课，窗口内打卡得分', note: '积分只来自打卡', addLabel: '新修行' },
    bounty: { key: 'bounty', title: '阶段悬赏', ico: 'target', board: '限时赏金',
      hint: '阶段成果，达成后请对方验收入账', note: '只能提交验收 · 由对方判定', addLabel: '挂悬赏' },
    mainline: { key: 'mainline', title: '长期主线', ico: 'flag', board: '主线任务',
      hint: '长远方向，用小目标一步步推进', note: '只读进度 · 详情里拆解', addLabel: '立主线' },
  };
  const ZONE_ORDER = ['commission', 'daily', 'bounty', 'mainline'];
  const PANE_KINDS = ['todo', 'daily', 'mini', 'big'];
  const paneOf = (zone) => (ZONES[zone] ? zone : null);
  const kindOf = (zone) => ({ commission: 'todo', daily: 'daily', bounty: 'mini', mainline: 'big' }[zone] || 'todo');
  const zoneOf = (kind) => ({ todo: 'commission', daily: 'daily', mini: 'bounty', big: 'mainline' }[kind] || 'commission');

  /* ── 二、小工具 ───────────────────────────────────────────── */
  const pad = (n) => String(n).padStart(2, '0');
  function todayStr() {
    const d = new Date(Date.now() + 8 * 3600000);
    return d.toISOString().slice(0, 10);
  }
  function mondayOfIso(iso) {
    const d = new Date(iso + 'T12:00:00Z');
    const w = d.getUTCDay();
    d.setUTCDate(d.getUTCDate() - (w === 0 ? 6 : w - 1));
    return d.toISOString().slice(0, 10);
  }
  function fmtMD(dateStr) {
    if (!dateStr) return '';
    const [, m, d] = String(dateStr).split('-');
    return `${Number(m)}/${Number(d)}`;
  }
  function inThisWeek(dateStr) {
    const t = todayStr();
    const monday = E() && E().mondayOf ? E().mondayOf(t) : t;
    const start = new Date(monday.replace(/-/g, '/') + ' 00:00:00');
    const end = new Date(start.getTime() + 7 * 86400000);
    const d = new Date(String(dateStr).replace(/-/g, '/') + ' 00:00:00');
    return d >= start && d < end;
  }
  const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const isMini = (kind) => kind === 'mini';

  // 兼容两端不同的字段命名（手机随接口、桌面走 adapter 转 camelCase）
  function normItem(raw, kind) {
    const it = raw || {};
    const g = {
      kind,
      id: num(it.id),
      title: String(it.title || ''),
      emoji: it.emoji || ({ todo: '📌', daily: '🔥', mini: '🎯', big: '🏔️' }[kind] || '📌'),
      status: it.status || '',
    };
    if (kind === 'todo') {
      g.activityId = it.activityId ?? null;
      g.note = it.note || '';
      g.dueDate = it.dueDate || null;
      g.dateTag = it.dateTag || 'anytime';
      g.estimatedMinutes = num(it.estimatedMinutes, 30);
      g.bigGoalId = it.bigGoalId != null ? num(it.bigGoalId) : null;
      g.done = !!it.done;
    } else if (kind === 'daily') {
      g.windowStart = it.window_start || it.windowStart || '';
      g.windowEnd = it.window_end || it.windowEnd || '';
      g.difficulty = num(it.difficulty, 3);
      g.durationMin = num(it.duration_min != null ? it.duration_min : it.durationMin, 30);
      g.perPoints = num(it.perCheckinPoints != null ? it.perCheckinPoints : it.pointsPer, 0);
      g.streak = num(it.streak_count != null ? it.streak_count : it.streak, 0);
      g.checkedToday = !!(it.checkedToday || it.checked_today);
      g.weeklyProgress = it.weeklyProgress || null;
    } else if (kind === 'mini') {
      g.acceptCriteria = it.accept_criteria || it.criteria || '';
      g.description = it.description || it.desc || '';
      g.estTotalMin = num(it.est_total_min != null ? it.est_total_min : it.estTotalMin, 0);
      g.difficulty = num(it.difficulty, 3);
      g.totalPoints = num(it.total_points != null ? it.total_points : it.pointsTotal, 0);
      g.startDate = it.start_date || it.startDate || null;
      g.endDate = it.end_date || it.endDate || null;
    } else {
      g.description = it.description || it.note || '';
      g.doneCount = num(it.done, 0);
      g.total = num(it.total, 0);
      g.progress = num(it.progress, 0);
      g.chain = Array.isArray(it.chain) ? it.chain : [];
    }
    return g;
  }

  /* ── 三、索引卡（总览 / 详情共用同一套语义色） ───────────────── */
  function indexOf(items, kind, id) {
    if (!Array.isArray(items)) return 0;
    const i = items.findIndex((x) => num(x.id) === num(id));
    return i < 0 ? 1 : i + 1;
  }

  /* ── 四、悬赏纸条卡（第一层精华卡） ─────────────────────────── */
  // item 需是 normItem 之后的结构；idx 为 1 起的索引卡号
  function card(item, idx, opts = {}) {
    const kind = item.kind;
    const zone = zoneOf(kind);
    const meta = cardMeta(item);
    let pbar = '';
    if (kind === 'big') pbar = progressbar(item, true);
    const badge = cardBadge(item);
    const acts = cardActions(item, opts);
    return `<article class="qb-card" data-kind="${kind}" data-id="${item.id}"
        data-title="${esc(item.title)}" style="--qb-i:${num(idx, 1)}-1" tabindex="0" role="button">
      <span class="qb-idx" aria-hidden="true">${idx || 1}</span>
      <span class="qb-pin" aria-hidden="true"></span>
      <div class="qc-title"><span class="qc-emoji">${esc(item.emoji)}</span><span class="qc-name">${esc(item.title)}</span>${badge}</div>
      ${meta ? `<div class="qc-meta">${meta}</div>` : ''}
      ${pbar}
      ${acts ? `<div class="qc-actions">${acts}</div>` : ''}
    </article>`;
  }

  function cardBadge(item) {
    if (item.kind === 'mini') {
      if (item.status === 'draft') return '<i class="qc-tag gray">草稿</i>';
      if (item.status === 'reviewing') return '<i class="qc-tag wait">待验收</i>';
      return '';
    }
    if (item.kind === 'daily' && item.streak >= 3) return `<i class="qc-tag fire">连 ${item.streak}</i>`;
    if (item.kind === 'todo' && item.activityId) return '<i class="qc-tag">学院活动</i>';
    if (item.kind === 'todo' && item.dueDate && item.dueDate < todayStr()) return '<i class="qc-tag wait">逾期</i>';
    return '';
  }

  function cardMeta(item) {
    if (item.kind === 'todo') {
      return [
        `${item.estimatedMinutes || 30}′`,
        item.dueDate ? `${item.activityId ? '安排' : '截'} ${fmtMD(item.dueDate)}` : '随时',
      ].join(' · ');
    }
    if (item.kind === 'daily') {
      return [
        item.windowStart ? `${item.windowStart}–${item.windowEnd || ''}` : '全天',
        `难度 ${item.difficulty}`,
        item.perPoints ? `+${item.perPoints}` : '',
        item.weeklyProgress ? `本周 ${item.weeklyProgress.done}/${item.weeklyProgress.need}` : '',
      ].filter(Boolean).join(' · ');
    }
    if (item.kind === 'mini') {
      return [
        item.endDate ? `截止 ${fmtMD(item.endDate)}` : '长期',
        item.totalPoints ? `+${item.totalPoints} 分` : '',
      ].filter(Boolean).join(' · ');
    }
    return `${item.doneCount}/${item.total} 小目标`;
  }

  function cardActions(item, opts) {
    const detail = opts.detailHref ? 'detail' : 'open';
    const look = `<button type="button" class="qc-mini-btn" data-act="${detail}">详情</button>`;
    const sched = `<button type="button" class="qc-mini-btn" data-act="schedule">排入日程</button>`;
    if (item.kind === 'todo') {
      return `<button type="button" class="qc-mini-btn primary" data-act="done">✓ 完成</button>${sched}${look}`;
    }
    if (item.kind === 'daily') {
      const ciBtn = item.checkedToday
        ? '<button type="button" class="qc-mini-btn ok" data-act="checked" disabled>✓ 今日已打</button>'
        : '<button type="button" class="qc-mini-btn primary" data-act="checkin">打卡</button>';
      return `${ciBtn}${sched}${look}`;
    }
    if (item.kind === 'mini') {
      if (item.status === 'draft') return `<button type="button" class="qc-mini-btn primary" data-act="start">开始</button>${look}`;
      if (item.status === 'active') return `<button type="button" class="qc-mini-btn primary" data-act="submit">提交验收</button>${look}`;
      if (item.status === 'reviewing') return `<span class="qc-mini-btn disabled">等对方验收</span>${look}`;
      if (item.status === 'achieved') return `<span class="qc-mini-btn ok">+${item.totalPoints} 已入账</span>${look}`;
      return look;
    }
    return `${sched}${look}`;
  }

  /* ── 五、steps(10) 像素进度条 ─────────────────────────────── */
  function progressbar(item, compact) {
    const total = num(item.total, 0);
    const done = num(item.doneCount, 0);
    const pct = total > 0 ? Math.max(0, Math.min(100, Math.round((done / total) * 100))) : Math.max(0, Math.min(100, num(item.progress, 0)));
    const step = Math.min(10, Math.max(1, Math.round(pct / 10)));
    return `<div class="qb-pbar${compact ? ' is-compact' : ''}" role="img" aria-label="进度 ${pct}%">
      <i class="qb-pbar-cell${step >= 1 ? ' on' : ''}"></i><i class="qb-pbar-cell${step >= 2 ? ' on' : ''}"></i><i class="qb-pbar-cell${step >= 3 ? ' on' : ''}"></i><i class="qb-pbar-cell${step >= 4 ? ' on' : ''}"></i><i class="qb-pbar-cell${step >= 5 ? ' on' : ''}"></i><i class="qb-pbar-cell${step >= 6 ? ' on' : ''}"></i><i class="qb-pbar-cell${step >= 7 ? ' on' : ''}"></i><i class="qb-pbar-cell${step >= 8 ? ' on' : ''}"></i><i class="qb-pbar-cell${step >= 9 ? ' on' : ''}"></i><i class="qb-pbar-cell${step >= 10 ? ' on' : ''}"></i>
      <b class="qb-pbar-txt">${pct}%</b>
    </div>`;
  }

  /* ── 六、区域块（区头 + 悬赏纸条卡 + 页脚入口） ─────────────── */
  // zone: 'commission' | 'daily' | 'bounty' | 'mainline'
  // items: 原始列表（未 norm 也可）；limit: 第一层最多展示多少条
  function zoneColumn(zone, rawItems, opts = {}) {
    const z = ZONES[zone];
    const kind = kindOf(zone);
    const limit = opts.limit == null ? 4 : opts.limit;
    const all = (Array.isArray(rawItems) ? rawItems : []).map((x) => normItem(x, kind));
    const shown = limit > 0 ? all.slice(0, limit) : all;
    const more = all.length - shown.length;
    const alert = zone === 'bounty' ? all.filter((x) => x.status === 'reviewing').length : 0;
    const cards = shown.length
      ? shown.map((it, i) => card(it, indexOf(all, kind, it.id) || i + 1, opts)).join('')
      : `<div class="qb-empty"><span class="qb-empty-emoji">✦</span><span>${opts.emptyText || emptyText(zone)}</span></div>`;
    return `<section class="qb-col" data-kind="${zone}" data-count="${all.length}">
      <header class="qb-col-head" data-zone="${zone}" role="button" tabindex="0" aria-label="进入${z.title}详情">
        <span class="qb-ico">${iconFor(z.ico)}</span>
        <span class="qb-col-title">${z.title}</span>
        <span class="qb-count">${all.length}</span>
        ${alert ? `<span class="qb-badge-alert">待验收 ${alert}</span>` : ''}
        <span class="qb-enter">查看全部 ›</span>
      </header>
      <div class="qb-col-body">${cards}</div>
      ${more > 0 ? `<button type="button" class="qb-more" data-zone="${zone}">还有 ${more} 条 · 进入详情 ›</button>` : ''}
      <footer class="qb-col-foot">
        <span class="qb-foot-note">${z.note}</span>
        <button type="button" class="qc-mini-btn" data-zone="${zone}" data-create="1">＋ ${z.addLabel}</button>
      </footer>
    </section>`;
  }

  function emptyText(zone) {
    return ({
      commission: '公告板空着，贴一张要做的事',
      daily: '还没立修行，先定一个每天能做的',
      bounty: '还没有悬赏，阶段成果放这儿',
      mainline: '还没有主线，写一件长远想做的事',
    })[zone] || '空空如也';
  }

  /* ── 七、像素彩旗 + 「你的冒险进度」统计条 ─────────────────── */
  // stats: { running, reviewing, weekDone } → 组成「冒险进度」条
  function statsBar(stats) {
    const running = num(stats && stats.running, 0);
    const wait = num(stats && stats.reviewing, 0);
    const week = num(stats && stats.weekDone, 0);
    const items = [
      { k: 'running', label: '进行中', val: running, ico: 'flame', tone: 'grn' },
      { k: 'wait', label: '待对方验收', val: wait, ico: 'clock', tone: 'org' },
      { k: 'week', label: '本周完成', val: week, ico: 'check', tone: 'gld' },
    ];
    return `<div class="qb-stats" role="group" aria-label="你的冒险进度">
      ${items.map((it) => `<div class="qb-stat" data-k="${it.k}">
        <span class="qb-stat-ico ${it.tone}">${iconFor(it.ico)}</span>
        <div class="qb-stat-txt"><b>${it.val}</b><span>${it.label}</span></div>
      </div>`).join('')}
    </div>`;
  }

  /* 像素小图标：桌面端有 window.pixelIcon，手机端用 window.icon */
  function iconFor(name) {
    if (typeof window.icon === 'function') return window.icon(name);
    if (typeof window.monoIcon === 'function') return window.monoIcon(name);
    return '';
  }

  /* ── 八、第二层：全屏子页面骨架 ─────────────────────────────── */
  // opts: { zone, title, lead, head, actions, body, footer, backLabel }
  // head/body/actions 允许直接塞 HTML 片段
  function paneShell(opts) {
    const z = ZONES[opts.zone] || ZONES.commission;
    const title = opts.title || z.title;
    return `<div class="qb-pane" data-pane="${opts.zone}">
      <div class="qb-pane-bar">
        <button type="button" class="qb-pane-back" data-goals-back aria-label="返回总览">
          <span class="qb-pane-back-ico">${iconFor('left')}</span><span>返回总览</span>
        </button>
        <div class="qb-pane-title"><span class="qb-pane-ico">${iconFor(z.ico)}</span>${esc(title)}</div>
        <div class="qb-pane-acts">${opts.topActions || ''}</div>
      </div>
      ${opts.lead ? `<div class="qb-pane-lead">${opts.lead}</div>` : ''}
      ${opts.head || ''}
      <div class="qb-pane-body">${opts.body || ''}</div>
      ${opts.footer || ''}
    </div>`;
  }

  // 区域详情里的「说明条」：把红线和用法写清楚，防止做出错误直觉
  function ruleStrip(text, tone) {
    return `<div class="qb-rule ${tone || ''}"><i class="qb-rule-dot"></i><span>${text}</span></div>`;
  }

  /* 小块空态（详情层用） */
  function emptyBox(text, sub) {
    return `<div class="qb-empty big">
      <span class="qb-empty-emoji">✦</span>
      <span class="qb-empty-main">${esc(text)}</span>
      ${sub ? `<span class="qb-empty-sub">${esc(sub)}</span>` : ''}
    </div>`;
  }

  /* 像素筛选片 */
  function segFilter(items, active, attr) {
    return `<div class="qb-seg" role="group">
      ${items.map((it) => `<button type="button" class="qb-seg-btn${it.v === active ? ' on' : ''}" data-${attr}="${it.v}">${it.label}${it.n != null ? `<i>${it.n}</i>` : ''}</button>`).join('')}
    </div>`;
  }

  /* ── 九、统计：把四份数据折成「冒险进度」三格 ───────────────── */
  function summarize(data) {
    const daily = (data.daily || []).filter((g) => (g.status || 'active') === 'active');
    const stage = data.stage || [];
    const big = data.big || [];
    const week = data.week && typeof data.week.weekStart === 'string' ? data.week : null;
    const today = (week && week.today) || data.today || todayStr();
    const running = daily.length + stage.filter((g) => g.status === 'active').length + big.length;
    const reviewing = stage.filter((g) => g.status === 'reviewing').length;
    let weekDone = 0;
    const monday = (week && week.weekStart) || (E() && E().mondayOf ? E().mondayOf(today) : mondayOfIso(today));
    const start = Date.parse(`${monday}T00:00:00+08:00`);
    const end = start + 7 * 86400000;
    if (week && Number.isFinite(Number(week.weekDone))) {
      weekDone += Number(week.weekDone);
    } else {
      (data.checks || []).forEach((c) => {
        const d = c && (c.date || c.check_date);
        if (!c || c.status !== 'credited' || !d) return;
        const t = Date.parse(`${d}T00:00:00+08:00`);
        if (Number.isFinite(t) && t >= start && t < end) weekDone += 1;
      });
    }
    (data.todos || []).forEach((t) => {
      if (!t || !t.done || !t.doneAt) return;
      const tt = Date.parse(t.doneAt);
      if (Number.isFinite(tt) && tt >= start && tt < end) weekDone += 1;
    });
    return { running, reviewing, weekDone };
  }

  window.SCH_QB = {
    ZONES, ZONE_ORDER, PANE_KINDS,
    paneOf, kindOf, zoneOf,
    esc, todayStr, fmtMD, inThisWeek, normItem, indexOf,
    card, cardMeta, cardActions, cardBadge, progressbar,
    zoneColumn, statsBar, paneShell, ruleStrip, emptyBox, segFilter, summarize,
    iconFor,
  };
})();
