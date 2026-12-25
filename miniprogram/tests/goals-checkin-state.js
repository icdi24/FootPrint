// Mini-program goals & goal-detail state regression against real 57635641 response shapes.
// Covers: weekly goal check-in without GET /api/goals monthCheckins, same-page & recreate onShow re-entry,
// weekDone including todos, revoked/rejected history without false lighting, cross-week/cross-month navigation,
// and guest/logout isolation.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../miniprogram');

function addDays(iso, delta) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function mondayOf(iso) {
  const d = new Date(iso + 'T12:00:00Z');
  const wd = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() - (wd === 0 ? 6 : wd - 1));
  return d.toISOString().slice(0, 10);
}

function makeServer(initialToday) {
  let today = initialToday;
  let nextCiId = 100;
  const goals = [
    {
      id: 11, owner_id: 1, type: 'daily', title: '每周三次阅读', emoji: '📚', description: '每次 30 分钟',
      freq_mode: 'weekly', freq_n: 3, weekdays: '', window_start: null, window_end: null,
      duration_min: 30, difficulty: 3, start_date: '2026-11-01', end_date: null, status: 'active',
      streak_count: 0, streak_best: 0, perCheckinPoints: 27, customPoints: null, ratio: 0.6,
      nextMilestone: { n: 3, p: 15, remaining: 3 },
    },
    {
      id: 12, owner_id: 1, type: 'stage', title: '完成阶段评审', emoji: '🏁', description: '',
      status: 'active', total_points: 180, est_total_min: 240, difficulty: 3,
      accept_criteria: '提交总结',
    },
  ];
  const checkins = [];
  const todos = [
    { id: 21, userId: 1, title: '整理笔记', note: '', dateTag: 'anytime', dueDate: null, estimatedMinutes: 20, bigGoalId: null, done: false, doneAt: null },
    { id: 22, userId: 1, title: '上周旧待办', note: '', dateTag: 'anytime', dueDate: null, estimatedMinutes: 15, bigGoalId: null, done: true, doneAt: `${addDays(mondayOf(today), -3)}T06:00:00.000Z` },
  ];
  const requests = [];

  function creditedOn(goalId, date) {
    return checkins.find((c) => c.goal_id === goalId && c.check_date === date && c.status === 'credited') || null;
  }

  const api = {
    get: async (url) => {
      requests.push({ method: 'GET', url });
      if (url === '/api/goals') {
        const monthStart = today.slice(0, 8) + '01';
        return {
          goals: goals.map((g) => ({
            ...g,
            monthCount: checkins.filter((c) => c.goal_id === g.id && c.status === 'credited' && c.check_date >= monthStart).length,
          })),
        };
      }
      if (url.startsWith('/api/goals/week')) {
        const m = url.match(/start=(\d{4}-\d{2}-\d{2})/);
        const start = mondayOf(m ? m[1] : today);
        let weekPoints = 0;
        let weekDone = 0;
        let weekExpected = 0;
        const daily = goals.filter((g) => g.type === 'daily' && ['active', 'achieved', 'abandoned'].includes(g.status));
        const rows = daily.map((g) => {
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
        const daily = goals.filter((g) => g.type === 'daily' && ['active', 'achieved', 'abandoned'].includes(g.status));
        const rows = daily.map((g) => {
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
      const detailMatch = url.match(/^\/api\/goals\/(\d+)$/);
      if (detailMatch) {
        const id = Number(detailMatch[1]);
        const g = goals.find((x) => x.id === id);
        const monthStart = today.slice(0, 8) + '01';
        const monthCheckins = checkins
          .filter((c) => c.goal_id === id && c.check_date >= monthStart)
          .sort((a, b) => b.check_date.localeCompare(a.check_date) || b.id - a.id);
        return { goal: g, monthCheckins };
      }
      if (url.startsWith('/api/todos')) {
        return { todos: todos.map((t) => ({ ...t })) };
      }
      if (url === '/api/biggoals') {
        return { bigGoals: [] };
      }
      throw new Error(`unexpected GET ${url}`);
    },
    post: async (url, body) => {
      requests.push({ method: 'POST', url, body });
      if (url === '/api/points/preview') return { points: 27, ratio: 0.6, inWindow: false };
      const ciMatch = url.match(/^\/api\/goals\/(\d+)\/checkin$/);
      if (ciMatch) {
        const gid = Number(ciMatch[1]);
        if (creditedOn(gid, today)) {
          const err = new Error('今天已经打过卡了');
          err.status = 409;
          throw err;
        }
        const ci = {
          id: ++nextCiId,
          goal_id: gid,
          user_id: 1,
          check_date: today,
          duration_min: Number(body.duration_min) || 30,
          in_window: 0,
          points: 27,
          is_makeup: 0,
          evidence_text: body.evidence_text || '',
          evidence_id: null,
          status: 'credited',
          reason: null,
          created_at: `${today}T04:00:00.000Z`,
        };
        checkins.push(ci);
        const g = goals.find((x) => x.id === gid);
        g.streak_count += 1;
        g.streak_best = Math.max(g.streak_best, g.streak_count);
        return { checkin: ci, points: 27, bonuses: [], streak: g.streak_count, balance: 27 };
      }
      throw new Error(`unexpected POST ${url}`);
    },
    patch: async (url, body) => {
      requests.push({ method: 'PATCH', url, body });
      const todoMatch = url.match(/^\/api\/todos\/(\d+)$/);
      if (todoMatch) {
        const todo = todos.find((t) => t.id === Number(todoMatch[1]));
        todo.done = !!body.done;
        todo.doneAt = todo.done ? `${today}T03:00:00.000Z` : null;
        return { todo };
      }
      throw new Error(`unexpected PATCH ${url}`);
    },
  };

  return {
    api,
    requests,
    checkins,
    todos,
    setToday: (next) => { today = next; },
    addCheckin: (rec) => checkins.push({ id: ++nextCiId, user_id: 1, in_window: 0, is_makeup: 0, evidence_text: '', evidence_id: null, reason: null, ...rec }),
    setStatus: (id, status, reason = null) => {
      const c = checkins.find((x) => x.id === id);
      c.status = status;
      c.reason = reason;
    },
  };
}

function loadPage(relPath, deps, toasts = [], nowMs = null) {
  let def;
  const FakeDate = nowMs == null ? Date : class extends Date {
    constructor(...args) {
      if (args.length === 0) super(nowMs);
      else super(...args);
    }
    static now() { return nowMs; }
    static parse(s) { return Date.parse(s); }
    static UTC(...args) { return Date.UTC(...args); }
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, relPath), 'utf8'), {
    Page: (p) => { def = p; },
    require: (n) => deps[n],
    wx: {
      showToast: (o) => toasts.push(o.title),
      navigateTo() {},
      switchTab() {},
      showModal: (o) => o.success && o.success({ confirm: true }),
    },
    Date: FakeDate, Promise, setTimeout: (fn) => { fn(); return 1; }, clearTimeout() {},
  }, { filename: relPath });
  def.data = JSON.parse(JSON.stringify(def.data));
  def.setData = function (update) {
    for (const [k, v] of Object.entries(update)) {
      const ks = k.split('.');
      let cur = this.data;
      for (const p of ks.slice(0, -1)) cur = cur[p] || (cur[p] = {});
      cur[ks.at(-1)] = v;
    }
  };
  return def;
}

(async () => {
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const srv = makeServer(today);
  let token = 'tok-1';
  const auth = { getToken: () => token };
  const tabbar = require('../miniprogram/utils/tabbar');
  const toasts = [];
  const makeGoals = () => loadPage('pages/goals/goals.js', {
    '../../utils/tabbar': tabbar,
    '../../utils/auth': auth,
    '../../utils/api': srv.api,
  }, toasts);
  const makeDetail = () => loadPage('pages/goal-detail/goal-detail.js', {
    '../../utils/api': srv.api,
  }, toasts);

  // 1. Before check-in: GET /api/goals has no monthCheckins; overview/week/month are all clean 0/false.
  const goals = makeGoals();
  await goals.load();
  assert.equal(goals.data.daily[0].monthCount, 0);
  assert.equal(goals.data.daily[0].checkedToday, false);
  assert.deepEqual(goals.data.daily[0].weeklyProgress, { done: 0, need: 3 });
  assert.equal(goals.data.weekDone, 0);
  assert.equal(goals.data.weekRows[0].cells.find((c) => c.date === today).done, false);
  assert.equal(goals.data.monthCells.find((c) => c.date === today).checked, false);
  assert.equal(goals.data.monthCells.find((c) => c.date === today).count, 0);

  // 2. Submit check-in -> immediately reflects in overview, weekDone, week cell, month cell, selectedDayRecords.
  goals.openQuickCheckin({ currentTarget: { dataset: { id: 11 } } });
  assert.ok(goals.data.checkinModal);
  await goals.submitQuickCheckin();
  assert.equal(goals.data.checkinModal, null);
  assert.equal(goals.data.daily[0].monthCount, 1);
  assert.equal(goals.data.daily[0].checkedToday, true);
  assert.deepEqual(goals.data.daily[0].weeklyProgress, { done: 1, need: 3 });
  assert.equal(goals.data.weekDone, 1);
  assert.equal(goals.data.weekRows[0].cells.find((c) => c.date === today).done, true);
  assert.equal(goals.data.monthCells.find((c) => c.date === today).checked, true);
  assert.equal(goals.data.monthCells.find((c) => c.date === today).count, 1);
  assert.equal(goals.data.selectedDayRecords.length, 1);
  assert.equal(goals.data.selectedDayRecords[0].points, 27);

  // Guard against duplicate check-in when already checkedToday.
  goals.openQuickCheckin({ currentTarget: { dataset: { id: 11 } } });
  assert.equal(goals.data.checkinModal, null);

  // 3. Same-page onShow re-entry preserves checked state.
  goals.onShow();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(goals.data.daily[0].checkedToday, true);
  assert.equal(goals.data.weekDone, 1);
  assert.equal(goals.data.weekRows[0].cells.find((c) => c.date === today).done, true);
  assert.equal(goals.data.monthCells.find((c) => c.date === today).count, 1);

  // 4. Destroy & recreate page instance -> onShow still reflects checked state.
  goals.onUnload();
  const goalsReborn = makeGoals();
  await goalsReborn.load();
  assert.equal(goalsReborn.data.daily[0].checkedToday, true);
  assert.deepEqual(goalsReborn.data.daily[0].weeklyProgress, { done: 1, need: 3 });
  assert.equal(goalsReborn.data.weekDone, 1);
  assert.equal(goalsReborn.data.weekRows[0].cells.find((c) => c.date === today).done, true);
  assert.equal(goalsReborn.data.monthCells.find((c) => c.date === today).count, 1);

  // 5. Completing a normal todo increments weekDone (1 checkin + 1 current-week todo; old todo excluded).
  await goalsReborn.quickDoneTodo({ currentTarget: { dataset: { id: 21 } } });
  assert.equal(goalsReborn.data.weekDone, 2);

  // 6. Revoking the check-in removes it from overview/week/month/weekDone, while retaining revoked history in details without false lighting!
  const firstCiId = srv.checkins[0].id;
  srv.setStatus(firstCiId, 'revoked');
  await goalsReborn.load();
  assert.equal(goalsReborn.data.daily[0].checkedToday, false);
  assert.deepEqual(goalsReborn.data.daily[0].weeklyProgress, { done: 0, need: 3 });
  assert.equal(goalsReborn.data.weekDone, 1, 'todo completion still counts in weekDone after checkin revoke');
  assert.equal(goalsReborn.data.weekRows[0].cells.find((c) => c.date === today).done, false);
  assert.equal(goalsReborn.data.monthCells.find((c) => c.date === today).checked, false);
  assert.equal(goalsReborn.data.monthCells.find((c) => c.date === today).count, 0);

  // Inline detail modal: revoked record is retained in history but NOT counted or lit.
  await goalsReborn.openInlineDetail({ currentTarget: { dataset: { id: 11 } } });
  assert.equal(goalsReborn.data.detailModal.creditedCount, 0);
  assert.equal(goalsReborn.data.detailModal.checkedToday, false);
  assert.equal(goalsReborn.data.detailModal.monthCheckins.length, 1);
  assert.equal(goalsReborn.data.detailModal.monthCheckins[0].status, 'revoked');
  assert.equal(goalsReborn.data.detailModal.monthCheckins[0].statusLabel, '已撤销');
  assert.equal(goalsReborn.data.detailModal.calCells.find((c) => c.date === today).checked, false);

  // Also add a rejected check-in on another day of the same month (or same day if 1st).
  const dayNum = Number(today.slice(8, 10));
  const otherDay = dayNum > 1
    ? `${today.slice(0, 8)}${String(dayNum - 1).padStart(2, '0')}`
    : `${today.slice(0, 8)}02`;
  srv.addCheckin({ goal_id: 11, check_date: otherDay, duration_min: 30, points: 27, status: 'rejected', reason: '凭证不完整', created_at: `${otherDay}T04:00:00.000Z` });

  // goal-detail page: initial load makes ONLY 1 GET (/api/goals/11); revoked & rejected are NOT lit as credited.
  const detail = makeDetail();
  detail.onLoad({ id: '11' });
  const beforeDetailCalls = srv.requests.length;
  await detail.load();
  assert.equal(srv.requests.length - beforeDetailCalls, 1, 'initial goal-detail load makes exactly 1 request');
  assert.equal(detail.data.creditedCount, 0);
  assert.equal(detail.data.checkedToday, false);
  assert.equal(detail.data.monthCheckins.length, 2, 'revoked and rejected history both retained');
  const todayDetailCell = detail.data.calCells.find((c) => c.date === today);
  const otherDetailCell = detail.data.calCells.find((c) => c.date === otherDay);
  assert.equal(todayDetailCell.credited, false);
  assert.equal(todayDetailCell.revoked, true);
  assert.equal(otherDetailCell.credited, false);
  assert.equal(otherDetailCell.rejected, true);
  assert.equal(detail.data.monthCheckins.find((c) => c.status === 'rejected').reason, '凭证不完整');

  // Re-checking in on the same day after revoke: now day has revoked + credited -> lights up credited, keeps both history rows.
  detail.openCheckin();
  await detail.submitCheckin();
  assert.equal(detail.data.creditedCount, 1);
  assert.equal(detail.data.checkedToday, true);
  assert.equal(detail.data.monthCheckins.length, 3);
  assert.equal(detail.data.calCells.find((c) => c.date === today).credited, true);

  // 7. Cross-week and cross-month navigation (2026-12-28..2027-01-03 with today = 2027-01-01).
  const crossSrv = makeServer('2027-01-01');
  crossSrv.addCheckin({ goal_id: 11, check_date: '2026-12-29', duration_min: 30, points: 27, status: 'credited', created_at: '2026-12-29T04:00:00.000Z' });
  crossSrv.addCheckin({ goal_id: 11, check_date: '2026-12-23', duration_min: 30, points: 27, status: 'credited', created_at: '2026-12-23T04:00:00.000Z' });
  crossSrv.addCheckin({ goal_id: 11, check_date: '2027-01-01', duration_min: 30, points: 27, status: 'credited', created_at: '2027-01-01T04:00:00.000Z' });
  crossSrv.todos[0].done = true;
  crossSrv.todos[0].doneAt = '2026-12-30T10:00:00.000Z';

  const crossNowMs = Date.parse('2027-01-01T04:00:00.000Z');
  const crossGoals = loadPage('pages/goals/goals.js', {
    '../../utils/tabbar': tabbar,
    '../../utils/auth': auth,
    '../../utils/api': crossSrv.api,
  }, [], crossNowMs);
  await crossGoals.load();
  // Cross-month current week (Dec 28 - Jan 3): Dec 29 + Jan 1 checkins + Dec 30 todo = 3
  assert.equal(crossGoals.data.weekDone, 3);
  assert.equal(crossGoals.data.daily[0].checkedToday, true);
  assert.deepEqual(crossGoals.data.daily[0].weeklyProgress, { done: 2, need: 3 });
  assert.equal(crossGoals.data.weekRows[0].cells.find((c) => c.date === '2026-12-29').done, true);
  assert.equal(crossGoals.data.weekRows[0].cells.find((c) => c.date === '2027-01-01').done, true);

  // Step back one week -> 2026-12-21..2026-12-27 shows 2026-12-23 done!
  await crossGoals.stepCal({ currentTarget: { dataset: { step: '-1' } } });
  assert.equal(crossGoals.data.weekRows[0].cells.find((c) => c.date === '2026-12-23').done, true);

  // Switch to month mode (now on 2026-12) -> shows Dec 23 and Dec 29!
  await crossGoals.setCalMode({ currentTarget: { dataset: { mode: 'month' } } });
  assert.equal(crossGoals.data.calMonth, '2026-12');
  assert.equal(crossGoals.data.monthCells.find((c) => c.date === '2026-12-23').checked, true);
  assert.equal(crossGoals.data.monthCells.find((c) => c.date === '2026-12-29').checked, true);
  await crossGoals.selectCalDay({ currentTarget: { dataset: { date: '2026-12-29' } } });
  assert.equal(crossGoals.data.selectedDayRecords.length, 1);
  assert.equal(crossGoals.data.selectedDayRecords[0].points, 27);

  // Cross-month step in goal-detail fetches /api/goals/month?month=YYYY-MM and lights credited past-month dates.
  const crossDetail = loadPage('pages/goal-detail/goal-detail.js', { '../../utils/api': crossSrv.api }, [], crossNowMs);
  crossDetail.onLoad({ id: '11' });
  await crossDetail.load();
  await crossDetail.stepMonth({ currentTarget: { dataset: { step: '-1' } } });
  assert.equal(crossDetail.data.calMonth, '2026-12');
  assert.equal(crossDetail.data.calCells.find((c) => c.date === '2026-12-29').credited, true);
  assert.equal(crossDetail.data.calCells.find((c) => c.date === '2026-12-23').credited, true);

  // 8. Guest / logout clears cached check-in state and makes no authenticated calls.
  token = '';
  const callsBeforeGuest = crossSrv.requests.length;
  crossGoals.onShow();
  assert.equal(crossGoals.data.guest, true);
  assert.equal(crossGoals.data.weekDone, 0);
  assert.equal(crossGoals.data.weekRows.length, 0);
  assert.equal(crossGoals.data.monthCells.length, 0);
  assert.equal(crossSrv.requests.length, callsBeforeGuest);

  console.log('PASS miniprogram goals & goal-detail real-shape state, re-entry, revoke/reject, cross-week/month & guest regressions');
})().catch((e) => { console.error(e); process.exitCode = 1; });
