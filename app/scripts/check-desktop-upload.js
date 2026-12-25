// Fresh synthetic loopback database only. Executes complete HTTP-served browser
// scripts, including object-property overrides, against the real upload route.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { once } = require('node:events');
const { execFileSync } = require('node:child_process');
const express = require('express');
const { openDb } = require('../src/db');

async function main() {
  const url = new URL(process.env.CAMPUS_TEST_DATABASE_URL);
  assert.equal(url.hostname, '127.0.0.1');
  assert.match(url.pathname, /^\/campus_test_\d+$/);
  assert.equal(url.search, '');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-upload-'));
  process.env.DATA_DIR = dir;
  const db = await openDb(url.href);
  let server;
  try {
    assert.equal((await db.all('SELECT id FROM users')).length, 0);
    for (const id of [1, 2]) await db.run(
      "INSERT INTO users(id,login_name,nickname,password_hash,created_at) VALUES (?, ?, ?, 'disabled', ?)",
      [id, 'upload-fixture-' + id, 'upload-fixture-' + id, new Date().toISOString()]);
    const users = await db.all('SELECT * FROM users ORDER BY id');
    const app = express();
    app.use((req, res, next) => { req.user = users[Number(req.headers['x-fixture-user'] || 1) - 1]; next(); });
    app.use('/api', require('../src/routes/ops')(db, dir));
    // Optional negative control serves the exact frozen candidate script.
    if (process.argv.includes('--frozen-control')) app.get('/web/api.js', (req, res) => {
      res.type('js').send(execFileSync('git', ['show', 'b2b405cb51f40b63cd5d6d06cdc4991acab641a0:public/web/api.js']));
    });
    app.use(express.static(path.resolve(__dirname, '../../public')));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    const requests = [];
    let dropResponse = false, user = 1;
    const window = new EventTarget();
    const context = vm.createContext({ window, FP: { url: p => base + p, cred: 'include' },
      crypto: globalThis.crypto, Uint8Array, AbortController, Event,
      CustomEvent: class extends Event { constructor(type, options) { super(type); this.detail = options?.detail; } },
      localStorage: { setItem() {} },
      fetch: async (address, options) => {
        const call = { key: options.headers['Idempotency-Key'], user, kind: new URL(address).searchParams.get('kind') };
        requests.push(call);
        const response = await fetch(address, { ...options, headers: { ...options.headers, 'x-fixture-user': String(user) } });
        call.status = response.status;
        call.receipt = await response.clone().json();
        if (dropResponse) { dropResponse = false; throw new TypeError('synthetic response lost after server commit'); }
        return response;
      } });
    for (const script of ['/js/activity-evidence.js', '/web/api.js']) {
      const response = await fetch(base + script);
      assert.equal(response.status, 200);
      vm.runInContext(await response.text(), context, { filename: script });
    }
    const api = window.FP_API;
    const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    const file = new File([bytes], 'evidence.png', { type: 'image/png' });
    const rows = () => db.all('SELECT * FROM uploads ORDER BY id');
    dropResponse = true;
    await assert.rejects(api.upload(file, 'evidence'));
    assert.equal((await rows()).length, 1);
    const retry = await api.upload(file, 'evidence');
    assert.ok(requests[0].key, 'actual loaded upload must send Idempotency-Key');
    assert.equal(requests[0].key, requests[1].key);
    assert.equal(requests[0].receipt.id, retry.id);
    assert.equal((await rows()).length, 1);
    console.log('PASS lost HTTP response retries same operation: one row and receipt');
    const next = await api.upload(file, 'evidence');
    assert.notEqual(next.id, retry.id);
    assert.notEqual(requests[1].key, requests[2].key);
    const other = await api.upload(new File([bytes], 'evidence.png', { type: 'image/png' }), 'evidence');
    assert.notEqual(other.id, next.id);
    assert.equal((await rows()).length, 3);
    console.log('PASS successful next operation and separate File remain distinct');
    dropResponse = true;
    await assert.rejects(api.upload(file, 'evidence'));
    const evidenceKey = requests.at(-1).key;
    await api.upload(file, 'avatar');
    assert.notEqual(requests.at(-1).key, evidenceKey);
    await api.upload(file, 'evidence');
    assert.equal(requests.at(-1).key, evidenceKey);
    assert.equal((await rows()).length, 5);
    console.log('PASS independent kinds do not replace pending retry key');
    dropResponse = true;
    await assert.rejects(api.upload(file, 'evidence'));
    const previousKey = requests.at(-1).key;
    api.invalidateSession(); user = 2;
    await api.upload(file, 'evidence');
    assert.notEqual(requests.at(-1).key, previousKey);
    assert.equal((await rows()).at(-1).user_id, 2);
    console.log('PASS session switch starts a fresh operation for the new user');
    const abort = new AbortController(); abort.abort();
    await assert.rejects(api.upload(file, 'evidence', abort.signal));
    assert.equal((await rows()).length, 7);
    console.log('PASS college queue cancellation signal prevents upload');
    const files = fs.readdirSync(path.join(dir, 'uploads'));
    assert.equal(files.length, 7);
    for (const row of await rows()) assert.deepEqual(fs.readFileSync(path.join(dir, 'uploads', row.id + '.' + row.ext)), bytes);
    console.log('PASS real HTTP rows and durable files agree: 7 rows, 7 files');
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await db.pool.end();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
