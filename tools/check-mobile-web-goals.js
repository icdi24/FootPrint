// Mobile Web goals & SCH_QB regression against real 57635641 response shapes.
// Covers: overview today button + weekDone (credited check-ins + todos), daily pane + grid nav without nested draw,
// cross-week/cross-month calendar, revoked/rejected detail history without false positive counts/green scores,
// owner-only permissions, guest view, and Desktop Web SCH_QB.summarize backwards compatibility.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function addDays(iso, delta) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function mondayOf(iso) {
  const d = new Date(iso + 'T12:00:00Z');
  const w = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() - (w === 0 ? 6 : w - 1));
  return d.toISOString().slice(0, 10);
}

function makeEl(id = '') {
  const el = {
    id,
    className: '',
    innerHTML: '',
    isConnected: true,
    dataset: {},
    listeners: new Map(),
    setAttribute() {},
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    },
    querySelector(sel) {
      if (sel === '#seg') return this._seg || (this._seg = makeEl('seg'));
      if (sel === '#prev') return this._prev || (this._prev = makeEl('prev'));
      if (sel === '#next') return this._next || (this._next = makeEl('next'));
      if (sel === '#cal-toggle') return this._calToggle || (this._calToggle = makeEl('cal-toggle'));
      if (sel === '#cal-prev') return this._calPrev || (this._calPrev = makeEl('cal-prev'));
      if (sel === '#cal-next') return this._calNext || (this._calNext = makeEl('cal-next'));
      if (sel === '#cal-today') return this._calToday || (this._calToday = makeEl('cal-today'));
      return null;
    },
    querySelectorAll() { return []; },
    appendChild() {},
    click(event = {}) {
      for (const fn of (this.listeners.get('click') || [])) fn(event);
    },
  };
  return el;
}

