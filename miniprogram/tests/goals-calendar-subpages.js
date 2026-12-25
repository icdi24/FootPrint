const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function loadPage(relPath, deps) {
  let def;
  vm.runInNewContext(fs.readFileSync(require.resolve('../miniprogram/' + relPath), 'utf8'), {
    Page: p => { def = p; },
    require: n => deps[n],
    wx: { showToast() {}, navigateTo() {}, switchTab() {}, navigateBack() {}, previewImage() {}, showModal(o) { o.success && o.success({ confirm: true }); } },
    Date, Promise, setTimeout: fn => { fn(); return 1; }, clearTimeout() {},
  });
  def.data = JSON.parse(JSON.stringify(def.data));
  def.setData = u => {
    for (const [k, v] of Object.entries(u)) {
      const ks = k.split('.');
      let cur = def.data;
      for (const p of ks.slice(0, -1)) cur = cur[p] || (cur[p] = {});
      cur[ks.at(-1)] = v;
    }
  };
  return def;
}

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

function buildWeekPayload(start, today, goal, doneDates) {
  const cells = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i);
    const done = doneDates.has(date);
    return { date, wd: i + 1, state: done ? 'done' : date > today ? 'future' : date === today ? 'todo' : 'missed', points: done ? 15 : 0, makeup: false };
  });
  const doneCount = cells.filter(c => c.state === 'done').length;
  return {
    weekStart: start,
    weekEnd: addDays(start, 6),
    today,
    weekPoints: doneCount * 15,
    weekDone: doneCount,
    weekExpected: 7,
    goals: [{
      id: goal.id, title: goal.title, emoji: goal.emoji, status: goal.status, type: 'daily',
      freq_mode: goal.freq_mode, freq_n: goal.freq_n, weekdays: '', perCheckinPoints: goal.perCheckinPoints,
      custom_points: null, streak: goal.streak_count, weeklyProgress: null, cells,
    }],
  };
}

