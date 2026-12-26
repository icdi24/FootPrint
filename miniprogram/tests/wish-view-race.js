// Deterministic offline replay of both wish entry points. No network or native UI.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = file => fs.readFileSync(require.resolve('../miniprogram/' + file), 'utf8');
const event = dataset => ({ currentTarget: { dataset } });
const tick = () => new Promise(resolve => setImmediate(resolve));
const mine = { balance: 120, items: [{ id: 7, points_cost: 10, redeemable: true }, { id: 8 }] };

function fixture(embedded) {
  const requests = [], modals = [], deletes = [];
  const auth = { getToken: () => 'synthetic' };
  const api = {
    get: url => new Promise((resolve, reject) => requests.push({ url, resolve, reject })),
    del: url => deletes.push(url),
  };
  const mod = {};
  vm.runInNewContext(read('utils/wish-controller.js'), {
    module: mod, require: name => ({ './api': api, './auth': auth, './schedule': {} })[name],
    wx: { showModal: opts => modals.push(opts), showToast() {} },
  });
  let page, panel, host;
  if (embedded) {
    vm.runInNewContext(read('pages/lixing/lixing.js'), {
      Page: def => { host = def; }, require: name => name.endsWith('/auth') ? auth : { sync() {} },
    });
    host.setData = patch => Object.assign(host.data, patch);
    host.onShow();
    host.tab(event({ sub: 'wish' }));
    vm.runInNewContext(read('components/wish-panel/index.js'), {
      Component: def => { panel = def; }, require: () => mod.exports,
    });
    page = { ...panel.methods, data: panel.data, triggerEvent(name, detail) {
      assert.equal(name, 'swipechange');
      host.onWishSwipe({ detail });
    } };
  } else {
    vm.runInNewContext(read('pages/wish/wish.js'), {
      Page: def => { page = def; }, require: () => mod.exports,
    });
  }
  page.setData = patch => {
    Object.assign(page.data, patch);
    if (panel && 'swipeId' in patch) panel.observers.swipeId.call(page, patch.swipeId);
  };
  function next(url) {
    const request = requests.shift();
    assert.equal(request?.url, url);
    return request;
  }
  return { page, next, requests, modals, deletes, hidden: () => embedded ? host.data.wishSwiping : !!page.data.swipeId };
}