function makeServer(initialToday) {
  let today = initialToday;
  let nextCiId = 300;
  const goals = [
    {
      id: 11, owner_id: 1, type: 'daily', title: '每周三次阅读', emoji: '📚', description: '每次 30 分钟',
      freq_mode: 'weekly', freq_n: 3, weekdays: '', window_start: null, window_end: null,
      duration_min: 30, difficulty: 3, start_date: '2026-11-01', end_date: null, status: 'active',
      streak_count: 0, streak_best: 0, perCheckinPoints: 27, customPoints: null, ratio: 0.6,
      nextMilestone: { n: 3, p: 15, remaining: 3 },
    },
    {
      id: 12, owner_id: 1, type: 'stage', title: '阶段里程碑', emoji: '🏁', description: '',
      status: 'active', total_points: 180, est_total_min: 240, difficulty: 3, accept_criteria: '完成验收',
    },
  ];
  const checkins = [];
  const todos = [
    { id: 21, userId: 1, title: '整理资料', note: '', dateTag: 'anytime', dueDate: null, estimatedMinutes: 20, bigGoalId: null, done: false, doneAt: null },
    { id: 22, userId: 1, title: '上周已完成', note: '', dateTag: 'anytime', dueDate: null, estimatedMinutes: 15, bigGoalId: null, done: true, doneAt: `${addDays(mondayOf(today), -2)}T06:00:00.000Z` },
  ];
  const requests = [];

  function creditedOn(goalId, date) {
    return checkins.find((c) => c.goal_id === goalId && c.check_date === date && c.status === 'credited') || null;
  }

  const api = {
    async todos(includeDone) {
      requests.push({ method: 'GET', url: `/api/todos${includeDone ? '?include_done=1' : ''}` });
      return { todos: todos.filter((t) => includeDone || !t.done).map((t) => ({ ...t })) };
    },
    async get(url) {
      requests.push({ method: 'GET', url });
      if (url === '/api/goals?type=daily' || url === '/api/goals?type=stage' || url === '/api/goals') {
        const type = url.includes('type=daily') ? 'daily' : url.includes('type=stage') ? 'stage' : null;
        const monthStart = today.slice(0, 8) + '01';
        return {
          goals: goals
            .filter((g) => !type || g.type === type)
            .map((g) => ({
              ...g,
              monthCount: checkins.filter((c) => c.goal_id === g.id && c.status === 'credited' && c.check_date >= monthStart).length,
            })),
        };
      }
      if (url === '/api/biggoals') return { bigGoals: [] };
      if (url.startsWith('/api/goals/week')) {
        const m = url.match(/start=(\d{4}-\d{2}-\d{2})/);
        const start = mondayOf(m ? m[1] : today);
        let weekPoints = 0;
        let weekDone = 0;
        let weekExpected = 0;
        const rows = goals.filter((g) => g.type === 'daily').map((g) => {
          const cells = Array.from({ length: 7 }, (_, i) => {
            const date = addDays(start, i);
            const ci = creditedOn(g.id, date);
            const state = ci ? 'done' : date > today ? 'future' : 'blank';
            return { date, wd: i + 1, state, points: ci ? ci.points : 0, makeup: false };
          });
          const doneCount = cells.filter((c) => c.state === 'done').length;
          weekPoints += cells.reduce((s, c) => s + c.points, 0);
          weekDone += doneCount;
          weekExpected += g.freq_n;
          return {
            id: g.id, title: g.title, emoji: g.emoji, status: g.status, type: g.type,
            freq_mode: g.freq_mode, freq_n: g.freq_n, weekdays: g.weekdays,
            perCheckinPoints: g.perCheckinPoints, custom_points: null, streak: g.streak_count,
            weeklyProgress: { done: doneCount, need: g.freq_n },
            cells,
          };
        });
        return { weekStart: start, weekEnd: addDays(start, 6), today, weekPoints, weekDone, weekExpected, goals: rows };
      }
      if (url.startsWith('/api/goals/month')) {
        const m = url.match(/month=(\d{4}-\d{2})/);
        const month = m ? m[1] : today.slice(0, 7);
        const [y, mm] = month.split('-').map(Number);
        const days = new Date(Date.UTC(y, mm, 0)).getUTCDate();
        let monthPoints = 0;
        let monthDone = 0;
        let monthExpected = 0;
        const rows = goals.filter((g) => g.type === 'daily').map((g) => {
          const cells = Array.from({ length: days }, (_, i) => {
            const date = `${month}-${String(i + 1).padStart(2, '0')}`;
            const ci = creditedOn(g.id, date);
            const state = ci ? 'done' : date > today ? 'future' : 'blank';
            return { date, state, points: ci ? ci.points : 0 };
          });
          const gDone = cells.filter((c) => c.state === 'done').length;
          const gPts = cells.reduce((s, c) => s + c.points, 0);
          monthPoints += gPts;
          monthDone += gDone;
          monthExpected += g.freq_n;
          return {
            id: g.id, title: g.title, emoji: g.emoji, status: g.status, type: g.type,
            perCheckinPoints: g.perCheckinPoints, custom_points: null, streak: g.streak_count,
            monthCount: gDone, monthPoints: gPts, cells,
          };
        });
        return { month, today, monthPoints, monthDone, monthExpected, goals: rows };
      }
      const dm = url.match(/^\/api\/goals\/(\d+)$/);
      if (dm) {
        const id = Number(dm[1]);
        const g = goals.find((x) => x.id === id);
        const monthStart = today.slice(0, 8) + '01';
        return {
          goal: { ...g },
          monthCheckins: checkins
            .filter((c) => c.goal_id === id && c.check_date >= monthStart)
            .sort((a, b) => b.check_date.localeCompare(a.check_date) || b.id - a.id),
        };
      }
      throw new Error(`unexpected GET ${url}`);
    },
    async post(url, body) {
      requests.push({ method: 'POST', url, body });
      const rm = url.match(/^\/api\/checkins\/(\d+)\/revoke$/);
      if (rm) {
        const ci = checkins.find((c) => c.id === Number(rm[1]));
        ci.status = 'revoked';
        return { ok: true, balance: 0 };
      }
      throw new Error(`unexpected POST ${url}`);
    },
  };

  return {
    api,
    requests,
    goals,
    checkins,
    todos,
    addCheckin(rec) {
      const ci = { id: ++nextCiId, user_id: 1, in_window: 0, is_makeup: 0, evidence_text: '', evidence_id: null, reason: null, ...rec };
      checkins.push(ci);
      return ci;
    },
    setStatus(id, status, reason = null) {
      const ci = checkins.find((c) => c.id === id);
      ci.status = status;
      ci.reason = reason;
    },
  };
}

