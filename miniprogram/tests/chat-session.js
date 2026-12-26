// Offline page lifecycle, controlled HTTP completions and SocketTask events.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync(require.resolve('../miniprogram/pages/chat/chat.js'), 'utf8');
const msg = (id, senderId = 2) => ({ id, senderId, content: 'synthetic' });
const snapshot = (pairId = 7, id = 2) => ({ pairId, partner: { id }, messages: [msg(10, id)] });
const conflict = { status: 409, code: 'CHAT_PAIR_CHANGED' };
const tick = () => new Promise(resolve => setImmediate(resolve));
function harness(initial = snapshot(), options = { partnerId: '2', pairId: '7' }) {
  const sockets = [], posts = [], timers = [];
  const state = { token: 'session-a', snapshot: initial, sockets, posts, timers };
  const api = {
    BASE_URL: 'https://example.invalid',
    get: async url => {
      if (url === '/api/chat') return state.snapshot;
      state.query = url;
      return state.history || { messages: [msg(9)] };
    },
    post: async (url, body) => {
      posts.push({ url, body });
      return url.endsWith('/read') ? state.read : state.send;
    },
  };
  const wx = { connectSocket(o) {
    assert.equal(o.url, 'wss://example.invalid/ws');
    assert.equal(o.header.Cookie, 'fp_token=' + state.token);
    const socket = { close() {}, push(pairId, message, type = 'pair_message') {
      this.Message({ data: JSON.stringify({ type, pairId, message }) });
    } };
    for (const key of ['Open', 'Close', 'Error', 'Message']) socket['on' + key] = f => { socket[key] = f; };
    sockets.push(socket);
    return socket;
  } };
  vm.runInNewContext(source, {
    wx, Page: page => { state.page = page; },
    setTimeout: fn => timers.push(fn), clearTimeout() {},
    require: name => ({
      api, auth: { getToken: () => state.token, getUser: () => ({ id: 1 }) },
      page: { signedIn: () => true }, schedule: {},
    })[name.split('/').pop()],
  });
  const p = state.page;
  p.setData = patch => Object.assign(p.data, patch);
  p.onLoad(options);
  state.ids = () => Array.from(p.data.messages, m => m.id);
  return state;
}

(async () => {
  for (const initial of [snapshot(8), snapshot(7, 3), snapshot(null), snapshot(-1)]) {
    const h = harness(initial);
    await h.page.load();
    assert.match(h.page.data.error, /重新打开/);
    assert.equal(h.posts.length, 0);
  }
  const h = harness(), p = h.page;
  await p.load();
  const socket = h.sockets[0];
  assert.equal(h.posts[0].body.upToId, 10);
  await p.older();
  assert.match(h.query, /before=10&limit=40/);
  assert.match(h.query, /expectedPairId=7/);
  assert.match(h.query, /expectedPartnerId=2/);
  p.data.text = 'first';
  const send = Promise.withResolvers();
  h.send = send.promise;
  const sent = p.send();
  p.data.text = 'second';
  socket.push(8, msg(11));
  socket.push(7, msg(11, 3));
  socket.push(undefined, msg(11));
  socket.push(7, msg(12, 1));
  assert.equal(h.posts.length, 2);
  send.resolve({ message: msg(12, 1) });
  await sent;
  assert.equal(p.data.text, 'second');
  assert.deepEqual(h.ids(), [9, 10, 12]);
  const snap = Promise.withResolvers();
  h.snapshot = snap.promise;
  const refreshing = p.load();
  socket.push(7, msg(13), 'message');
  socket.push(7, msg(14));
  assert.equal(h.posts.at(-1).body.upToId, 14);
  snap.resolve(snapshot());
  await refreshing;
  assert.deepEqual(h.ids(), [9, 10, 12, 13, 14]);
  for (const { body } of h.posts) {
    assert.equal(body.expectedPairId, 7);
    assert.equal(body.expectedPartnerId, 2);
  }
  socket.Close({});
  h.timers.shift()();
  h.sockets[1].Open();
  await tick();
  socket.push(7, msg(15));
  assert.equal(h.ids().includes(15), false);
  h.send = Promise.reject(conflict);
  await p.send();
  assert.equal(p.data.text, '');
  assert.deepEqual(h.ids(), []);
  assert.match(p.data.error, /重新打开/);
  const count = h.posts.length;
  await p.load();
  p.input({ detail: { value: 'blocked' } });
  await p.send();
  h.sockets[1].push(7, msg(16));
  assert.equal(h.posts.length, count);

  const legacy = snapshot();
  delete legacy.pairId;
  const old = harness(legacy);
  await old.page.load();
  old.sockets[0].push(undefined, msg(11));
  assert.deepEqual(old.ids(), [10]);
  old.sockets[0].push(undefined, msg(11), 'message');
  assert.deepEqual(old.ids(), [10, 11]);
  assert.equal(old.posts.at(-1).body.expectedPartnerId, 2);
  assert.ok(!('expectedPairId' in old.posts[0].body));

  const stale = harness(), late = Promise.withResolvers();
  stale.read = late.promise;
  await stale.page.load();
  stale.page.onUnload();
  const fresh = harness(snapshot(8), { partnerId: '2', pairId: '8' });
  await fresh.page.load();
  fresh.page.data.text = 'keep';
  late.reject(conflict);
  stale.sockets[0].push(8, msg(17));
  await tick();
  assert.equal(fresh.page.data.text, 'keep');
  assert.deepEqual(fresh.ids(), [10]);
  fresh.snapshot = snapshot(9);
  await fresh.page.load();
  assert.equal(fresh.page.data.text, '');
  assert.match(fresh.page.data.error, /重新打开/);

  for (const route of ['send', 'history', 'read']) {
    const a = harness(), wait = Promise.withResolvers();
    a[route] = wait.promise;
    await a.page.load();
    a.page.data.text = 'discard';
    if (route === 'send') a.page.send();
    if (route === 'history') a.page.older();
    wait.reject(conflict);
    await tick();
    assert.match(a.page.data.error, /重新打开/);
    assert.deepEqual(a.ids(), []);
  }
  const account = harness(), pending = Promise.withResolvers();
  await account.page.load();
  account.history = pending.promise;
  const older = account.page.older();
  account.page.data.text = 'old';
  account.token = 'session-b';
  pending.resolve({ messages: [msg(8)] });
  await older;
  await account.page.send();
  assert.equal(account.page.data.text, '');
  assert.deepEqual(account.ids(), []);
  assert.equal(account.posts.length, 1);
  console.log('PASS mini chat identity, legacy, WS echo/reconnect, delayed refresh/read/page, 409 and account switch');
})().catch(e => { console.error(e); process.exitCode = 1; });