async function replay(embedded) {
  const { page, next, requests, hidden, modals, deletes } = fixture(embedded);
  const d = page.data;
  const change = view => page.switchView(event({ view }));
  const touch = (x, id = 7, version = d.listVersion, identifier = 1) => ({
    ...event({ id, version }), touches: [{ clientX: x, clientY: 360, identifier }],
  });
  function cleared(loading, failed = false) {
    assert.equal(d.loading, loading);
    assert.equal(d.loadError, failed);
    assert.equal(d.balance, null);
    assert.equal(d.balanceYuan, null);
    assert.equal(d.items.length + d.redemptions.length, 0);
    assert.equal(page.swipe, null);
    assert.equal(d.swipeId, null);
    assert.equal(d.swipeOffset, 0);
    assert.equal(hidden(), false);
  }
  function open() {
    page.swipeStart(touch(277));
    page.swipeMove(touch(95));
    page.swipeEnd(touch(95));
    assert.equal(d.swipeOffset, -148);
    assert.equal(hidden(), true);
  }
  async function back() {
    const loading = change('mine');
    cleared(true);
    next('/api/wish').resolve(mine);
    await loading;
    assert.equal(d.balanceYuan, 12);
  }

  await back();
  open();
  const old = touch(95);
  const failed = change('partner');
  cleared(true);
  next('/api/pair/status').reject(Error('503'));
  await failed;
  cleared(false, true);
  assert.equal(d.error, '');
  const retry = page.retryLoad();
  page.retryLoad();
  cleared(true);
  next('/api/pair/status').resolve({ partner: { id: 9 } });
  await tick();
  next('/api/wish?user=9').reject(Error('offline'));
  await retry;
  cleared(false, true);
  const empty = page.retryLoad();
  next('/api/pair/status').resolve({ partner: { id: 9 } });
  await tick();
  next('/api/wish?user=9').resolve({ items: [] });
  await empty;
  cleared(false);

  await back();
  page.swipeStart(touch(277));
  const partner = change('partner');
  cleared(true);
  next('/api/pair/status').resolve({ partner: { id: 9 } });
  await tick();
  next('/api/wish?user=9').resolve({ items: [{ id: 10 }] });
  await partner;
  page.swipeMove(old);
  page.swipeEnd(old);
  page.swipeStart(touch(277, 10));
  assert.equal(page.swipe, null);
  assert.equal(hidden(), false);

  await back();
  page.deleteWish(touch(277));
  const first = change('partner'), lateStatus = next('/api/pair/status');
  const second = change('partner');
  next('/api/pair/status').resolve({ partner: { id: 9 } });
  await tick();
  const lateList = next('/api/wish?user=9');
  await back();
  await modals.shift().success({ confirm: true });
  assert.equal(deletes.length, 0);
  lateStatus.resolve({ partner: { id: 9 } });
  lateList.reject(Error('late 503'));
  await Promise.all([first, second]);
  assert.equal(d.balance, 120);
  assert.equal(d.loadError, false);
  assert.equal(requests.length, 0);

  // Same wish ID after remount, unrelated card, and unrelated finger.
  for (const stale of [old, touch(95, 99)]) {
    for (const action of ['swipeStart', 'cardTap', 'editWish', 'deleteWish', 'redeem']) page[action](stale);
    assert.equal(page.swipe, null);
    assert.equal(d.showForm, false);
    assert.equal(d.redeemModal, null);
    assert.equal(modals.length, 0);
  }
  page.swipeStart(touch(277));
  for (const stale of [old, touch(95, 8), touch(95, 7, d.listVersion, 2)]) {
    page.swipeMove(stale);
    page.swipeEnd(stale);
    page.swipeCancel(stale);
    assert.equal(page.swipe.id, 7);
    assert.equal(d.swipeOffset, 0);
  }
  page.swipeMove(touch(95));
  page.swipeCancel(touch(95));
  assert.equal(hidden(), false);
  open();
  page.swipeStart(touch(95));
  page.swipeMove(touch(277));
  page.swipeEnd(touch(277));
  assert.equal(hidden(), false);

  open();
  const slow = page.load(), staleMine = next('/api/wish');
  cleared(true);
  d.error = 'synthetic form validation';
  const fresh = page.load();
  next('/api/wish').reject(Error('offline'));
  await fresh;
  staleMine.resolve(mine);
  await slow;
  cleared(false, true);
  assert.equal(d.error, 'synthetic form validation');
  const recovered = page.retryLoad();
  next('/api/wish').resolve(mine);
  await recovered;
  open();
  assert.equal(requests.length, 0);

  const template = read(embedded ? 'components/wish-panel/index.wxml' : 'pages/wish/wish.wxml');
  assert.match(template, /!loading && !loadError[^>]*wish-balance/);
  assert.match(template, /wx:elif="{{loadError}}"[^>]*wish-load-error[\s\S]*bindtap="retryLoad"[\s\S]*<block wx:else>[\s\S]*!items.length/);
  for (const action of ['cardTap', 'editWish', 'deleteWish', 'redeem']) {
    assert.ok(template.split('\n').some(line => line.includes('data-version="{{listVersion}}"') && line.includes('tap="' + action + '"')));
  }
  console.log('PASS', embedded ? 'embedded' : 'standalone', 'wish switch, 503, retry, empty, stale requests and card events, dock recovery');
}

(async () => {
  for (const embedded of [false, true]) await replay(embedded);
})().catch(err => { console.error(err); process.exitCode = 1; });