function loadMobileWeb(srv, nowMs = null) {
  const toasts = [];
  const sheets = [];
  let checkinOpened = 0;
  let guestGateCalls = 0;
  let gridHost = makeEl('gp-grid-body');
  const FakeDate = nowMs == null ? Date : class extends Date {
    constructor(...args) {
      if (args.length === 0) super(nowMs);
      else super(...args);
    }
    static now() { return nowMs; }
    static parse(s) { return Date.parse(s); }
    static UTC(...args) { return Date.UTC(...args); }
  };

  const ctx = {
    Date: FakeDate,
    Promise,
    Map,
    Set,
    Array,
    Number,
    String,
    Math,
    Object,
    setTimeout: () => 1,
    clearTimeout() {},
    api: srv.api,
    App: { isGuest: () => false, user: { id: 1, nickname: 'A' } },
    UI: {
      esc: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
      fmtNum: (n) => String(n),
      fmtDate: (d) => d,
      fmtDateShort: (d) => d.slice(5),
      fmtTimeIso: (d) => d,
      toast: (msg, kind) => toasts.push({ msg, kind }),
      guestGate: () => { guestGateCalls += 1; },
      sheet: (opts) => { sheets.push(opts); return Promise.resolve(); },
      confirm: async () => true,
    },
    CheckinSheet: {
      open: () => { checkinOpened += 1; },
    },
    document: {
      createElement: () => makeEl(),
      getElementById: (id) => (id === 'gp-grid-body' ? gridHost : null),
      querySelector: () => null,
    },
    history: { pushState() {}, back() {} },
    icon: (name) => `<i data-ico="${name}"></i>`,
    window: null,
  };
  ctx.window = ctx;
  ctx.window.addEventListener = () => {};

  const rpgSrc = fs.readFileSync(path.resolve(__dirname, '../public/js/schedule-rpg-ui.js'), 'utf8');
  const goalsSrc = fs.readFileSync(path.resolve(__dirname, '../public/js/pages/goals.js'), 'utf8');
  vm.runInNewContext(rpgSrc, ctx, { filename: 'schedule-rpg-ui.js' });
  vm.runInNewContext(`${goalsSrc}\nwindow.GoalsPage = GoalsPage; window.GoalForm = GoalForm;`, ctx, { filename: 'goals.js' });

  return {
    ctx,
    GoalsPage: ctx.GoalsPage,
    GoalForm: ctx.GoalForm,
    SCH_QB: ctx.SCH_QB,
    toasts,
    sheets,
    getGridHost: () => gridHost,
    resetGridHost: () => { gridHost = makeEl('gp-grid-body'); return gridHost; },
    getCheckinOpened: () => checkinOpened,
    getGuestGateCalls: () => guestGateCalls,
  };
}

