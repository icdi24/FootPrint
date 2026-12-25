// Offline regression for orchard last-action undo and session isolation.
// Uses synthetic in-memory harvest responses; no network, database or real account data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../miniprogram');
const DATE = '2026-12-20';

function event(dataset) { return { currentTarget: { dataset } }; }
function clone(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }

function makeService() {
  const svc = {
    calls: [],
    blocks: new Map([
      [1, { id: 1, title: 'Block A', startMin: 540, durationMin: 30, sourceType: 'todo', sourceId: 11, done: false, revision: 1, wholeAllowed: true, deleted_at: null, returned_at: null }],
      [2, { id: 2, title: 'Block B', startMin: 600, durationMin: 30, sourceType: 'todo', sourceId: 12, done: false, revision: 1, wholeAllowed: false, deleted_at: null, returned_at: null }],
    ]),
    nextToken: 701,
    tokens: new Map(),
    onRequest: null,
  };
  function shape(b) {
    const end = b.startMin + b.durationMin;
    const fmt = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    return {
      id: b.id, date: DATE, startMin: b.startMin, durationMin: b.durationMin, endMin: end,
      time: `${fmt(b.startMin)}–${fmt(end)}`, sourceType: b.sourceType, sourceId: b.sourceId,
      title: b.title, note: '', done: !!b.done, revision: b.revision, remind: false,
      tone: '', label: '', pastEnd: false, sourceOverdue: false, sourceDone: false,
      action: '完成本块', wholeAllowed: !!b.wholeAllowed, remainingMinutes: 30,
      returnedAt: b.returned_at, canReturn: b.sourceType !== 'custom', rescheduled: false,
    };
  }
  svc.harvest = () => {
    const active = [...svc.blocks.values()].filter(b => b.deleted_at == null);
    const returned = [...svc.blocks.values()].filter(b => b.deleted_at != null && b.returned_at != null);
    const done = active.filter(b => b.done).map(shape);
    const pending = active.filter(b => !b.done).map(shape);
    const ret = returned.map(shape);
    return {
      date: DATE, isToday: true, yesterday: '2026-12-19',
      stats: { done: done.length, total: active.length, pending: pending.length, yesterdayPending: 0 },
      pending, others: [], done, yesterdayPending: [], returned: ret,
      returnedInPool: ret, returnedHistory: [],
    };
  };
  svc.schedule = () => ({
    blocks: [...svc.blocks.values()].filter(b => b.deleted_at == null).map(b => ({
      id: b.id, blockDate: DATE, startMin: b.startMin, durationMin: b.durationMin,
      sourceType: b.sourceType, sourceId: b.sourceId, title: b.title, note: '',
      remind: false, done: !!b.done, revision: b.revision,
    })),
    pool: [],
  });
  function fail(status, message) { throw Object.assign(new Error(message), { status }); }
  async function request(method, url, body) {
    svc.calls.push({ method, url, body: clone(body) });
    if (svc.onRequest) {
      const injected = await svc.onRequest(method, url, body);
      if (injected !== undefined) {
        if (injected.error) fail(injected.status || 500, injected.error);
        return clone(injected);
      }
    }
    if (method === 'GET' && url.startsWith('/api/schedule/harvest')) return clone(svc.harvest());
    if (method === 'GET' && url.startsWith('/api/schedule?')) return clone(svc.schedule());
    if (method === 'POST' && url === '/api/schedule/harvest/complete') {
      const b = svc.blocks.get(Number(body.blockId));
      if (!b || b.deleted_at != null) fail(404, '时间块不存在');
      if (Number(body.revision) !== b.revision) fail(409, '该日程已被更新，请刷新后重试');
      if (b.done) fail(409, '该时段已完成');
      const token = svc.nextToken++;
      b.done = true; b.revision += 1;
      svc.tokens.set(token, { kind: 'complete', blockId: b.id, used: false, snapshot: { done: false, deleted_at: null, returned_at: null } });
      return clone({ undoToken: token, data: svc.harvest() });
    }
    if (method === 'POST' && url === '/api/schedule/harvest/return') {
      const b = svc.blocks.get(Number(body.blockId));
      if (!b || b.deleted_at != null) fail(404, '时间块不存在');
      if (Number(body.revision) !== b.revision) fail(409, '该日程已被更新，请刷新后重试');
      if (b.sourceType === 'custom') fail(400, '独立日程不可退回手牌，请改时或完成本块');
      const token = svc.nextToken++;
      const snapshot = { done: b.done, deleted_at: b.deleted_at, returned_at: b.returned_at };
      b.deleted_at = '2026-12-20T10:00:00Z'; b.returned_at = '2026-12-20T10:00:00Z'; b.revision += 1;
      svc.tokens.set(token, { kind: 'return', blockId: b.id, used: false, snapshot });
      return clone({ undoToken: token, data: svc.harvest() });
    }
    if (method === 'POST' && url === '/api/schedule/harvest/undo') {
      const op = svc.tokens.get(Number(body.token));
      if (!op || op.used) fail(409, '撤销已失效或已使用');
      const b = svc.blocks.get(op.blockId);
      if (op.kind === 'complete') {
        if (!b || !b.done) fail(409, '日程已被修改，无法安全撤销');
        b.done = false; b.revision += 1;
      } else {
        if (!b || b.deleted_at == null) fail(409, '日程已被修改，无法安全撤销');
        b.done = op.snapshot.done; b.deleted_at = null; b.returned_at = null; b.revision += 1;
      }
      op.used = true;
      return clone({ data: svc.harvest() });
    }
    if (method === 'POST' && url === '/api/schedule/blocks') return { block: { id: 99 } };
    fail(404, 'synthetic route not found: ' + method + ' ' + url);
  }
  svc.api = {
    get: url => request('GET', url),
    post: (url, body) => request('POST', url, body),
    put: (url, body) => request('PUT', url, body),
    patch: (url, body) => request('PATCH', url, body),
    del: url => request('DELETE', url),
  };
  return svc;
}

