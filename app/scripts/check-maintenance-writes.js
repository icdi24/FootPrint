// Synthetic local PG only; refuse existing evidence directories.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const root = process.env.CUTOVER_TEST_OUTPUT;
assert.ok(root && !fs.existsSync(root));
assert.ok(process.env.CUTOVER_PG_BIN);
fs.mkdirSync(root, { recursive: true });
const port = Number(process.env.CUTOVER_PG_PORT || 55781);
const url = `postgres://postgres@127.0.0.1:${port}/fp_guard_synthetic`;
const control = path.join(root, 'control'), data = path.join(root, 'data');
fs.mkdirSync(control);
const stateFile = path.join(control, 'maintenance.json');
const backup = path.join(root, 'empty.json');
fs.writeFileSync(backup, JSON.stringify({ app: 'footprint', tables: {} }));
const env = { ...process.env, DATABASE_URL: url, CONTROL_DIR: control, DATA_DIR: data, FOOTPRINT_OFFLINE_MIGRATION: '1',
  DEEPSEEK_API_KEY: '', AI_BASE_URL: 'http://127.0.0.1:9' };
const results = []; let pool, started = false;
const pass = name => { results.push(name); console.log('PASS', name); };
function pg(name, args) {
  const fd = fs.openSync(path.join(root, 'pg.log'), 'a');
  const r = spawnSync(path.join(process.env.CUTOVER_PG_BIN, name + (process.platform === 'win32' ? '.exe' : '')), args,
    { windowsHide: true, stdio: ['ignore', fd, fd] }); fs.closeSync(fd); assert.equal(r.status, 0);
}
function child(args) { return spawnSync(process.execPath, args, { env, windowsHide: true, encoding: 'utf8' }); }
function state(value) { fs.writeFileSync(stateFile, JSON.stringify({ version: 1, state: value })); }
function cli(name) { return child([path.join(__dirname, name), backup]); }
(async () => {
  pg('initdb', ['-D', path.join(root, 'pg'), '-U', 'postgres', '-A', 'trust', '--encoding=UTF8', '--no-locale']);
  pg('pg_ctl', ['-D', path.join(root, 'pg'), '-l', path.join(root, 'postgres.log'), '-o', `-p ${port} -h 127.0.0.1`, '-w', 'start']); started = true;
  const admin = new Pool({ connectionString: `postgres://postgres@127.0.0.1:${port}/postgres` });
  try { await admin.query('CREATE DATABASE fp_guard_synthetic'); } finally { await admin.end(); }
  pool = new Pool({ connectionString: url });
  for (const current of ['DRAIN_TIMEOUT_HOLD', 'RUNNING', 'DRAINING', 'BROKEN', 'MISSING']) {
    if (current === 'MISSING') fs.unlinkSync(stateFile); else state(current);
    for (const script of ['migrate-cutover.js', 'restore.js']) {
      const r = cli(script); assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.ok(!r.stdout.includes('migration complete'));
      assert.equal(Number((await pool.query("SELECT count(*) n FROM information_schema.tables WHERE table_schema='public'")).rows[0].n), 0);
      assert.equal(fs.existsSync(data), false, 'no journal lease, backup or logs before veto');
    }
    pass(`CLI ${current}: reject before DDL/files`);
  }
  const src = path.resolve(__dirname, '../src');
  state('DRAIN_TIMEOUT_HOLD'); const before = fs.readFileSync(stateFile, 'utf8');
  for (const operation of ['openDb', 'backup', 'restore', 'replay', 'apply', 'clear']) {
    const code = `const assert=require('node:assert/strict');let calls=0;const db={all(){calls++;},get(){calls++;},pool:{connect(){calls++;}}};
      const src=${JSON.stringify(src)};const operation=${JSON.stringify(operation)};
      (async()=>{const fn=operation==='openDb'?()=>require(src+'/db').openDb(process.env.DATABASE_URL):
        operation==='backup'?()=>require(src+'/backup').backupNow(db,process.env.DATA_DIR):
        operation==='restore'?()=>require(src+'/export').restoreFromJson(db,'{"app":"footprint","tables":{}}',process.env.DATA_DIR):
        operation==='replay'?()=>require(src+'/agent/history-privacy').reapplyHistoryDeletions(db,process.env.DATA_DIR):
        operation==='apply'?()=>require(src+'/agent/history-privacy').applyHistoryDeletion(db,{}):
        ()=>require(src+'/agent/history-privacy').clearHistory(db,1,process.env.DATA_DIR);
        await assert.rejects(fn,/HOLD/);assert.equal(calls,0);})().catch(e=>{console.error(e);process.exitCode=1;});`;
    const r = child(['-e', code]); assert.equal(r.status, 0, r.stderr);
    assert.equal(fs.existsSync(data), false); assert.equal(fs.readFileSync(stateFile, 'utf8'), before);
    pass(`library ${operation}: HOLD zero DB calls/files`);
  }
  state('MAINTENANCE'); let r = cli('migrate-cutover.js'); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /migration complete/);
  assert.ok(Number((await pool.query("SELECT count(*) n FROM information_schema.tables WHERE table_schema='public'")).rows[0].n) > 0);
  pass('legal MAINTENANCE migration');
  state('QUIESCENT'); r = cli('migrate-cutover.js'); assert.equal(r.status, 0, r.stderr);
  r = cli('restore.js'); assert.equal(r.status, 0, r.stderr); assert.ok(fs.existsSync(path.join(data, 'backups')));
  pass('legal QUIESCENT migration and empty synthetic restore');
  // A veto arising during an awaited dump prevents backup file replacement.
  const code = `const fs=require('fs'),path=require('path'),assert=require('assert/strict');
    const src=${JSON.stringify(src)}, file=path.join(process.env.CONTROL_DIR,'maintenance.json');
    require(src+'/export').dumpAll=async()=>{fs.writeFileSync(file,JSON.stringify({version:1,state:'DRAIN_TIMEOUT_HOLD'}));return {};};
    require(src+'/backup').backupNow({},process.env.DATA_DIR).then(()=>{process.exitCode=1},e=>assert.match(e.message,/HOLD/));`;
  const files = fs.readdirSync(path.join(data, 'backups')).map(name => [name, fs.readFileSync(path.join(data, 'backups', name), 'utf8')]);
  r = child(['-e', code]); assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(path.join(data, 'backups')).map(name => [name, fs.readFileSync(path.join(data, 'backups', name), 'utf8')]), files);
  pass('HOLD during dump preserves existing backup bytes');
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  if (pool) await pool.end();
  if (started) pg('pg_ctl', ['-D', path.join(root, 'pg'), '-m', 'fast', '-w', 'stop']);
  fs.writeFileSync(path.join(root, 'results.json'), JSON.stringify({ node: process.version, passed: results, failed: Boolean(process.exitCode) }, null, 2));
});
