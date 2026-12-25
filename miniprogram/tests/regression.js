// Offline regression: no network, no database, no real account data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../miniprogram');
const storage = new Map();
const events = [];
const wx = {
  setStorageSync: (k, v) => storage.set(k, v),
  getStorageSync: k => storage.get(k),
  removeStorageSync: k => storage.delete(k),
  switchTab: x => events.push(x.url),
  reLaunch: x => events.push(x.url),
  showToast: x => events.push(x.title),
  showModal: async x => x.success({ confirm: true }),
};
function load(file, dependencies = {}, globals = {}) {
  let definition;
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, file), 'utf8'), {
    module, wx, Promise, setTimeout, clearTimeout, Date,
    require: name => {
      if(name.endsWith('-controller')){const key=name.split('/').pop();const deps={};for(const [k,v]of Object.entries(dependencies))deps[k.replace('../../utils/','./')]=v;return load('utils/'+key+'.js',deps);}
      if(name==='../../utils/timeline')return require('../miniprogram/utils/timeline');
        if(name==='../../utils/schedule-gestures')return load('utils/schedule-gestures.js',{'./timeline':require('../miniprogram/utils/timeline'),'./api':dependencies['../../utils/api'],'./auth':dependencies['../../utils/auth']});
        assert.ok(name in dependencies, `unexpected dependency: ${name}`);
      return dependencies[name];
    },
    App: x => { definition = x; }, Page: x => { definition = x; },
    ...globals,
  }, { filename: file });
  if (!definition) return module.exports;
  definition.data = definition.data ? JSON.parse(JSON.stringify(definition.data)) : {};
  definition.setData = function (update) {
    for (const [k, v] of Object.entries(update)) {
      const keys = k.split('.');
      let target = this.data;
      for (const name of keys.slice(0, -1)) target = target[name] || (target[name] = {});
      target[keys.at(-1)] = v;
    }
  };
  return definition;
}
async function main() {
  const auth = load('utils/auth.js');
  const app = load('app.js', { './utils/auth': auth, './config': { BASE_URL: 'http://127.0.0.1:3000' } });
  const user = { id: 1, username: 'fixture' };
  const login = load('pages/login/login.js', {
    '../../utils/auth': auth,
    '../../utils/tabbar':require('../miniprogram/utils/tabbar'),'../../utils/api': { post: async (url, body) => {
      assert.equal(url, '/api/login');
      assert.equal(body.username, 'fixture');
      return { token: 'test-token', expiresAt: 'test-expiry', user };
    } },
  }, { getApp: () => app });
  login.data.username = 'fixture'; login.data.password = 'fixture-only';
  await login.submit();
  assert.equal(login.data.error, '');
  assert.equal(auth.getToken(), 'test-token');
  assert.equal(auth.getUser(), user);
  assert.equal(app.globalData.user, user);
  assert.equal(events.at(-1), '/pages/schedule/schedule');
  app.globalData.user = null; app.onLaunch();
  assert.equal(app.globalData.user, user);
  app.setUser({ ...user, username: 'updated' });
  assert.equal(auth.getUser().username, 'updated');
  assert.equal(auth.getToken(), 'test-token');
  app.setUser(null);
  assert.equal(auth.getUser(), null);
  assert.equal(app.globalData.user, null);
  assert.equal(auth.getToken(), 'test-token');
  app.setUser(user);
  const me = load('pages/me/me.js', {
    '../../utils/schedule': { formatShanghaiTime: value => value },
    '../../utils/auth': auth, '../../utils/tabbar':require('../miniprogram/utils/tabbar'),'../../utils/api': { post: async () => { throw new Error('offline'); } },
  }, { getApp: () => app });
  me.logout();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(storage.size, 0);
  assert.equal(app.globalData.user, null);
  assert.equal(events.at(-1), '/pages/login/login');

  for (const options of [{}, { goalId: '7' }, { goalId: 'bad' }]) {
    const requests = [];
    const goal = { id: 7 };
    const pending = { id: 11, goal_id: 9 };
    const stage = load('pages/stage/stage.js', { '../../utils/tabbar':require('../miniprogram/utils/tabbar'),'../../utils/api': { get: async url => {
      requests.push(url);
      if (url === '/api/goals/7') return { goal };
      assert.equal(url, '/api/verifications/pending');
      return { verifications: [pending] };
    } } });
    stage.onLoad(options);
    await stage.load();
    assert.equal(stage.data.tab, options.goalId === '7' ? 'submit' : 'pending');
    assert.equal(stage.data.pendings[0], pending);
    assert.equal(stage.data.goal, options.goalId === '7' ? goal : null);
    assert.equal(requests.length, options.goalId === '7' ? 2 : 1);
  }
  const failed = load('pages/stage/stage.js', { '../../utils/tabbar':require('../miniprogram/utils/tabbar'),'../../utils/api': { get: async () => { throw new Error('fixture failure'); } } });
  await failed.load();
  assert.equal(failed.data.loading, false);
  assert.equal(events.at(-1), 'fixture failure');
  const empty = load('pages/stage/stage.js', { '../../utils/tabbar':require('../miniprogram/utils/tabbar'),'../../utils/api': { get: async () => ({ verifications: [] }) } });
  await empty.load(); assert.equal(empty.data.pendings.length, 0);

  const goals = load('pages/goals/goals.js', {
    '../../utils/auth': auth,
    '../../utils/tabbar':require('../miniprogram/utils/tabbar'),'../../utils/api': { get: async () => ({ goals: [
      { id: 1, type: 'daily', status: 'active' },
      { id: 2, type: 'stage', status: 'reviewing' },
    ] }) },
  });
  await goals.load();
  assert.equal(goals.data.daily[0].statusLabel, '进行中');
  assert.equal(goals.data.stage[0].statusLabel, '待验收');
  const template = fs.readFileSync(path.join(root, 'pages/goals/goals.wxml'), 'utf8');
  assert.equal((template.match(/\{\{item.statusLabel\}\}/g) || []).length, 2);
  assert.ok(!template.includes('{{statusLabel}}'));

  const sch = load('utils/schedule.js', { './api': { post: async () => ({}) }, './auth': auth });
  assert.equal(sch.TAP_MS, 280);
  assert.equal(sch.formatShanghaiTime('2026-12-20T01:30:00.000Z'), '2026-12-20 09:30');
  assert.equal(sch.formatShanghaiTime('2026-12-20T18:05:00Z'), '2026-12-21 02:05');
  const nextSlot = sch.findNextSlot('2026-12-20', 30, [{ date: '2026-12-20', startMin: 420, durationMin: 30 }], Date.parse('2026-12-19T22:00:00Z'));
  assert.equal(nextSlot, 450);
  const nextSlotLate = sch.findNextSlot('2026-12-20', 30, [{ date: '2026-12-20', startMin: 420, durationMin: 30 }], Date.parse('2026-12-20T00:00:00Z'));
  assert.equal(nextSlotLate, 480);

  let schCalls = 0;
  const schedule = load('pages/schedule/schedule.js', {
    '../../utils/tabbar':require('../miniprogram/utils/tabbar'),'../../utils/api': { get: async () => ({ blocks: [{ id: 5, title: 'Done block', startMin: 600, durationMin: 30, done: true, revision: 1 }], pool: [] }), post: async () => { schCalls++; return {}; } },
    '../../utils/auth': auth,
    '../../utils/page': { signedIn: () => true, confirm: async () => true },
    '../../utils/schedule': sch,
  });
  schedule.data.date = '2026-12-20';
  await schedule.load();
  schedule.tapBlock({ currentTarget: { dataset: { id: 5 } } });
  schedule.tapBlock({ currentTarget: { dataset: { id: 5 } } });
  assert.equal(schedule.data.error, '');
  assert.equal(schedule.data.editor, null);
  assert.equal(schCalls, 0);
  schedule.tapBlock({ currentTarget: { dataset: { id: 5 } } });
  await new Promise(resolve => setTimeout(resolve, 320));
  assert.equal(schedule.data.editor.id, 5);
  schedule.closeEditor();

  const reminders = load('pages/reminders/reminders.js', {
    '../../utils/auth': auth,
    '../../utils/tabbar':require('../miniprogram/utils/tabbar'),'../../utils/api': {
      get: async () => ({ enabled: true, reminders: [], snoozed: [{ id: 9, title: 'Rem', revision: 1, snoozedUntil: '2026-12-20T02:45:00.000Z' }] }),
    },
    '../../utils/page': { signedIn: () => true },
    '../../utils/schedule': sch,
  });
  await reminders.load();
  assert.equal(reminders.data.snoozed[0].snoozedUntilText, '2026-12-20 10:45');
  assert.match(reminders.data.snoozed[0].snoozedUntilText, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.ok(!reminders.data.snoozed[0].snoozedUntilText.endsWith('Z'));
  const remTpl = fs.readFileSync(path.join(root, 'pages/reminders/reminders.wxml'), 'utf8');
  assert.ok(remTpl.includes('{{item.snoozedUntilText}}'));
  assert.ok(!remTpl.includes('{{item.snoozedUntil}}'));

  const postedBlocks = [];
  const orchard = load('pages/orchard/orchard.js', {
    '../../utils/auth': auth,
    '../../utils/tabbar':require('../miniprogram/utils/tabbar'),'../../utils/api': {
      get: async () => ({
        date: '2099-12-19', isToday: true, stats: { done: 0, total: 0 },
        pending: [], others: [], done: [],
        yesterdayPending: [{ id: 88, title: 'Yesterday item', time: '09:00–09:30', revision: 1, canReturn: true }],
        returnedInPool: [
          { id: 1, title: 'pool returned', sourceType: 'todo', sourceId: 1, durationMin: 30 },
          { id: 2, title: 'pool rescheduled', sourceType: 'daily', sourceId: 2, durationMin: 30, rescheduled: true },
        ],
        returnedHistory: [
          { id: 3, title: 'hist completed', historyState: 'completed' },
          { id: 4, title: 'hist rescheduled', historyState: 'rescheduled' },
          { id: 5, title: 'hist abandoned', historyState: 'abandoned' },
          { id: 6, title: 'hist archived', historyState: 'archived' },
          { id: 7, title: 'hist returned', historyState: 'returned' },
        ],
      }),
      post: async (url, body) => { postedBlocks.push({ url, body }); return { block: { id: 99 } }; },
    },
    '../../utils/page': { signedIn: () => true, confirm: async () => true },
    '../../utils/schedule': sch,
  });
  await orchard.load();
  assert.equal(orchard.data.yesterdayPending.length, 1);
  assert.equal(orchard.data.returned[0].canQuickPlace, true);
  assert.equal(orchard.data.returned[0].nextSlotText, '07:00');
  await orchard.quickPlace({ currentTarget: { dataset: { id: 1 } } });
  assert.equal(postedBlocks[0].url, '/api/schedule/blocks');
  assert.equal(postedBlocks[0].body.start_min, 420);
  assert.equal(JSON.stringify(orchard.data.returned.map(x => [x.id, x.historyState, x.stateText])), JSON.stringify([
    [1, 'returned', '已退回'],
    [2, 'rescheduled', '已重新安排'],
    [3, 'completed', '已完成'],
    [4, 'rescheduled', '已重新安排'],
    [5, 'abandoned', '已放弃'],
    [6, 'archived', '已归档'],
    [7, 'returned', '已退回'],
  ]));

  const wishCalls = [];
  auth.setSession('test-token', user);
  const nowIso = new Date().toISOString();
  const oldIso = new Date(Date.now() - 3 * 3600000).toISOString();
  const wish = load('pages/wish/wish.js', {
    '../../utils/auth': auth,
    '../../utils/schedule': sch,
    '../../utils/tabbar':require('../miniprogram/utils/tabbar'),'../../utils/api': {
      get: async () => ({
        balance: 500,
        items: [{ id: 10, title: 'Headphones', emoji: '🎧', price_cny: 100, points_cost: 1000, description: '', cooldown_days: 0, status: 'active', redeemable: false }],
        redemptions: [
          { id: 21, item_title: 'Fresh', item_emoji: '🎁', status: 'confirmed', points_locked: 100, applied_at: nowIso },
          { id: 22, item_title: 'Expired', item_emoji: '🎁', status: 'confirmed', points_locked: 100, applied_at: oldIso },
        ],
      }),
      put: async (url, body) => { wishCalls.push({ method: 'PUT', url, body }); return { item: { id: 10, ...body } }; },
      del: async (url) => { wishCalls.push({ method: 'DELETE', url }); return { ok: true }; },
    },
  });
  await wish.load();
  assert.equal(wish.data.redemptions[0].canCancel, true);
  assert.equal(wish.data.redemptions[1].canCancel, false);
  wish.editWish({ currentTarget: { dataset: { id: 10 } } });
  assert.equal(wish.data.form.id, 10);
  wish.onField({ currentTarget: { dataset: { field: 'title' } }, detail: { value: 'Headphones v2' } });
  await wish.save();
  assert.equal(wishCalls[0].method, 'PUT');
  assert.equal(wishCalls[0].url, '/api/wish/10');
  wish.deleteWish({ currentTarget: { dataset: { id: 10 } } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(wishCalls[1].method, 'DELETE');
  assert.equal(wishCalls[1].url, '/api/wish/10');

  const config = load('config.js');
  assert.match(config.BASE_URL, /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/);
  const projectConfig = JSON.parse(fs.readFileSync(path.join(root, '../project.config.json'), 'utf8'));
  assert.equal(projectConfig.appid, 'touristappid');
  assert.equal(projectConfig.miniprogramRoot, 'miniprogram/');
  assert.ok(!/wx[0-9a-f]{16}/i.test(JSON.stringify(projectConfig)));
  assert.ok(!/\b\d{1,3}(?:\.\d{1,3}){3}\b/.test(JSON.stringify(projectConfig)));
  assert.ok(!/appsecret|secret/i.test(fs.readFileSync(path.join(root, 'config.js'), 'utf8')));
  console.log('PASS: login/logout, session restore, stage with/without/invalid goalId, empty/error states, goal status bindings, config placeholders');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
