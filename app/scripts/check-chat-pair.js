// CUTOVER_PG_BIN=<PG17 bin> node app/scripts/check-chat-pair.js
// 每次新建本机临时集群，不接收外部库地址。保留现场，report.json 仅含合成数据统计。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');
const express = require('express');
const { WebSocket } = require('ws');
const { openDb } = require('../src/db');
const { createSession, COOKIE_NAME } = require('../src/auth');

const bin = process.env.CUTOVER_PG_BIN;
assert(bin, 'Set CUTOVER_PG_BIN to PG17 bin');
const host = '127.0.0.1';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-chat-pair-'));
const cluster = path.join(root, 'pg');
const report = { checks: [], http: {}, pushes: {} };
const pass = name => { report.checks.push(name); console.log('PASS', name); };
function pg(tool, ...args) {
  return execFileSync(path.join(bin, tool + (process.platform === 'win32' ? '.exe' : '')), args,
    { windowsHide: true, encoding: 'utf8', stdio: tool === 'pg_ctl' ? ['ignore', 'ignore', 'inherit'] : 'pipe' });
}

async function until(check) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await sleep(5);
  }
  throw Error('Timeout: ' + check);
}

// 同一临时集群下的独立空库。保留原 54 项矩阵中的无 expectedPairId 调用，不启动定时任务。
async function checkMatrix(url) {
  const db = await openDb(url);
  let server;
  try {
    await require('../src/points').ensureSettings(db);
    const app = express();
    app.use(express.json(), require('../src/middleware').makeMiddleware(db).attachUser);
    app.get('/healthz', (req, res) => res.json({ ok: true }));
    for (const route of ['auth', 'goals', 'wish', 'partner', 'ops', 'biggoals', 'todos', 'schedule',
      'schedule-assistant', 'harvest', 'pair', 'chat', 'groups', 'campus']) {
      app.use('/api', require('../src/routes/' + route)(db, process.env.DATA_DIR));
    }
    server = app.listen(0, host);
    await once(server, 'listening');
    const matrix = await require('./compat-matrix')({ base: 'http://' + host + ':' + server.address().port });
    report.matrix = matrix.map(({ area, name, pass }) => ({ area, name, pass }));
    assert.equal(matrix.length, 54);
    assert.deepEqual(report.matrix.filter(test => !test.pass), []);
    assert.deepEqual(await db.get(
      'SELECT COUNT(*)::int AS total, COUNT(read_at)::int AS seen FROM pair_messages'), { total: 1, seen: 1 });
    pass('compat-matrix 54/54, two fresh registrations and first-pair legacy message actually read');
  } finally {
    server?.close();
    await db.pool.end();
  }
}