async function run() {
  const storage = new Map();
  const events = [];
  const wx = {
    setStorageSync: (k, v) => storage.set(k, v),
    getStorageSync: k => storage.get(k),
    removeStorageSync: k => storage.delete(k),
    showToast: x => events.push(x.title),
    showModal: x => { if (x.success) x.success({ confirm: true, cancel: false }); },
  };
  function load(file, dependencies = {}) {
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
      App: x => { definition = x; },
      Page: x => { definition = x; },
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
  const auth = load('utils/auth.js');
  const ui = { signedIn: () => true, confirm: async () => true };
  function loadSchedule(svc) {
    const sch = load('utils/schedule.js', { './api': svc.api, './auth': auth });
    const page = load('pages/schedule/schedule.js', {
      '../../utils/tabbar':require('../miniprogram/utils/tabbar'),'../../utils/api': svc.api, '../../utils/auth': auth,
      '../../utils/page': ui, '../../utils/schedule': sch,
    });
    return { sch, page };
  }
  function loadOrchard(svc, pageUi = ui) {
    const sch = load('utils/schedule.js', { './api': svc.api, './auth': auth });
    const page = load('pages/orchard/orchard.js', {
      '../../utils/tabbar':require('../miniprogram/utils/tabbar'),'../../utils/api': svc.api, '../../utils/auth': auth,
      '../../utils/page': pageUi, '../../utils/schedule': sch,
    });
    page.data.date = DATE;
    return { sch, page };
  }

  // 1. Complete stores last undo and preserves per-block double undo.
  {
    auth.setSession('token-A', null, null);
    const svc = makeService();
    const { sch, page } = loadOrchard(svc);
    await page.load();
    assert.equal(page.data.canUndoLast, false);
    await page.action(event({ id: 1, action: 'segment' }));
    assert.equal(sch.canUndoLast(), true);
    assert.equal(page.data.canUndoLast, true);
    assert.equal(sch.canUndo(1), true);
    assert.equal(page.data.items.find(x => x.id === 1).canUndo, true);
    assert.deepEqual(svc.calls.find(c => c.url === '/api/schedule/harvest/complete').body, { blockId: 1, revision: 1, mode: 'segment' });
    await page.action(event({ id: 2, action: 'segment' }));
    await page.action(event({ id: 1, action: 'undo' }));
    assert.equal(sch.canUndo(1), false);
    assert.equal(sch.canUndo(2), true);
    assert.equal(sch.canUndoLast(), true);
    assert.equal(page.data.items.find(x => x.id === 1).done, false);
    assert.equal(page.data.items.find(x => x.id === 2).done, true);
    await page.undoLast();
    assert.deepEqual(svc.calls.filter(c => c.url.endsWith('/undo')).map(c => c.body.token), [701, 702]);
    assert.equal(sch.canUndo(2), false);
    assert.equal(sch.canUndoLast(), false);
    assert.equal(page.data.canUndoLast, false);
    assert.equal(page.data.items.find(x => x.id === 2).done, false);
    const tpl = fs.readFileSync(path.join(root, 'pages/orchard/orchard.wxml'), 'utf8');
    assert.match(tpl, /bindtap="undoLast"/);
    assert.ok(tpl.includes('撤销上一步'));

    // Schedule page double-tap complete/undo still uses the same per-block receipt.
    const svc2 = makeService();
    const { sch: sch2, page: schedule } = loadSchedule(svc2);
    schedule.data.date = DATE;
    await schedule.load();
    await schedule.tapBlock(event({ id: 1 }));
    await schedule.tapBlock(event({ id: 1 }));
    assert.equal(sch2.canUndo(1), true);
    assert.equal(schedule.data.blocks.find(x => x.id === 1).done, true);
    await schedule.tapBlock(event({ id: 1 }));
    await schedule.tapBlock(event({ id: 1 }));
    assert.equal(sch2.canUndo(1), false);
    assert.equal(schedule.data.blocks.find(x => x.id === 1).done, false);
    assert.equal(sch2.canUndoLast(), false);
  }

  // 2. Return stores the server receipt for last-action undo.
  {
    auth.setSession('token-A', null, null);
    const svc = makeService();
    const { sch, page } = loadOrchard(svc);
    await page.load();
    await page.action(event({ id: 2, action: 'return' }));
    const retCall = svc.calls.find(c => c.url === '/api/schedule/harvest/return');
    assert.deepEqual(retCall.body, { blockId: 2, revision: 1 });
    assert.equal(sch.canUndoLast(), true);
    assert.equal(page.data.canUndoLast, true);
    assert.equal(sch.canUndo(2), false);
    assert.equal(page.data.returned.find(x => x.id === 2).stateText, '已退回');
    await page.undoLast();
    assert.equal(svc.calls.filter(c => c.url.endsWith('/undo')).at(-1).body.token, 701);
    assert.equal(page.data.returned.some(x => x.id === 2), false);
    assert.equal(page.data.items.some(x => x.id === 2), true);
    assert.equal(sch.canUndoLast(), false);
    assert.equal(page.data.canUndoLast, false);
  }

  // 3. Duplicate submit guard covers the confirm-gated whole mode.
  {
    auth.setSession('token-A', null, null);
    const svc = makeService();
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    let confirms = 0;
    const gatedUi = { signedIn: () => true, confirm: async () => { confirms += 1; await gate; return true; } };
    const { page } = loadOrchard(svc, gatedUi);
    await page.load();
    const first = page.action(event({ id: 1, action: 'whole' }));
    const second = page.action(event({ id: 1, action: 'whole' }));
    assert.equal(confirms, 1);
    assert.equal(page.data.busy, true);
    release();
    await Promise.all([first, second]);
    assert.equal(svc.calls.filter(c => c.url === '/api/schedule/harvest/complete').length, 1);
    assert.equal(page.data.error, '');
    assert.equal(page.data.busy, false);
  }

  // 4. Stale load and stale action responses cannot overwrite a newer session.
  {
    auth.setSession('token-A', null, null);
    const svc = makeService();
    let releaseFirst;
    const firstGate = new Promise(resolve => { releaseFirst = resolve; });
    let firstLoad = true;
    const originalGet = svc.api.get;
    svc.api.get = async url => {
      if (url.startsWith('/api/schedule/harvest') && firstLoad) {
        firstLoad = false;
        const stale = await originalGet(url);
        await firstGate;
        return stale;
      }
      return originalGet(url);
    };
    const { page } = loadOrchard(svc);
    const staleLoad = page.load();
    auth.setSession('token-B', null, null);
    svc.blocks.get(1).title = 'B fresh';
    const freshLoad = page.load();
    await freshLoad;
    assert.equal(page.data.items.find(x => x.id === 1).title, 'B fresh');
    releaseFirst();
    await staleLoad;
    assert.equal(page.data.items.find(x => x.id === 1).title, 'B fresh');
    assert.equal(page.data.canUndoLast, false);

    auth.setSession('token-A', null, null);
    const svc2 = makeService();
    let releaseAction;
    const actionGate = new Promise(resolve => { releaseAction = resolve; });
    let started = false;
    svc2.onRequest = async (method, url) => {
      if (method === 'POST' && url === '/api/schedule/harvest/complete') {
        started = true;
        await actionGate;
      }
    };
    const { sch: staleSch, page: stalePage } = loadOrchard(svc2);
    await stalePage.load();
    const pendingAction = stalePage.action(event({ id: 1, action: 'segment' }));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(started, true);
    auth.setSession('token-B', null, null);
    releaseAction();
    await pendingAction;
    assert.equal(staleSch.canUndoLast(), false);
    assert.equal(staleSch.canUndo(1), false);
    assert.equal(stalePage.data.canUndoLast, false);
    assert.equal(stalePage.data.busy, false);
  }

  // 5. 409 responses surface the conflict and clear invalidated receipts.
  {
    auth.setSession('token-A', null, null);
    const svc = makeService();
    const { sch, page } = loadOrchard(svc);
    await page.load();
    await page.action(event({ id: 1, action: 'segment' }));
    assert.equal(sch.canUndoLast(), true);
    svc.onRequest = async (method, url) => {
      if (method === 'POST' && url === '/api/schedule/harvest/undo') return { status: 409, error: '撤销已失效或已使用' };
    };
    await page.undoLast();
    assert.equal(page.data.error, '撤销已失效或已使用');
    assert.equal(page.data.canUndoLast, false);
    assert.equal(sch.canUndoLast(), false);
    assert.equal(sch.canUndo(1), false);
    assert.equal(page.data.busy, false);
    svc.onRequest = async (method, url) => {
      if (method === 'POST' && url === '/api/schedule/harvest/complete') return { status: 409, error: '该日程已被更新，请刷新后重试' };
    };
    await page.action(event({ id: 2, action: 'segment' }));
    assert.equal(page.data.error, '该日程已被更新，请刷新后重试');
    assert.equal(page.data.canUndoLast, false);
    assert.equal(page.data.busy, false);
  }

  // 6. Logout/account switch clears memory; receipts never persist to storage.
  {
    auth.setSession('token-A', null, null);
    const svc = makeService();
    const { sch, page } = loadOrchard(svc);
    await page.load();
    await page.action(event({ id: 1, action: 'segment' }));
    assert.equal(sch.canUndoLast(), true);
    assert.ok(![...storage.keys()].some(k => /undo|receipt|harvest/i.test(k)));
    assert.ok(![...storage.values()].some(v => String(v) === '701'));
    const reloaded = load('utils/schedule.js', { './api': svc.api, './auth': auth });
    assert.equal(reloaded.canUndoLast(), false);
    assert.equal(reloaded.canUndo(1), false);
    auth.clear();
    assert.equal(sch.canUndoLast(), false);
    assert.equal(sch.canUndo(1), false);
    auth.setSession('token-B', null, null);
    svc.blocks.clear();
    await page.load();
    assert.equal(page.data.canUndoLast, false);
    assert.equal(page.data.items.length, 0);
    assert.equal(page.data.returned.length, 0);
    assert.equal(sch.canUndoLast(), false);
  }

  console.log('PASS: harvest last-action undo, double-undo preservation, duplicate/stale/account guards, 409 handling, in-memory-only receipts');
}

module.exports = { run };

if (require.main === module) {
  run().catch(e => { console.error(e); process.exitCode = 1; });
}