(async () => {
  const today = '2026-12-25';
  const nowMs = Date.parse('2026-12-25T04:00:00.000Z');
  const srv = makeServer(today);
  const env = loadMobileWeb(srv, nowMs);
  const { GoalsPage, GoalForm, SCH_QB } = env;
  const root = makeEl('page');

  // 1. Before check-in: GET /api/goals has monthCount only; overview shows weekDone=0 and enabled check-in button.
  await GoalsPage.render(root);
  assert.match(root.innerHTML, /data-k="week"[\s\S]*?<b>0<\/b>/);
  assert.match(root.innerHTML, /data-act="checkin">打卡<\/button>/);
  assert.match(root.innerHTML, /本周 0\/3/);

  // 2. After check-in: overview shows weekDone=1, button flips to disabled ✓ 今日已打, weeklyProgress=1/3, and _checkin is guarded.
  const ci1 = srv.addCheckin({ goal_id: 11, check_date: today, duration_min: 30, points: 27, status: 'credited', created_at: '2026-12-25T03:30:00.000Z' });
  await GoalsPage.draw(root);
  assert.match(root.innerHTML, /data-k="week"[\s\S]*?<b>1<\/b>/);
  assert.match(root.innerHTML, /data-act="checked" disabled>✓ 今日已打<\/button>/);
  assert.doesNotMatch(root.innerHTML, /data-act="checkin">打卡<\/button>/);
  assert.match(root.innerHTML, /本周 1\/3/);
  GoalsPage._checkin(11);
  assert.equal(env.getCheckinOpened(), 0, 'already checked goal does not open CheckinSheet');

  // 3. Complete a normal todo inside current week -> weekDone becomes 2 (1 checkin + 1 todo; old todo excluded).
  srv.todos[0].done = true;
  srv.todos[0].doneAt = '2026-12-25T05:00:00.000Z';
  await GoalsPage.draw(root);
  assert.match(root.innerHTML, /data-k="week"[\s\S]*?<b>2<\/b>/);

  // 4. Daily detail pane & grid: card reflects ✓ 今日已打; grid shows 1/3 + today done; switching to month does NOT nest pane into #gp-grid-body!
  GoalsPage.pane = 'daily';
  const gridHost = env.resetGridHost();
  await GoalsPage.drawPane(root);
  assert.match(root.innerHTML, /data-act="checked-pane" disabled>✓ 今日已打<\/button>/);
  await GoalsPage._fillGrid();
  assert.match(gridHost.innerHTML, /本周 1\/3/);
  assert.match(gridHost.innerHTML, /data-date="2026-12-25" data-state="done"/);
  assert.match(gridHost.innerHTML, /data-date="2026-12-25"[\s\S]*?1\/1/);
  // Simulate clicking #seg -> month inside _mountDailyGrid: must NOT clobber GoalsPage._root or render .qb-pane inside gridHost!
  gridHost._seg.click({ target: { closest: () => ({ dataset: { v: 'month' } }) } });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(GoalsPage._root, root, 'grid navigation keeps page root intact');
  assert.equal(GoalsPage.viewMode, 'month');
  assert.doesNotMatch(gridHost.innerHTML, /class="qb-pane"/);
  assert.match(gridHost.innerHTML, /class="month-list"/);

  // 5. Revoke today's check-in + add a rejected check-in on 2026-12-24:
  srv.setStatus(ci1.id, 'revoked');
  srv.addCheckin({ goal_id: 11, check_date: '2026-12-24', duration_min: 30, points: 27, status: 'rejected', reason: '缺图', created_at: '2026-12-24T04:00:00.000Z' });
  GoalsPage.pane = null;
  await GoalsPage.draw(root);
  assert.match(root.innerHTML, /data-k="week"[\s\S]*?<b>1<\/b>/, 'todo stays counted after checkin revoke');
  assert.match(root.innerHTML, /data-act="checkin">打卡<\/button>/, 'checkin button re-enables after revoke');
  assert.match(root.innerHTML, /本周 0\/3/);

  // Daily grid & calendar exclude revoked and rejected check-ins!
  GoalsPage.pane = 'daily';
  GoalsPage.viewMode = 'week';
  const gridHost2 = env.resetGridHost();
  await GoalsPage.drawPane(root);
  await GoalsPage._fillGrid();
  assert.doesNotMatch(gridHost2.innerHTML, /data-date="2026-12-25" data-state="done"/);
  assert.doesNotMatch(gridHost2.innerHTML, /data-date="2026-12-24" data-state="done"/);
  assert.match(gridHost2.innerHTML, /class="cal-cell\s+is-today tone-none/);

  // GoalForm.openDetail: counts 0 credited, retains BOTH revoked & rejected in history WITHOUT green +27!
  await GoalForm.openDetail(srv.goals[0], { onChanged() {} });
  const detailSheet = env.sheets.at(-1);
  assert.match(detailSheet.body.innerHTML, /<div class="gd-stats">\s*<div><b>0<\/b><span>本月打卡<\/span><\/div>/);
  assert.match(detailSheet.body.innerHTML, /本月记录（有效 0 \/ 共 2）/);
  assert.match(detailSheet.body.innerHTML, /data-status="revoked"[\s\S]*?已撤销（未计分）/);
  assert.match(detailSheet.body.innerHTML, /data-status="rejected"[\s\S]*?缺图[\s\S]*?已驳回（未计分）/);
  assert.doesNotMatch(detailSheet.body.innerHTML, /class="ok-txt"/);
  assert.equal(detailSheet.actions.length, 2, 'owner sees edit and abandon');

  // Re-checkin today -> credited count becomes 1 while revoked & rejected stay in history!
  srv.addCheckin({ goal_id: 11, check_date: today, duration_min: 30, points: 27, status: 'credited', created_at: '2026-12-25T06:00:00.000Z' });
  await GoalForm.openDetail(srv.goals[0], { onChanged() {} });
  const detailSheet2 = env.sheets.at(-1);
  assert.match(detailSheet2.body.innerHTML, /<div class="gd-stats">\s*<div><b>1<\/b><span>本月打卡<\/span><\/div>/);
  assert.match(detailSheet2.body.innerHTML, /本月记录（有效 1 \/ 共 3）/);
  assert.match(detailSheet2.body.innerHTML, /data-status="credited"[\s\S]*?class="ok-txt">\+27<\/b>/);

  // 6. Permission check: partner viewing goal detail gets read-only sheet (no edit/abandon).
  env.ctx.App.user = { id: 2, nickname: 'Partner' };
  await GoalForm.openDetail(srv.goals[0], { onChanged() {} });
  const partnerSheet = env.sheets.at(-1);
  assert.equal(partnerSheet.actions.length, 1);
  assert.equal(partnerSheet.actions[0].label, '知道了');
  env.ctx.App.user = { id: 1, nickname: 'A' };

  // 7. Cross-month week (2026-12-28..2027-01-03 with today = 2027-01-01):
  const crossSrv = makeServer('2027-01-01');
  crossSrv.addCheckin({ goal_id: 11, check_date: '2026-12-29', duration_min: 30, points: 27, status: 'credited', created_at: '2026-12-29T04:00:00.000Z' });
  crossSrv.addCheckin({ goal_id: 11, check_date: '2027-01-01', duration_min: 30, points: 27, status: 'credited', created_at: '2027-01-01T04:00:00.000Z' });
  crossSrv.todos[0].done = true;
  crossSrv.todos[0].doneAt = '2026-12-30T08:00:00.000Z';
  const crossEnv = loadMobileWeb(crossSrv, Date.parse('2027-01-01T04:00:00.000Z'));
  const crossRoot = makeEl('page');
  await crossEnv.GoalsPage.render(crossRoot);
  for (const [day, index] of [[1, 1], [4, 2], [11, 3], [18, 4], [25, 5]]) {
    assert.equal(crossEnv.GoalsPage._weekIndex(new Date(2027, 0, day)), index);
  }
  assert.match(crossRoot.innerHTML, /data-k="week"[\s\S]*?<b>3<\/b>/, 'cross-month weekDone counts Dec 29 + Jan 1 checkins + Dec 30 todo');
  assert.match(crossRoot.innerHTML, /本周 2\/3/);
  // Cross-month calendar navigation (#cal-prev 2027-01 -> 2026-12) lights 2026-12-29 and keeps page root intact.
  crossEnv.GoalsPage.pane = 'daily';
  crossEnv.GoalsPage.calMonth = '2027-01';
  const crossGridHost = crossEnv.resetGridHost();
  await crossEnv.GoalsPage.drawPane(crossRoot);
  await crossEnv.GoalsPage._fillGrid();
  crossGridHost._calPrev.click();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(crossEnv.GoalsPage.calMonth, '2026-12');
  assert.equal(crossEnv.GoalsPage._root, crossRoot);
  assert.match(crossGridHost.innerHTML, /data-date="2026-12-29"[\s\S]*?1\/1/);
  // Returning to overview via _backToBoard re-fetches and keeps state consistent.
  crossEnv.GoalsPage._backToBoard();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(crossEnv.GoalsPage.pane, null);
  assert.match(crossRoot.innerHTML, /data-k="week"[\s\S]*?<b>3<\/b>/);

  // 8. Guest view & Desktop Web SCH_QB.summarize compatibility (without week object).
  crossEnv.GoalsPage.renderGuest(crossRoot);
  assert.equal(crossEnv.getGuestGateCalls(), 1);
  assert.match(crossRoot.innerHTML, /data-k="week"[\s\S]*?<b>0<\/b>/);

  const legacySum = SCH_QB.summarize({
    daily: [{ id: 1, status: 'active' }],
    stage: [],
    big: [],
    checks: [
      { date: '2026-12-24', status: 'credited' },
      { date: '2026-12-25', status: 'revoked' },
      { date: '2026-12-25', status: 'rejected' },
    ],
    todos: [{ done: true, doneAt: '2026-12-25T05:00:00.000Z' }],
  });
  assert.equal(legacySum.weekDone, 2, 'legacy SCH_QB.summarize counts only credited checks + this-week todos');

  console.log('PASS mobile web goals overview, daily pane/grid, cross-month week, revoked/rejected detail, permissions & SCH_QB regressions');
})().catch((e) => { console.error(e); process.exitCode = 1; });