async function checkLegacyMigration(url) {
  let db = await openDb(url);
  let server;
  const registerApp = express();
  registerApp.use(express.json(), require('../src/middleware').makeMiddleware(db).attachUser);
  registerApp.use('/api', require('../src/routes/auth')(db));
  server = registerApp.listen(0, host);
  await once(server, 'listening');
  const base = 'http://' + host + ':' + server.address().port;
  const users = [];
  for (const name of ['OldA', 'OldB', 'OldC']) {
    const response = await fetch(base + '/api/register', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: name, password: 'LegacyPass-' + name }),
    });
    assert.equal(response.status, 200);
    const data = await response.json();
    users.push({ id: data.user.id, token: data.token });
  }
  await db.run("DELETE FROM settings WHERE key LIKE 'chat_first_pair_v1:%'");
  await db.run('UPDATE users SET partner_id = ? WHERE id = ?', [users[1].id, users[0].id]);
  await db.run('UPDATE users SET partner_id = ? WHERE id = ?', [users[0].id, users[1].id]);
  server.close();
  await db.pool.end();
  const env = { ...process.env, DATABASE_URL: url, DATA_DIR: path.join(root, 'legacy-data'), CONTROL_DIR: root };
  execFileSync(process.execPath, [path.join(__dirname, 'migrate-multi.js')], { env, windowsHide: true, encoding: 'utf8' });
  db = await openDb(url);
  const marker = async id => (await db.get('SELECT value FROM settings WHERE key = ?', ['chat_first_pair_v1:' + id]))?.value;
  assert.equal(await marker(users[0].id), 'closed');
  assert.equal(await marker(users[1].id), 'closed');
  assert.equal(await marker(users[2].id), undefined);
  await db.run("DELETE FROM settings WHERE key = ?", ['chat_first_pair_v1:' + users[0].id]);
  await db.pool.end();
  execFileSync(process.execPath, [path.join(__dirname, 'migrate-multi.js')], { env, windowsHide: true, encoding: 'utf8' });
  db = await openDb(url);
  assert.equal(await marker(users[0].id), 'closed');

  const app = express();
  app.use(express.json(), require('../src/middleware').makeMiddleware(db).attachUser);
  for (const route of ['auth', 'pair', 'chat']) app.use('/api', require('../src/routes/' + route)(db));
  server = http.createServer(app);
  const { wss } = require('../src/ws').initWs(server, db);
  server.listen(0, host);
  await once(server, 'listening');
  const api = async (u, route, body, status = 200) => {
    const response = await fetch('http://' + host + ':' + server.address().port + '/api/' + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: 'Bearer ' + u.token, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, status, route + ' ' + response.status + ' ' + JSON.stringify(data));
    return data;
  };
  const [a, b, c] = users;
  const ws = [];
  for (const u of [a, c]) {
    const socket = new WebSocket('ws://' + host + ':' + server.address().port + '/ws', {
      headers: { cookie: COOKIE_NAME + '=' + u.token },
    });
    socket.events = [];
    socket.on('message', data => socket.events.push(JSON.parse(data)));
    await once(socket, 'open');
    ws.push(socket);
  }
  await api(b, 'pair/unbind', {});
  const invite = await api(a, 'pair/invite', {});
  await api(c, 'pair/join', { code: invite.code });
  await api(a, 'pair/request/' + invite.code + '/approve', {});
  const before = await db.get('SELECT COUNT(*)::int AS n FROM pair_messages');
  const blocked = await api(a, 'chat/messages', { content: 'old content-only draft' }, 409);
  assert.equal(blocked.code, 'CHAT_PAIR_CHANGED');
  await sleep(100);
  const after = await db.get('SELECT COUNT(*)::int AS n FROM pair_messages');
  assert.equal(after.n, before.n);
  assert.deepEqual(ws.map(socket => socket.events.length), [0, 0]);
  report.legacyMigration = { oldAuth: true, migratedPairMarkers: 'closed', blocked: blocked.code,
    rowsBefore: before.n, rowsAfter: after.n, wsFrames: ws.map(socket => socket.events.length) };
  for (const socket of ws) socket.terminate();
  wss.close();
  server.close();
  await db.pool.end();
  pass('old auth registration, partner_id migration, unbind and re-pair blocks content-only with zero rows and WS');
}

