// Synthetic-only integration harness. Creates a fresh loopback PG cluster; no
// Docker, production addresses, existing databases or existing files are used.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { openDb, ledgerAdd, tx } = require('../src/db');
const { storeUpload } = require('../src/upload-store');
const { autoApproveOverdue } = require('../src/verify-auto');
const { durableWrite } = require('../src/durable-files');
const root = process.env.CUTOVER_TEST_OUTPUT;
if (!root || fs.existsSync(root)) throw new Error('CUTOVER_TEST_OUTPUT must name a new, dedicated directory');
fs.mkdirSync(root, { recursive: true });
const pgBin = process.env.CUTOVER_PG_BIN;
if (!pgBin) throw new Error('Set CUTOVER_PG_BIN to an existing PG17 bin directory');
const pgPort = Number(process.env.CUTOVER_PG_PORT || 55691);
const port = Number(process.env.CUTOVER_HTTP_PORT || 34691);
const controlPort = port + 1;
const url = `postgres://postgres@127.0.0.1:${pgPort}/fp_cutover_synthetic`;
const token = randomUUID();
const env = { ...process.env, DATABASE_URL: url, DATA_DIR: path.join(root, 'data'), CONTROL_DIR: path.join(root, 'control'),
  FOOTPRINT_CONTROL_TOKEN: token, PORT: String(port), CONTROL_PORT: String(controlPort), HOST: '127.0.0.1',
  DEEPSEEK_API_KEY: '', AI_BASE_URL: 'http://127.0.0.1:9', SIGNUP_OPEN: '0', LOCAL_NO_LOGIN: '' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
let db, server, started = false;
function pg(exe, args) {
  const fd = fs.openSync(path.join(root, 'pg-control.log'), 'a');
  const r = spawnSync(path.join(pgBin, exe + (process.platform === 'win32' ? '.exe' : '')), args,
    { windowsHide: true, stdio: ['ignore', fd, fd] });
  fs.closeSync(fd); assert.equal(r.status, 0, exe);
}
function record(name) { results.push(name); console.log('PASS', name); }
async function request(route, options = {}) {
  const res = await fetch(`http://127.0.0.1:${port}${route}`, options);
  return { status: res.status, data: await res.json() };
}
async function control(method, route) {
  const res = await fetch(`http://127.0.0.1:${controlPort}${route}`, { method, headers: { Authorization: `Bearer ${token}` } });
  return res.json();
}
(async () => {
  pg('initdb', ['-D', path.join(root, 'pg'), '-U', 'postgres', '-A', 'trust', '--encoding=UTF8', '--no-locale']);
  pg('pg_ctl', ['-D', path.join(root, 'pg'), '-l', path.join(root, 'postgres.log'), '-o', `-p ${pgPort} -h 127.0.0.1`, '-w', 'start']);
  started = true;
  const admin = new Pool({ connectionString: `postgres://postgres@127.0.0.1:${pgPort}/postgres` });
  try { await admin.query('CREATE DATABASE fp_cutover_synthetic'); } finally { await admin.end(); }
  db = await require('../src/deletion-journal').withDeletionJournal(env.DATA_DIR, guard => openDb(url, guard));
  const now = new Date().toISOString();
  for (let i = 1; i <= 2; i++) {
    await db.run('INSERT INTO users(nickname,login_name,password_hash,created_at) VALUES(?,?,?,?)', [`synthetic-${i}`, `synthetic-${i}`, 'unused', now]);
    await db.run("INSERT INTO sessions(token,user_id,created_at,expires_at) VALUES(?,?,?,'2099-01-01T00:00:00Z')", [`synthetic-token-${i}`, i, now]);
  }
  const uploads = path.join(env.DATA_DIR, 'uploads');
  const op = { userId: 1, key: randomUUID(), kind: 'evidence', ext: 'png', bytes: Buffer.from('synthetic-image') };
  const replay = await Promise.all(Array.from({ length: 10 }, () => storeUpload(db, uploads, op)));
  assert.equal(new Set(replay.map((x) => x.id)).size, 1);
  await assert.rejects(storeUpload(db, uploads, { ...op, bytes: Buffer.from('different') }), { status: 409 });
  await assert.rejects(storeUpload(db, uploads, { ...op, kind: 'avatar' }), { status: 409 });
  const other = await storeUpload(db, uploads, { ...op, userId: 2 }); assert.notEqual(other.id, replay[0].id);
  const fresh = await storeUpload(db, uploads, { ...op, key: randomUUID() }); assert.notEqual(fresh.id, replay[0].id);
  const legacy1 = await storeUpload(db, uploads, { ...op, key: undefined });
  const legacy2 = await storeUpload(db, uploads, { ...op, key: undefined }); assert.notEqual(legacy1.id, legacy2.id);
  record('concurrent upload replay, content/kind conflict, user isolation, fresh operation, legacy compatibility');
  const badDir = path.join(root, 'not-directory'); fs.writeFileSync(badDir, 'synthetic');
  const before = Number((await db.get('SELECT count(*) AS n FROM uploads')).n);
  await assert.rejects(storeUpload(db, badDir, { ...op, key: randomUUID() }));
  assert.equal(Number((await db.get('SELECT count(*) AS n FROM uploads')).n), before);
  record('file failure rolls back upload row');
  await Promise.all(Array.from({ length: 20 }, (_, n) => ledgerAdd(db, { userId: 1, delta: 1, type: 'synthetic', refId: n })));
  const ledger = await db.all('SELECT * FROM point_ledger WHERE user_id=1 ORDER BY id');
  ledger.forEach((row, i) => assert.equal(row.balance_after, i + 1));
  record('parallel ledger balance snapshots serialize');
  async function verification(points = 7) {
    const g = await db.run(`INSERT INTO goals(owner_id,type,title,start_date,status,total_points,created_at,updated_at)
      VALUES(1,'stage','synthetic goal','2026-01-01','active',?,?,?) RETURNING id`, [points, now, now]);
    return (await db.run(`INSERT INTO verifications(goal_id,submitter_id,reviewer_id,created_at)
      VALUES(?,1,2,'2020-01-01T00:00:00Z') RETURNING id`, [g.id])).id;
  }
  const vid = await verification();
  const counts = await Promise.all(Array.from({ length: 10 }, () => autoApproveOverdue(db)));
  assert.equal(counts.reduce((a, b) => a + b, 0), 1);
  assert.equal(Number((await db.get("SELECT count(*) n FROM point_ledger WHERE type='stage_credit' AND ref_id=?", [vid])).n), 1);
  await ledgerAdd(db, { userId: 1, delta: -7, type: 'stage_reversal', refType: 'verification', refId: vid });
  await assert.rejects(ledgerAdd(db, { userId: 1, delta: 7, type: 'stage_credit', refType: 'verification', refId: vid }), { code: '23505' });
  record('auto approval concurrency and reversal does not release source identity');
  const zero = await verification(0); await autoApproveOverdue(db);
  assert.equal((await db.get('SELECT status FROM verifications WHERE id=?', [zero])).status, 'approved');
  record('zero point approval remains valid');
  durableWrite(path.join(env.CONTROL_DIR, 'maintenance.json'), JSON.stringify({ version: 1, state: 'RUNNING' }));
  const fd = fs.openSync(path.join(root, 'service.log'), 'w');
  server = spawn(process.execPath, [path.join(__dirname, '../src/index.js')], { env, windowsHide: true, stdio: ['ignore', fd, fd] }); fs.closeSync(fd);
  let ready = false;
  for (let n = 0; n < 100; n++) { try { ready = (await request('/healthz')).status === 200; if (ready) break; } catch {} await sleep(100); }
  assert.ok(ready, 'server ready');
  const race = await verification();
  const approved = await Promise.all([
    request(`/api/verifications/${race}/approve`, { method: 'POST', headers: { Cookie: 'fp_token=synthetic-token-2' } }),
    autoApproveOverdue(db), autoApproveOverdue(db),
  ]);
  assert.ok([200, 400, 409].includes(approved[0].status), JSON.stringify(approved));
  assert.equal(Number((await db.get("SELECT count(*) n FROM point_ledger WHERE type='stage_credit' AND ref_id=?", [race])).n), 1);
  record('actual manual HTTP versus automatic approval race');
  const cookie = { Cookie: 'fp_token=synthetic-token-1', 'Content-Type': 'application/octet-stream', 'Idempotency-Key': randomUUID() };
  const first = await request('/api/uploads?ext=png', { method: 'PUT', headers: cookie, body: Buffer.from('http synthetic') });
  const second = await request('/api/uploads?ext=png', { method: 'PUT', headers: cookie, body: Buffer.from('http synthetic') });
  assert.equal(first.status, 200, JSON.stringify(first)); assert.equal(first.data.id, second.data.id);
  record('actual HTTP upload replay');
  await control('POST', '/drain');
  let status;
  for (let n = 0; n < 100; n++) { status = await control('GET', '/status'); if (status.state === 'QUIESCENT') break; await sleep(100); }
  assert.equal(status.state, 'QUIESCENT', JSON.stringify(status));
  const beforeRefusal = await require('../src/export').dumpAll(db);
  const controlBefore = fs.readFileSync(path.join(env.CONTROL_DIR, 'maintenance.json'), 'utf8');
  for (const method of ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']) assert.equal((await request('/api/home', { method })).status, 503);
  const afterMaintenance = await control('GET', '/status');
  assert.equal(afterMaintenance.state, 'QUIESCENT');
  assert.deepEqual(afterMaintenance.unknown, []);
  assert.deepEqual(afterMaintenance.tasks, []);
  assert.equal(afterMaintenance.pools, 0);
  assert.deepEqual(await require('../src/export').dumpAll(db), beforeRefusal);
  assert.equal(fs.readFileSync(path.join(env.CONTROL_DIR, 'maintenance.json'), 'utf8'), controlBefore);
  fs.writeFileSync(path.join(root, 'maintenance-refusal.json'), JSON.stringify(afterMaintenance, null, 2));
  record('full server drain, all-method maintenance, pool closure');
  // Only terminate the harness-owned process after its control plane proves drain.
  const exit = new Promise((r) => server.once('exit', r)); server.kill(); await exit; server = null;
  for (const script of ['check-schema-doc.js', 'check-agent-doc.js', 'flow-v2-check.js']) {
    const result = spawnSync(process.execPath, [path.join(__dirname, script)], { env, windowsHide: true, encoding: 'utf8' });
    fs.writeFileSync(path.join(root, script + '.log'), result.stdout + result.stderr);
    assert.equal(result.status, 0, script); record(script);
  }
})().catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(async () => {
    fs.writeFileSync(path.join(root, 'results.json'), JSON.stringify({ node: process.version, platform: process.platform, passed: results, failed: Boolean(process.exitCode) }, null, 2));
    if (db) await db.pool.end();
    if (server) { console.error('Application retained for investigation; cluster retained. Use authenticated drain before stopping.'); return; }
    if (started) pg('pg_ctl', ['-D', path.join(root, 'pg'), '-m', 'fast', '-w', 'stop']);
  });