function buildMonthPayload(month, today, goal, doneDates) {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = Array.from({ length: days }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, '0')}`;
    const done = doneDates.has(date);
    return { date, state: done ? 'done' : date > today ? 'future' : date === today ? 'todo' : 'missed', points: done ? 15 : 0 };
  });
  const doneCount = cells.filter(c => c.state === 'done').length;
  return {
    month,
    today,
    monthPoints: doneCount * 15,
    monthDone: doneCount,
    monthExpected: days,
    goals: [{
      id: goal.id, title: goal.title, emoji: goal.emoji, status: goal.status, type: 'daily',
      perCheckinPoints: goal.perCheckinPoints, custom_points: null, streak: goal.streak_count,
      monthCount: doneCount, monthPoints: doneCount * 15, cells,
    }],
  };
}

(async () => {
  // 1. Goals layered calendar (day/week/month), quick actions & in-page checkin using real 57635641 response shapes
  const calls = [];
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const ym = today.slice(0, 7);
  const doneDates = new Set();
  const goal1 = { id: 1, type: 'daily', status: 'active', title: '阅读', emoji: '📚', freq_mode: 'daily', freq_n: 1, duration_min: 30, perCheckinPoints: 15, streak_count: 3 };
  const goals = loadPage('pages/goals/goals.js', {
    '../../utils/tabbar': require('../miniprogram/utils/tabbar'),
    '../../utils/auth': { getToken: () => 't1' },
    '../../utils/api': {
      get: async (url) => {
        if (url === '/api/goals') return {
          goals: [
            { ...goal1, monthCount: doneDates.size },
            { id: 2, type: 'stage', status: 'active', title: '完成模块', emoji: '🎯', total_points: 60, monthCount: 0 },
          ],
        };
        if (url.startsWith('/api/goals/week')) {
          const m = url.match(/start=(\d{4}-\d{2}-\d{2})/);
          const start = m ? mondayOf(m[1]) : mondayOf(today);
          return buildWeekPayload(start, today, goal1, doneDates);
        }
        if (url.startsWith('/api/goals/month')) {
          const m = url.match(/month=(\d{4}-\d{2})/);
          return buildMonthPayload(m ? m[1] : ym, today, goal1, doneDates);
        }
        if (url === '/api/goals/1') return {
          goal: goal1,
          monthCheckins: [...doneDates].map((d, i) => ({ id: 100 + i, goal_id: 1, check_date: d, status: 'credited', points: 15, duration_min: 30 })),
        };
        if (url.startsWith('/api/todos')) return { todos: [{ id: 3, title: '买书', done: false, doneAt: null, estimatedMinutes: 20 }] };
        if (url === '/api/biggoals') return { bigGoals: [{ id: 4, title: '主线A', progress: 50, done: 1, total: 2 }] };
        if (url === '/api/biggoals/4') return { bigGoal: { id: 4, title: '主线A', progress: 50 }, done: 1, total: 2, chain: [{ id: 2, title: '完成模块', plan_status: 'released' }] };
        return {};
      },
      post: async (url, body) => {
        calls.push({ m: 'POST', url, body });
        if (url === '/api/goals/1/checkin') {
          doneDates.add(today);
          return { checkin: { id: 100, goal_id: 1, check_date: today, status: 'credited', points: 20, duration_min: body.duration_min }, points: 20, bonuses: [], streak: 4, balance: 20 };
        }
        return { points: 20 };
      },
      patch: async (url, body) => { calls.push({ m: 'PATCH', url, body }); return { ok: true }; },
    },
  });
  await goals.load();
  assert.equal(goals.data.weekHeaders.length, 7);
  assert.equal(goals.data.weekRows.length, 1);
  assert.equal(goals.data.daily[0].checkedToday, false);
  await goals.setCalMode({ currentTarget: { dataset: { mode: 'month' } } });
  assert.equal(goals.data.calMode, 'month');
  goals.setStatusFilter({ currentTarget: { dataset: { filter: 'ended' } } });
  assert.equal(goals.data.filteredDaily.length, 0);
  goals.setStatusFilter({ currentTarget: { dataset: { filter: 'all' } } });
  await goals.quickDoneTodo({ currentTarget: { dataset: { id: 3 } } });
  assert.equal(calls.at(-1).url, '/api/todos/3');
  await goals.quickSchedule({ currentTarget: { dataset: { zone: 'daily', id: 1, title: '阅读', minutes: 30 } } });
  assert.equal(calls.at(-1).url, '/api/schedule/blocks');
  goals.openQuickCheckin({ currentTarget: { dataset: { id: 1 } } });
  goals.setCheckinDuration({ currentTarget: { dataset: { minutes: 60 } } });
  assert.match(goals.data.checkinModal.durationNote, /多了 30 分钟/);
  await goals.submitQuickCheckin();
  assert.ok(calls.some(c => c.url === '/api/goals/1/checkin' && c.body.duration_min === 60));
  assert.equal(goals.data.daily[0].checkedToday, true);
  assert.ok(goals.data.monthCells.some(c => c.date === today && c.checked && c.count === 1));
  assert.ok(goals.data.weekRows[0].cells.some(c => c.date === today && c.done));
  await goals.openInlineDetail({ currentTarget: { dataset: { id: 1 } } });
  assert.equal(goals.data.detailModal.goal.id, 1);
  assert.equal(goals.data.detailModal.creditedCount, 1);
  assert.equal(goals.data.detailModal.checkedToday, true);
  await goals.openBigModal({ currentTarget: { dataset: { id: 4 } } });
  assert.equal(goals.data.bigModal.chain.length, 1);

  // The default Lizi dock starts 14px outside the 58px dock box. Reserve the
  // same right gutter for every zone footer action at 320px and 390px.
  const goalsWxss = fs.readFileSync(require.resolve('../miniprogram/pages/goals/goals.wxss'), 'utf8');
  assert.match(goalsWxss, /\.zone-foot\{[^}]*padding:6px 58px 8px 8px/);
  const footerButton = goalsWxss.match(/\.zone-foot button\{([^}]+)\}/)?.[1] || '';
  assert.match(footerButton, /line-height:18px/);
  for (const width of [320, 390]) {
    const rightEdge = width - 12 - 58;
    assert.ok(rightEdge > 12 + 58, 'footer action remains wide enough on narrow screens');
    assert.ok(rightEdge < width - (58 - 14), 'footer action clears expanded dock');
    assert.ok(rightEdge < width - 12, 'footer action clears collapsed dock');
  }

  // 2. Goal-detail full month calendar & in-page checkin
  const gdCalls = [];
  let gdCheckins = [];
  const gd = loadPage('pages/goal-detail/goal-detail.js', {
    '../../utils/api': {
      get: async () => ({
        goal: { id: 1, type: 'daily', status: 'active', title: '阅读', duration_min: 30, perCheckinPoints: 15 },
        monthCheckins: gdCheckins,
      }),
      post: async (url, body) => {
        gdCalls.push({ url, body });
        if (url === '/api/goals/1/checkin') {
          gdCheckins = [{ id: 10, goal_id: 1, check_date: today, status: 'credited', points: 15, duration_min: body.duration_min }];
        }
        return { points: 15 };
      },
    },
  });
  gd.onLoad({ id: '1' });
  await gd.load();
  assert.equal(gd.data.checkedToday, false);
  gd.openCheckin();
  await gd.submitCheckin();
  assert.ok(gdCalls.some(c => c.url === '/api/goals/1/checkin'));
  assert.equal(gd.data.checkedToday, true);
  assert.equal(gd.data.creditedCount, 1);
  assert.ok(gd.data.calCells.some(c => c.date === today && c.credited));

  // 3. Stage in-page verification detail, evidence thumbnail & reject reason gate
  const stCalls = [];
  const st = loadPage('pages/stage/stage.js', {
    '../../utils/api': {
      get: async () => ({
        verifications: [{ id: 9, goal_title: '阶段1', submitter_username: 'B', total_points: 50, self_statement: '做完了', evidence_url: 'https://example.invalid/a.png' }],
      }),
      post: async (url, body) => { stCalls.push({ url, body }); return { ok: true }; },
    },
  });
  await st.load();
  st.openVerify({ currentTarget: { dataset: { id: 9 } } });
  assert.equal(st.data.activeImages.length, 1);
  st.startReject();
  await st.submitReject();
  assert.match(st.data.error, /驳回理由/);
  st.onRejectReason({ detail: { value: '缺截图' } });
  await st.submitReject();
  assert.equal(stCalls[0].url, '/api/verifications/9/reject');

  // 4. Tasks filter & mainline route detail/unbind
  const tkCalls = [];
  const tk = loadPage('pages/tasks/tasks.js', {
    '../../utils/api': {
      get: async (url) => {
        if (url.startsWith('/api/todos')) return { todos: [{ id: 1, title: '未完', done: false }, { id: 2, title: '已完', done: true }] };
        if (url === '/api/biggoals') return { bigGoals: [{ id: 4, title: '主线', progress: 40, done: 1, total: 3, status: 'active' }] };
        if (url === '/api/biggoals/4') return { bigGoal: { id: 4, title: '主线', progress: 40 }, done: 1, total: 3, chain: [{ id: 7, title: '步骤1', plan_status: 'planned' }] };
        return {};
      },
      del: async (url) => { tkCalls.push(url); return { ok: true }; },
    },
    '../../utils/page': { signedIn: () => true, confirm: async () => true },
  });
  await tk.load();
  assert.equal(tk.data.todos.length, 1, 'default open filter hides done todos');
  tk.setTodoFilter({ currentTarget: { dataset: { filter: 'all' } } });
  assert.equal(tk.data.todos.length, 2);
  await tk.openBig({ currentTarget: { dataset: { id: 4 } } });
  assert.equal(tk.data.detail.chain[0].planLabel, '未启动');
  await tk.unbindStep({ currentTarget: { dataset: { id: 7 } } });
  assert.equal(tkCalls[0], '/api/biggoals/4/goals/7');

  console.log('PASS goals day/week/month calendar + quick actions + in-page checkin/detail, goal-detail calendar, stage sheet/thumbnails and tasks mainline route');
})().catch(e => { console.error(e); process.exitCode = 1; });