async function run() {
  console.log('Evidence', root);
  assert.match(pg('postgres', '--version'), /PostgreSQL\) 17\./);
  process.env.DATA_DIR = path.join(root, 'data');
  process.env.CONTROL_DIR = root;
  process.env.LOCAL_NO_LOGIN = '0';
  process.env.SIGNUP_OPEN = '1';
  process.env.DEEPSEEK_API_KEY = '';
  process.env.AI_BASE_URL = 'http://127.0.0.1:9';
  fs.writeFileSync(path.join(root, 'maintenance.json'), JSON.stringify({ version: 1, state: 'MAINTENANCE' }));
  require('../src/log').init(path.join(root, 'logs'));
  const role = 'chat_' + randomUUID().replaceAll('-', '');
  const probe = http.createServer().listen(0, host);
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  pg('initdb', '-D', cluster, '-U', role, '-A', 'trust', '--encoding=UTF8', '--no-locale');
  pg('pg_ctl', '-D', cluster, '-l', path.join(root, 'pg.log'), '-o', '-h ' + host + ' -p ' + port, '-w', 'start');
  let db, server, wss;
  try {
    db = await openDb('postgres://' + role + '@' + host + ':' + port + '/postgres');
    report.pg = (await db.get('SHOW server_version')).server_version;
    assert.match(report.pg, /^17\./);
    // ws 模块按进程维护连接表，矩阵须在定向测试建立任何 WS 会话之前跑完。
    await db.exec('CREATE DATABASE chat_matrix');
    await checkMatrix('postgres://' + role + '@' + host + ':' + port + '/chat_matrix');
    await db.exec('CREATE DATABASE legacy_matrix');
    await checkLegacyMigration('postgres://' + role + '@' + host + ':' + port + '/legacy_matrix');
    const app = express();
    app.use(express.json(), require('../src/middleware').makeMiddleware(db).attachUser);
    for (const name of ['auth', 'pair', 'hall', 'chat']) app.use('/api', require('../src/routes/' + name)(db));
    const errors = [];
    app.use((err, req, res, next) => { errors.push(err.code); res.status(500).json({ error: 'internal' }); });
    server = http.createServer(app);
    ({ wss } = require('../src/ws').initWs(server, db));
    server.listen(0, host);
    await once(server, 'listening');
    const base = host + ':' + server.address().port;
    const accounts = [];
    for (const label of 'ABCDEFGHIJKLMNOPQRSTUV') {
      const name = 'Test' + label;
      let id, token;
      if ('ABCDEJMUV'.includes(label)) {
        const response = await fetch('http://' + base + '/api/register', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': '127.0.0.' + (accounts.length + 1) },
          body: JSON.stringify({ username: name, password: randomUUID(), avatar: '🐾' }),
        });
        assert.equal(response.status, 200);
        const data = await response.json();
        id = data.user.id;
        token = data.token;
      } else {
        // 直接插入模拟旧库/导入账号，时间和 ID 即使更晚，也不能推定为新注册。
        ({ id } = await db.run(
          "INSERT INTO users(nickname, login_name, password_hash, created_at) VALUES (?, ?, 'disabled', ?) RETURNING id",
          [name, name, new Date().toISOString()]));
        ({ token } = await createSession(db, id));
      }
      const cookie = COOKIE_NAME + '=' + token;
      const ws = new WebSocket('ws://' + base + '/ws', { headers: { cookie } });
      const events = [];
      ws.on('message', data => events.push(JSON.parse(data)));
      await once(ws, 'open');
      await until(() => [...wss.clients].some(s => s.userId === id));
      accounts.push({ name, id, cookie, ws, events });
    }
    const [a, b, c, d, e, f, g, h, i, j, k, l, m, n, o, p, q, r, s, t, u, v] = accounts;
    const marker = async account => (await db.get('SELECT value FROM settings WHERE key = ?',
      ['chat_first_pair_v1:' + account.id]))?.value;
    const api = async (u, route, body, status = 200) => {
      const response = await fetch('http://' + base + '/api/' + route, {
        method: body === undefined ? 'GET' : 'POST', signal: AbortSignal.timeout(5000),
        headers: { cookie: u?.cookie || '', 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      report.http[response.status] = (report.http[response.status] || 0) + 1;
      assert.equal(response.status, status, route + ' returned ' + response.status + ' ' + data.error);
      if (status === 409 && route.startsWith('chat/')) {
        assert.equal(data.code, 'CHAT_PAIR_CHANGED');
        assert.match(data.error, /刷新|升级/);
        assert.equal(data.messages, undefined);
      }
      return data;
    };
    const open = u => api(u, 'chat');
    const send = (u, content, ids, status) => api(u, 'chat/messages', { ...ids, content }, status);
    const read = (u, ids, status) => api(u, 'chat/read', ids, status);
    const page = (u, ids, status) => api(u, 'chat/messages?' + new URLSearchParams(ids), undefined, status);
    const bind = async (u, v) => {
      const { code } = await api(u, 'pair/invite', {});
      await api(v, 'pair/join', { code });
      const { pairId } = await api(u, 'pair/request/' + code + '/approve', {});
      const snap = await open(u);
      assert.equal(snap.pairId, pairId);
      assert.deepEqual(snap.partner, { id: v.id, nickname: v.name, avatar: '🐾' });
      assert.deepEqual(snap.messages, []);
      return pairId;
    };
    const ids = (pair, other) => ({ expectedPairId: pair, expectedPartnerId: other.id });
    const rows = () => db.all('SELECT * FROM pair_messages ORDER BY id');
    // 客户端收到 pong 时，服务端此前写入这条连接的帧已全部到达。
    const flush = async () => Promise.all(accounts.map(async u => {
      const pong = once(u.ws, 'pong', { signal: AbortSignal.timeout(2000) });
      u.ws.ping();
      await pong;
    }));
    const expected = new Map(accounts.map(u => [u, []]));
    function delivery(from, to, pairId, message, unread, changed = []) {
      assert.equal(message.senderId, from.id);
      for (const u of [from, to]) {
        const type = changed.includes(u) ? 'pair_message' : 'message';
        const evt = { type, pairId, message };
        if (u === to) evt.unread = unread;
        expected.get(u).push(evt);
      }
    }
    async function verify() {
      await flush();
      const actual = await rows();
      assert.equal(actual.length * 2, [...expected.values()].flat().length);
      for (const u of accounts) {
        const byId = (x, y) => x.message.id - y.message.id;
        assert.deepEqual([...u.events].sort(byId), [...expected.get(u)].sort(byId), u.name);
        for (const { pairId, message } of u.events) {
          const row = actual.find(m => m.id === message.id);
          assert.equal(row.pair_id, pairId);
          assert.equal(row.sender_id, message.senderId);
          assert.equal(row.content, message.content);
        }
      }
    }
    async function reject(u, context, before, status = 409) {
      const saved = await rows();
      await send(u, 'stale draft', context, status);
      await read(u, context, status);
      await page(u, { before, ...context }, status);
      assert.deepEqual(await rows(), saved);
      await verify();
    }

    await api(null, 'chat', undefined, 401);
    assert.deepEqual(await open(a), { partner: null, pairId: null, messages: [], unread: 0 });
    await send(a, 'no partner', {}, 400);
    assert.deepEqual(await read(a, {}), { ok: true });
    assert.deepEqual(await page(a, { before: 5 }), { messages: [] });
    await reject(a, ids(1, b), 5);
    await reject(s, {}, 5);
    assert.equal(await marker(s), undefined);
    assert.match(await marker(a), /^0:0:/);
    pass('unauthenticated, unpaired and stale session');

    const ab = await bind(a, b);
    assert.ok((await marker(a)).startsWith(ab + ':' + b.id + ':'));
    assert.ok((await marker(b)).startsWith(ab + ':' + a.id + ':'));
    const old = ids(ab, b);
    // 模拟旧库非建组事件，即使带正的组号也不能误伤首次配对。
    await db.run("INSERT INTO pair_events(pair_id,user_id,action,created_at) VALUES (987,?,'pair_request',?)",
      [a.id, new Date().toISOString()]);
    await send(a, ' ', old, 400);
    await send(a, 'x'.repeat(2001), old, 400);
    for (const key of ['expectedPairId', 'expectedPartnerId']) {
      for (const value of ['', 0, -1, 1.2, false, null, '1e0', ' 1', '9007199254740992']) {
        await reject(a, { [key]: value }, 5, 400);
      }
      for (const value of [[ab], {}, true]) await send(a, 'bad id', { [key]: value }, 400);
      await api(a, 'chat/messages?' + key + '=1&' + key + '=1', undefined, 400);
    }
    await reject(a, { ...old, expectedPartnerId: c.id }, 5);
    await reject(a, { ...old, expectedPairId: ab + 1 }, 5);
    pass('invalid IDs fail closed, either expectation independently enforced');

    const first = (await send(a, '  legacy  ', {})).message;
    assert.equal(first.content, 'legacy');
    delivery(a, b, ab, first, 1);
    const batch = await Promise.all(Array.from({ length: 42 }, async (_, i) =>
      (await send(b, 'item' + i, i % 2 ? ids(ab, a) : { expectedPartnerId: a.id })).message));
    batch.sort((x, y) => x.id - y.id);
    batch.forEach((m, i) => delivery(b, a, ab, m, i + 1));
    const snapshot = await open(a);
    assert.equal(snapshot.unread, 42);
    assert.deepEqual(snapshot.messages, batch.slice(2));
    assert.deepEqual((await page(a, { before: batch[2].id })).messages, [first, ...batch.slice(0, 2)]);
    const [history] = await Promise.all([
      page(a, { before: batch[2].id, limit: 2, ...old }), read(a, { upToId: batch[40].id }),
    ]);
    assert.deepEqual(history.messages.map(m => m.id), batch.slice(0, 2).map(m => m.id));
    assert.equal((await open(a)).unread, 1);
    assert.equal((await open(b)).unread, 1);
    assert.deepEqual((await rows()).filter(m => !m.read_at).map(m => m.id), [first.id, batch[41].id]);
    await verify();
    pass('first pair legacy send and read, 42 concurrent sends, exact dual WS counts, paging and read boundary');

    await api(b, 'pair/unbind', {});
    assert.equal(await marker(a), 'closed');
    assert.equal(await marker(b), 'closed');
    await reject(a, old, batch[2].id);
    const ac = await bind(a, c);
    assert.equal(await marker(a), 'closed');
    const fresh = ids(ac, c);
    const incoming = (await send(c, 'current', {})).message;
    delivery(c, a, ac, incoming, 1, [a]);
    await reject(a, {}, batch[2].id);
    await reject(a, old, incoming.id + 1);
    await reject(a, { expectedPartnerId: c.id }, incoming.id + 1);
    await read(a, { upToId: incoming.id }, 409);
    assert.equal((await open(a)).unread, 1);
    const reply = (await send(a, 'current reply', fresh)).message;
    delivery(a, c, ac, reply, 1, [a]);
    assert.deepEqual((await page(a, { before: reply.id, ...fresh })).messages, [incoming]);
    await read(a, { ...fresh, upToId: incoming.id });
    assert.equal((await open(a)).unread, 0);
    assert.equal((await open(c)).unread, 1);
    await verify();
    pass('passive re-pair blocks old draft, cursor and automatic read, current reply and per-account WS types');

    await api(a, 'pair/unbind', {});
    const ac2 = await bind(a, c);
    assert.notEqual(ac2, ac);
    await reject(a, fresh, reply.id);
    await reject(c, { expectedPartnerId: a.id }, reply.id);
    await reject(a, {}, reply.id);
    const current = (await send(a, 'second pair', { expectedPairId: ac2 })).message;
    delivery(a, c, ac2, current, 1, [a, c]);
    await verify();
    pass('same partner new pair, both sides require pair ID, both receive pair_message');

    await api(e, 'hall', { note: 'test' });
    const invite = await api(d, 'hall/invite', { toUserId: e.id });
    await api(e, 'hall/invite/' + invite.id + '/accept', {});
    const hallPair = (await open(d)).pairId;
    const hallMsg = (await send(d, 'first hall', {})).message;
    delivery(d, e, hallPair, hallMsg, 1);
    await read(e, { upToId: hallMsg.id });
    await verify();
    await api(d, 'pair/unbind', {});
    const de = await bind(d, e);
    await reject(e, {}, current.id);
    await reject(d, {}, current.id);
    pass('new account hall first pair compatibility and passive re-pair without prior outgoing messages');

    // 旧迁移直接插入双方成员，不写建组事件。
    const now = new Date().toISOString();
    async function migrate(left, right) {
      const migrated = await db.run("INSERT INTO pairs(status, created_at) VALUES ('active', ?) RETURNING id", [now]);
      await db.run('INSERT INTO pair_members(pair_id, user_id, joined_at) VALUES (?, ?, ?), (?, ?, ?)',
        [migrated.id, left.id, now, migrated.id, right.id, now]);
      return migrated.id;
    }
    // 模拟升级前只记主动解绑的数据库，F 只有发信证据，G 只有主动解绑证据。
    async function oldUnbind(pairId, actor) {
      await db.run('DELETE FROM pair_members WHERE pair_id = ?', [pairId]);
      await db.run("UPDATE pairs SET status = 'dissolved', dissolved_at = ? WHERE id = ?", [now, pairId]);
      await db.run("INSERT INTO pair_events(pair_id,user_id,action,created_at) VALUES (?,?,'unbind',?)",
        [pairId, actor.id, now]);
    }
    const migrated = await migrate(f, g);
    await reject(f, {}, current.id);
    const beforeMigration = (await send(f, 'legacy history', ids(migrated, g))).message;
    delivery(f, g, migrated, beforeMigration, 1, [f, g]);
    await oldUnbind(migrated, g);
    const fg = await bind(f, g);
    await reject(f, {}, beforeMigration.id);
    await reject(g, {}, beforeMigration.id);
    const afterMigration = (await send(g, 'after', ids(fg, f))).message;
    delivery(g, f, fg, afterMigration, 1, [f, g]);
    await verify();
    pass('migrated pair without join events, sender history and unbind-only history');

    const silent = await migrate(h, i);
    const oldWindow = await open(h);
    assert.equal(oldWindow.partner.id, i.id);
    assert.deepEqual(oldWindow.messages, []);
    await api(i, 'pair/unbind', {});
    const audit = pairId => db.all('SELECT user_id, action FROM pair_events WHERE pair_id = ? ORDER BY user_id, id', [pairId]);
    assert.deepEqual(await audit(silent), [
      { user_id: h.id, action: 'former_member' }, { user_id: i.id, action: 'unbind' },
    ]);
    assert.equal((await audit(ab)).some(row => row.action === 'former_member'), false);
    const hj = await bind(h, j);
    await send(h, 'intended for I', {}, 409);
    assert.deepEqual((await open(j)).messages, []);
    const fromJ = (await send(j, 'for H', {})).message;
    delivery(j, h, hj, fromJ, 1, [h]);
    await reject(h, {}, fromJ.id + 1);
    await reject(h, { expectedPartnerId: j.id }, fromJ.id + 1);
    await reject(h, ids(silent, i), fromJ.id + 1);
    assert.equal((await open(h)).unread, 1);
    await read(h, ids(hj, j));
    const fromH = (await send(h, 'for J', ids(hj, j))).message;
    delivery(h, j, hj, fromH, 1, [h]);
    await verify();
    report.silent = { previous: silent, current: hj, audit: await audit(silent), staleStatus: 409,
      staleRows: (await rows()).filter(row => row.content === 'intended for I').length,
      oldPartnerFrames: i.events.length, hTypes: h.events.map(x => x.type), jTypes: j.events.map(x => x.type) };
    pass('silent passive account stale draft blocked, no false active unbind, per-account WS and guarded read');

    const addGoal = async (user, status) => (await db.get(
      `INSERT INTO goals(owner_id,title,start_date,status,created_at,updated_at)
       VALUES (?, 'synthetic', ?, ?, ?, ?) RETURNING id, pair_id`, [user.id, now.slice(0, 10), status, now, now]));
    // 升级前只有触发器留下的目标归属，另测无组记录、错误的 reviewer 归因及同名文本。
    const kl = await migrate(k, l);
    const goal = await addGoal(k, 'active');
    assert.equal(goal.pair_id, kl);
    await db.run("INSERT INTO verifications(goal_id,submitter_id,reviewer_id,status,created_at) VALUES (?,?,?,'cancelled',?)",
      [goal.id, k.id, m.id, now]);
    await oldUnbind(kl, l);
    await db.run("UPDATE pair_events SET detail = '与 M 解绑' WHERE pair_id = ?", [kl]);
    assert.equal((await addGoal(m, 'active')).pair_id, null);
    const km = await bind(k, m);
    await reject(k, {}, fromH.id);
    const fromM = (await send(m, 'first pair', {})).message;
    delivery(m, k, km, fromM, 1, [k]);
    await verify();
    pass('old account with business history restricted, new first partner compatible');

    // 升级前 S 被动解绑，没有任何历史记录可用。T 也没有注册标记。
    const lost = await migrate(s, t);
    await oldUnbind(lost, t);
    assert.deepEqual(await db.all('SELECT id FROM pair_events WHERE user_id = ?', [s.id]), []);
    const st = await bind(s, t);
    assert.equal(await marker(s), undefined);
    await reject(s, {}, fromM.id);
    await reject(s, { expectedPartnerId: t.id }, fromM.id);
    const guarded = (await send(t, 'guarded', ids(st, s))).message;
    delivery(t, s, st, guarded, 1, [s, t]);
    await reject(s, { upToId: guarded.id }, guarded.id + 1);
    assert.equal((await open(s)).unread, 1);
    await read(s, ids(st, t));
    assert.equal((await open(s)).unread, 0);
    await verify();
    pass('missing old passive history, no expected ID stays 409, both WS recipients use pair_message');

    const uv = await bind(u, v);
    await db.run("UPDATE settings SET value = 'corrupt' WHERE key = ?", ['chat_first_pair_v1:' + u.id]);
    await db.run("UPDATE settings SET value = '0:0:wrong' WHERE key = ?", ['chat_first_pair_v1:' + v.id]);
    await reject(u, {}, guarded.id);
    await reject(v, {}, guarded.id);
    const invalid = (await send(u, 'invalid markers', ids(uv, v))).message;
    delivery(u, v, uv, invalid, 1, [u, v]);
    await verify();
    pass('invalid markers stay restricted even for freshly registered users');

    const leftover = await migrate(q, r);
    await db.run('DELETE FROM pair_members WHERE pair_id = ? AND user_id = ?', [leftover, r.id]);
    assert.equal((await api(q, 'pair/status')).paired, false);
    assert.equal((await api(q, 'pair/status')).paired, false);
    assert.deepEqual(await audit(leftover), [{ user_id: q.id, action: 'former_member' }]);
    assert.equal((await db.get('SELECT status FROM pairs WHERE id = ?', [leftover])).status, 'dissolved');
    await bind(q, r);
    await reject(q, {}, fromM.id);
    pass('single-member cleanup records actual remaining member once without assuming the other identity');

    // 单侧 seed，另一侧没有建组或发信证据。
    const seeded = await migrate(n, o);
    await db.run("INSERT INTO pair_events(pair_id,user_id,action,created_at) VALUES (?,?,'seed',?)",
      [seeded, o.id, now]);
    // 在本次测试池的事务提交点制造 SQL 错误，确保写入回滚且没有提前推送。
    const connect = db.pool.connect;
    const beforeMarkers = await db.all('SELECT * FROM settings ORDER BY key');
    let injected = false;
    db.pool.connect = function (callback) {
      if (callback) return connect.call(this, callback); // middleware 的 pool.query
      return connect.call(this).then(client => ({
        query(sql, ...args) {
          if (sql === 'COMMIT') {
            injected = true;
            return client.query('SELECT 1 / 0');
          }
          return client.query(sql, ...args);
        },
        release: broken => client.release(broken),
      }));
    };
    try {
      await send(d, 'must roll back', ids(de, e), 500);
      await api(o, 'pair/unbind', {}, 500);
      await api(j, 'pair/unbind', {}, 500);
      await api(null, 'register', { username: 'rollback-user', password: randomUUID() }, 500);
    } finally {
      db.pool.connect = connect;
    }
    assert(injected);
    assert.deepEqual(errors, Array(4).fill('22012'));
    assert.deepEqual(await db.all('SELECT * FROM settings ORDER BY key'), beforeMarkers);
    assert.equal(await db.get("SELECT id FROM users WHERE login_name = 'rollback-user'"), undefined);
    assert.equal((await open(j)).pairId, hj);
    assert.equal((await open(n)).pairId, seeded);
    assert.deepEqual(await audit(seeded), [{ user_id: o.id, action: 'seed' }]);
    await verify();
    pass('commit failure rolls back registration, markers, message, unbind and passive history');

    const blocked = fragment => until(async () => (await db.get(
      "SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE ?", ['%' + fragment + '%'])));
    const gate = await db.pool.connect();
    try {
      // 锁住历史表，确认旧端首配读写和受保护账号的冲突响应都不再依赖业务表扫描。
      await gate.query('BEGIN');
      await gate.query('LOCK TABLE pair_events, goals, point_ledger, user_profiles, check_ins IN ACCESS EXCLUSIVE MODE');
      const fast = (await send(j, 'no history scan', {})).message;
      delivery(j, h, hj, fast, 1, [h]);
      await send(h, 'still restricted', {}, 409);
      await page(j, { before: fast.id });
      await read(j, { upToId: fast.id });
      await gate.query('COMMIT');
      await verify();
      pass('chat works with history, goals, user profiles, check-ins and ledger locked');

      // 让发信拿到成员锁后停在消息表，确认真实 unbind 的成员锁正在等待。
      await gate.query('BEGIN');
      await gate.query('LOCK TABLE pair_messages IN ACCESS EXCLUSIVE MODE');
      const pending = send(d, 'before unbind', ids(de, e));
      await blocked('pair_messages');
      const unbind = api(e, 'pair/unbind', {});
      await blocked('WHERE m.pair_id = $1 ORDER BY m.user_id FOR UPDATE');
      await gate.query('COMMIT');
      const [{ message }] = await Promise.all([pending, unbind]);
      delivery(d, e, de, message, 1, [d, e]);
      await verify();
      assert.equal((await open(d)).pairId, null);
      pass('send wins, real unbind waits for members, only committed old pair receives WS');

      // 反序：先删成员但暂不提交，让旧发信、分页、已读在成员锁上等待。
      const saved = await rows();
      await gate.query('BEGIN');
      await gate.query('DELETE FROM pair_members WHERE pair_id = $1', [ac2]);
      await gate.query("UPDATE pairs SET status = 'dissolved' WHERE id = $1", [ac2]);
      const requests = [
        send(c, 'after unbind', ids(ac2, a), 409),
        page(c, { ...ids(ac2, a), before: current.id + 1 }, 409),
        read(c, ids(ac2, a), 409),
        open(c),
      ];
      await until(async () => (await db.get(
        "SELECT COUNT(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%pair_members%'")).n === 4);
      await gate.query('COMMIT');
      const responses = await Promise.all(requests);
      assert.deepEqual(responses.at(-1), { partner: null, pairId: null, unread: 0, messages: [] });
      assert.deepEqual(await rows(), saved);
      await verify();
      pass('unbind wins, three blocked requests return 409 without effects and snapshot is unpaired');
    } finally {
      await gate.query('ROLLBACK');
      gate.release();
    }
    assert.equal((await db.get('SELECT COUNT(*)::int AS n FROM point_ledger')).n, 0);

    // 暂停已查到旧组号的真实解绑请求。另一端先解绑，N 再与 P 配对并产生在途事项。
    const get = db.get;
    const paused = Promise.withResolvers();
    const resume = Promise.withResolvers();
    db.get = async (sql, args) => {
      const row = await get(sql, args);
      if (sql === 'SELECT pair_id FROM pair_members WHERE user_id = ?' && args[0] === n.id) {
        db.get = get;
        paused.resolve(row.pair_id);
        await resume.promise;
      }
      return row;
    };
    const staleUnbind = api(n, 'pair/unbind', {}, 409);
    let np, stage, review, redemption;
    try {
      assert.equal(await Promise.race([paused.promise, staleUnbind]), seeded);
      await api(o, 'pair/unbind', {});
      assert.deepEqual(await audit(seeded), [
        { user_id: n.id, action: 'former_member' }, { user_id: o.id, action: 'seed' }, { user_id: o.id, action: 'unbind' },
      ]);
      np = await bind(n, p);
      await reject(n, {}, fromM.id);
      stage = await addGoal(n, 'reviewing');
      review = await db.run('INSERT INTO verifications(goal_id,submitter_id,reviewer_id,created_at) VALUES (?,?,?,?) RETURNING id',
        [stage.id, n.id, p.id, now]);
      redemption = await db.run(
        `INSERT INTO redemptions(wish_item_id,user_id,points_locked,status,applied_at,confirmed_at)
         VALUES (1,?,7,'confirmed',?,?) RETURNING id`, [p.id, now, now]);
      await db.run(
        `INSERT INTO point_ledger(user_id,delta,balance_after,type,created_at)
         VALUES (?,10,10,'checkin',?), (?,-7,3,'redeem_lock',?)`, [p.id, now, p.id, now]);
    } finally {
      db.get = get;
      resume.resolve();
    }
    await staleUnbind;
    assert.equal((await open(n)).pairId, np);
    assert.equal((await open(p)).partner.id, n.id);
    const statuses = () => db.get(
      `SELECT g.status AS goal, v.status AS review, r.status AS redemption
       FROM goals g JOIN verifications v ON g.id = v.goal_id CROSS JOIN redemptions r
       WHERE v.id = ? AND r.id = ?`, [review.id, redemption.id]);
    assert.deepEqual(await statuses(), { goal: 'reviewing', review: 'pending', redemption: 'confirmed' });
    assert.equal((await db.get('SELECT COUNT(*)::int AS n FROM point_ledger')).n, 2);
    assert.deepEqual(await api(n, 'pair/unbind', {}), {
      ok: true, pairId: np, formerPartner: p.name, cancelledVerifications: 1, refunded: 1,
    });
    assert.deepEqual(await statuses(), { goal: 'active', review: 'cancelled', redemption: 'cancelled' });
    assert.deepEqual(await db.all("SELECT user_id,pair_id,delta FROM point_ledger WHERE type = 'redeem_refund'"),
      [{ user_id: p.id, pair_id: np, delta: 7 }]);
    report.balance = await db.get(
      'SELECT SUM(delta)::int AS total, (array_agg(balance_after ORDER BY id DESC))[1] AS last FROM point_ledger WHERE user_id = ?',
      [p.id]);
    assert.deepEqual(report.balance, { total: 10, last: 10 });
    assert.deepEqual(errors, Array(4).fill('22012'));
    pass('seeded pair, delayed unbind cannot affect new pair, actual unbind cancels and refunds once');
    report.messages = await db.all(
      'SELECT pair_id, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE read_at IS NULL)::int AS unread FROM pair_messages GROUP BY pair_id ORDER BY pair_id');
    for (const { name, events } of accounts) {
      report.pushes[name] = { message: events.filter(x => x.type === 'message').length,
        pair_message: events.filter(x => x.type === 'pair_message').length };
    }
  } finally {
    if (wss) {
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    }
    server?.close();
    await db?.pool.end();
    pg('pg_ctl', '-D', cluster, '-m', 'fast', '-w', 'stop');
  }
  fs.writeFileSync(path.join(root, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ http: report.http, messages: report.messages, balance: report.balance }));
}

run().catch(err => { console.error(err); process.exitCode = 1; });
