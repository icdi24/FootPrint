// Dedicated synthetic PG only. Existing output paths are refused; no Docker.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const { Lifecycle } = require('../src/lifecycle');
// Independent synthetic cases share a process; reset only the unconfigured
// test singleton between cases. Production has no HOLD-reset API.
function freshFixture() {
  const { lifecycle } = require('../src/lifecycle');
  assert.equal(lifecycle.file, undefined);
  lifecycle.state = 'RUNNING'; lifecycle.unknown = [];
}
const { readDeletionJournal, withDeletionJournal } = require('../src/deletion-journal');
const { openDb } = require('../src/db');
const { reapplyHistoryDeletions, clearHistory } = require('../src/agent/history-privacy');
const { restoreFromJson, dumpAll } = require('../src/export');
const root = process.env.CUTOVER_TEST_OUTPUT;
assert.ok(root && !fs.existsSync(root), 'Require a new isolated evidence directory');
assert.ok(process.env.CUTOVER_PG_BIN, 'Require existing PG17 bin');
fs.mkdirSync(root, { recursive: true });
const port = Number(process.env.CUTOVER_PG_PORT || 55761);
const url = `postgres://postgres@127.0.0.1:${port}/fp_journal_synthetic`;
const results = [];
const pass = name => { results.push(name); console.log('PASS', name); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function pg(name, args) {
  const fd = fs.openSync(path.join(root, 'pg.log'), 'a');
  const p = spawnSync(path.join(process.env.CUTOVER_PG_BIN, name + (process.platform === 'win32' ? '.exe' : '')), args,
    { windowsHide: true, stdio: ['ignore', fd, fd] });
  fs.closeSync(fd); assert.equal(p.status, 0, name);
}
let db, started = false;
(async () => {
  for (const kind of ['unknown', 'late-task', 'failure', 'timeout', 'success']) {
    const l = new Lifecycle(); let resolve, reject;
    l.pool({ end: () => new Promise((a, b) => { resolve = a; reject = b; }) });
    const drained = l.drain(kind === 'timeout' ? 40 : 1000);
    await sleep(0);
    if (kind === 'unknown') l.holdUnknown('late commit');
    if (kind === 'late-task') l.ticket('late failure accounting')();
    if (kind === 'failure') reject(new Error('pool closure failed'));
    else if (kind !== 'timeout') resolve();
    assert.equal((await drained).state, kind === 'success' ? 'QUIESCENT' : 'DRAIN_TIMEOUT_HOLD');
    if (kind === 'timeout') { resolve(); await sleep(10); assert.equal(l.state, 'DRAIN_TIMEOUT_HOLD'); }
    assert.equal((await l.drain()).state, l.state);
    pass('pool close race: ' + kind);
  }
  pg('initdb', ['-D', path.join(root, 'pg'), '-U', 'postgres', '-A', 'trust', '--encoding=UTF8', '--no-locale']);
  pg('pg_ctl', ['-D', path.join(root, 'pg'), '-l', path.join(root, 'postgres.log'), '-o', `-p ${port} -h 127.0.0.1`, '-w', 'start']); started = true;
  const admin = new Pool({ connectionString: `postgres://postgres@127.0.0.1:${port}/postgres` });
  try { await admin.query('CREATE DATABASE fp_journal_synthetic'); } finally { await admin.end(); }
  const dir = path.join(root, 'data'); fs.mkdirSync(dir);
  const journalFile = path.join(dir, 'privacy-deletions.jsonl');
  const e = { userId: 1, userCreatedAt: '2026-01-01T00:00:00.000Z', sessionId: 1, generation: 2, throughMessageId: 3, clearedAt: '2026-01-02T00:00:00.000Z' };
  const write = entries => fs.writeFileSync(journalFile, entries.map(x => JSON.stringify(x)).join('\n') + '\n');
  // Every conflicting CLI invocation targets an empty synthetic DB: no DDL allowed.
  const empty = new Pool({ connectionString: url });
  const backup = path.join(root, 'empty.json'); fs.writeFileSync(backup, JSON.stringify({ app: 'footprint', tables: {} }));
  for (const field of ['throughMessageId', 'clearedAt']) for (const reversed of [false, true]) {
    const other = { ...e, [field]: field === 'throughMessageId' ? 9 : '2026-01-03T00:00:00.000Z' };
    write(reversed ? [other, e] : [e, other]); const before = fs.readFileSync(journalFile, 'utf8');
    for (const script of ['migrate-cutover.js', 'restore.js']) {
      fs.mkdirSync(path.join(root, 'control'), { recursive: true });
      fs.writeFileSync(path.join(root, 'control/maintenance.json'), JSON.stringify({ version: 1, state: 'MAINTENANCE' }));
      const r = spawnSync(process.execPath, [path.join(__dirname, script), backup], { windowsHide: true, encoding: 'utf8',
        env: { ...process.env, DATABASE_URL: url, DATA_DIR: dir, CONTROL_DIR: path.join(root, 'control'), FOOTPRINT_OFFLINE_MIGRATION: '1' } });
      assert.equal(r.status, 1); assert.match(r.stderr, /Conflicting privacy journal/);
      assert.equal(Number((await empty.query("SELECT count(*) n FROM information_schema.tables WHERE table_schema='public'")).rows[0].n), 0);
    }
    let calls = 0; const fake = { get() { calls++; }, pool: { connect() { calls++; } } };
    freshFixture();
    await assert.rejects(reapplyHistoryDeletions(fake, dir), /Conflicting/);
    freshFixture();
    await assert.rejects(restoreFromJson(fake, fs.readFileSync(backup, 'utf8'), dir), /Conflicting/);
    assert.equal(calls, 0); assert.equal(fs.readFileSync(journalFile, 'utf8'), before);
    assert.deepEqual(fs.readdirSync(dir), ['privacy-deletions.jsonl']);
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'control/maintenance.json'))).state, 'DRAIN_TIMEOUT_HOLD');
    const startupControl = path.join(root, `startup-${field}-${reversed}`); fs.mkdirSync(startupControl);
    fs.writeFileSync(path.join(startupControl, 'maintenance.json'), JSON.stringify({ version: 1, state: 'RUNNING' }));
    // Only suppress the listening control socket so failed startup exits naturally.
    const startupCode = `require(${JSON.stringify(path.resolve(__dirname, '../src/control-server'))}).startControl=()=>{};require(${JSON.stringify(path.resolve(__dirname, '../src/index'))})`;
    const startup = spawnSync(process.execPath, ['-e', startupCode], { windowsHide: true, encoding: 'utf8',
      env: { ...process.env, DATABASE_URL: url, DATA_DIR: dir, CONTROL_DIR: startupControl, DEEPSEEK_API_KEY: '', AI_BASE_URL: 'http://127.0.0.1:9' } });
    assert.equal(startup.status, 1); assert.match(startup.stderr, /Conflicting privacy journal/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(startupControl, 'maintenance.json'))).state, 'DRAIN_TIMEOUT_HOLD');
    pass(`conflict ${field} reversed=${reversed}: CLI DDL=0, replay/restore calls=0, journal preserved`);
  }
  await empty.end();
  freshFixture();
  write([e, e]); assert.equal(readDeletionJournal(dir).length, 1);
  await assert.rejects(withDeletionJournal(dir, async guard => {
    await assert.rejects(new Promise((resolve, reject) => {
      // Separate async context/process proves the on-disk lease, not nesting reuse.
      const code = `require(${JSON.stringify(path.resolve(__dirname, '../src/deletion-journal'))}).withDeletionJournal(${JSON.stringify(dir)},async()=>{}).then(()=>process.exit(0),()=>process.exit(7))`;
      const r = spawnSync(process.execPath, ['-e', code], { windowsHide: true });
      r.status === 7 ? reject(new Error('lease blocked')) : resolve();
    }), /lease blocked/);
    write([e, e, { ...e, generation: 3 }]); assert.throws(() => guard.assertCurrent(), /changed after preflight/);
    write([e, e]);
  }), /HOLD/);
  freshFixture();
  pass('exact duplicates and lease exclusion plus preflight mutation detection');
  db = await withDeletionJournal(dir, guard => openDb(url, guard));
  await db.run('INSERT INTO users(id,nickname,login_name,password_hash,created_at) VALUES(1,?,?,?,?)', ['synthetic', 'synthetic', 'unused', e.userCreatedAt]);
  await db.run('INSERT INTO zoowy_sessions(id,user_id,generation,created_at,updated_at) VALUES(1,1,1,?,?)', [e.userCreatedAt, e.userCreatedAt]);
  for (const id of [1, 3, 9]) await db.run("INSERT INTO zoowy_messages(id,user_id,session_id,role,content,created_at) VALUES(?,1,1,'user',?,?)", [id, 'synthetic ' + id, e.userCreatedAt]);
  const snapshot = JSON.stringify({ app: 'footprint', tables: await dumpAll(db) });
  await restoreFromJson(db, snapshot, dir);
  assert.deepEqual((await db.all('SELECT id FROM zoowy_messages ORDER BY id')).map(x => x.id), [9]);
  assert.equal((await db.get('SELECT generation FROM zoowy_sessions WHERE id=1')).generation, 2);
  await reapplyHistoryDeletions(db, dir);
  assert.deepEqual((await db.all('SELECT id FROM zoowy_messages ORDER BY id')).map(x => x.id), [9]);
  // Reused user ids with a different creation identity must not delete new content.
  write([{ ...e, userCreatedAt: '2025-01-01T00:00:00.000Z', generation: 4, throughMessageId: 99 }]);
  await reapplyHistoryDeletions(db, dir);
  assert.equal(Number((await db.get('SELECT count(*) n FROM zoowy_messages')).n), 1);
  pass('actual PG restore, duplicate replay idempotence, boundary and reused user identity');
  write([]);
  await db.run('UPDATE zoowy_sessions SET generation=0 WHERE id=1');
  await db.exec("CREATE FUNCTION synthetic_reject_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic rollback'; END $$");
  await db.exec('CREATE TRIGGER synthetic_reject_delete BEFORE DELETE ON zoowy_messages FOR EACH ROW EXECUTE FUNCTION synthetic_reject_delete()');
  await assert.rejects(clearHistory(db, 1, dir), /synthetic rollback/);
  const pending = fs.readFileSync(journalFile, 'utf8');
  assert.equal(readDeletionJournal(dir)[0].generation, 1);
  assert.equal((await db.get('SELECT generation FROM zoowy_sessions WHERE id=1')).generation, 0);
  await db.exec('DROP TRIGGER synthetic_reject_delete ON zoowy_messages');
  for (const id of [10, 11, 12]) await db.run("INSERT INTO zoowy_messages(id,user_id,session_id,role,content,created_at) VALUES(?,1,1,'user','synthetic later',?)", [id, e.userCreatedAt]);
  await assert.rejects(clearHistory(db, 1, dir), /HOLD/);
  freshFixture(); // Separate test: even without the process HOLD, pending intent vetoes.
  await assert.rejects(clearHistory(db, 1, dir), /Unresolved privacy journal intent/);
  assert.equal(fs.readFileSync(journalFile, 'utf8'), pending);
  assert.equal(Number((await db.get('SELECT count(*) n FROM zoowy_messages')).n), 4);
  const pendingSnapshot = JSON.stringify({ app: 'footprint', tables: await dumpAll(db) });
  freshFixture(); // Synthetic authorization of recovery, not a production resume.
  await restoreFromJson(db, pendingSnapshot, dir);
  assert.deepEqual((await db.all('SELECT id FROM zoowy_messages ORDER BY id')).map(x => x.id), [10, 11, 12]);
  assert.equal((await clearHistory(db, 1, dir)).generation, 2);
  assert.equal(Number((await db.get('SELECT count(*) n FROM zoowy_messages')).n), 0);
  await restoreFromJson(db, pendingSnapshot, dir);
  assert.equal(Number((await db.get('SELECT count(*) n FROM zoowy_messages')).n), 0);
  assert.equal((await db.get('SELECT generation FROM zoowy_sessions WHERE id=1')).generation, 2);
  pass('real DELETE rollback preserves pending intent, second clear refuses, explicit recovery then generation 2 restores correctly');
  await db.exec('CREATE DATABASE security_cutover');
  const security = spawnSync(process.execPath, [path.join(__dirname, 'check-agent-security.js')], {
    windowsHide: true, encoding: 'utf8', env: { ...process.env, SECURITY_TEST_DATABASE_URL: url.replace('fp_journal_synthetic', 'security_cutover'),
      DATA_DIR: path.join(root, 'security-data'), DEEPSEEK_API_KEY: '', AI_BASE_URL: 'http://127.0.0.1:9' } });
  fs.writeFileSync(path.join(root, 'security.log'), security.stdout + security.stderr);
  assert.equal(security.status, 0, 'formal agent security'); pass('formal agent security');
})().catch(e => { console.error(e); process.exitCode = 1; })
  .finally(async () => {
    if (db) await db.pool.end();
    if (started) pg('pg_ctl', ['-D', path.join(root, 'pg'), '-m', 'fast', '-w', 'stop']);
    fs.writeFileSync(path.join(root, 'results.json'), JSON.stringify({ node: process.version, platform: process.platform, passed: results, failed: Boolean(process.exitCode) }, null, 2));
  });
