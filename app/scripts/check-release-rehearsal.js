// Local rehearsal only. All DDL, dumps and control files belong to a new ephemeral PG17 cluster.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { randomUUID, createHash } = require('node:crypto');
const { once } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');
const { Client } = require('pg');
const pgBin = process.env.CUTOVER_PG_BIN;
assert.ok(pgBin, 'Set CUTOVER_PG_BIN to a PG17 bin directory');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-rehearsal-'));
const app = path.resolve(__dirname, '..');
const pgDir = path.join(root, 'pg');
const host = '127.0.0.1';
const token = randomUUID();
const hash = buf => createHash('sha256').update(buf).digest('hex');
const checks = [];
function pass(test) { checks.push(test); console.log('PASS', test); }
async function port() {
  const server = require('node:net').createServer().listen(0, host);
  await once(server, 'listening');
  const number = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return number;
}
function exec(file, args, env = process.env) {
  const fd = fs.openSync(path.join(root, 'run.log'), 'a');
  const p = spawnSync(file, args, { env, windowsHide: true, stdio: ['ignore', fd, fd] });
  fs.closeSync(fd);
  assert.equal(p.status, 0, file + ' failed, see ' + root);
}
function pg(name, args) {
  exec(path.join(pgBin, name + (process.platform === 'win32' ? '.exe' : '')), args);
}
let running, child, base, control;
async function stop() {
  if (child?.exitCode === null && !child.signalCode) {
    const done = once(child, 'exit');
    child.kill('SIGKILL'); // Only our dedicated child, after drain or in failed-start cleanup.
    await done;
  }
  child = null;
}
async function ctl(route) {
  const res = await fetch(control + route, { method: route === '/drain' ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(2000) });
  assert.ok(res.ok);
  return res.json();
}
async function waitState(states) {
  for (let i = 0; i < 160; i++) {
    const s = await ctl('/status').catch(() => null);
    if (s && states.includes(s.state)) return s;
    if (child.exitCode !== null) break;
    await sleep(50);
  }
  throw Error('Control state timeout, see ' + root);
}
async function boot(env) {
  assert.ok(!child);
  const httpPort = await port(), controlPort = await port();
  assert.notEqual(httpPort, controlPort);
  base = 'http://' + host + ':' + httpPort;
  control = 'http://' + host + ':' + controlPort;
  const fd = fs.openSync(path.join(root, 'run.log'), 'a');
  child = spawn(process.execPath, [path.join(app, 'src/index.js')], {
    env: { ...env, PORT: String(httpPort), CONTROL_PORT: String(controlPort), FOOTPRINT_OFFLINE_MIGRATION: '0' },
    windowsHide: true, stdio: ['ignore', fd, fd],
  });
  fs.closeSync(fd);
  for (let i = 0; i < 160; i++) {
    const state = await ctl('/status').catch(() => null);
    if (state?.state === 'DRAIN_TIMEOUT_HOLD') return 'HOLD';
    const health = await fetch(base + '/healthz').catch(() => null);
    if (health) return health.status;
    await sleep(50);
  }
  throw Error('Startup timeout');
}
async function drain() {
  await ctl('/drain');
  const s = await waitState(['QUIESCENT', 'DRAIN_TIMEOUT_HOLD']);
  assert.equal(s.state, 'QUIESCENT');
  assert.deepEqual([s.tasks, s.unknown, s.pools], [[], [], 0]);
  assert.equal((await fetch(base + '/healthz')).status, 503);
  await stop();
}
async function main() {
  console.log('Evidence', root);
  const dbPort = await port();
  const dbArgs = ['-h', host, '-U', 'postgres', '-p', String(dbPort)];
  pg('initdb', ['-D', pgDir, '-U', 'postgres', '-A', 'trust', '--encoding=UTF8', '--no-locale']);
  assert.equal(fs.readFileSync(path.join(pgDir, 'PG_VERSION'), 'utf8').trim(), '17');
  pg('pg_ctl', ['-D', pgDir, '-l', path.join(root, 'pg.log'), '-o', '-h 127.0.0.1 -p ' + dbPort, '-w', 'start']);
  running = true;
  const connection = name => 'postgresql://postgres@127.0.0.1:' + dbPort + '/' + name;
  const admin = new Client({ connectionString: connection('postgres') });
  await admin.connect();
  try {
    // No fixture changes if the selected port belongs to another cluster.
    assert.equal(path.resolve((await admin.query('SHOW data_directory')).rows[0].data_directory), pgDir);
  } finally { await admin.end(); }
  function fixture(name, state) {
    const dir = path.join(root, name);
    fs.mkdirSync(dir);
    if (state) fs.writeFileSync(path.join(dir, 'maintenance.json'), JSON.stringify({ version: 1, state }));
    return { ...process.env, CONTROL_DIR: dir, FOOTPRINT_CONTROL_TOKEN: token, DATA_DIR: path.join(dir, 'data'),
      HOST: host, SIGNUP_OPEN: '1', LOCAL_NO_LOGIN: '0', DEEPSEEK_API_KEY: '', AI_BASE_URL: 'http://127.0.0.1:9',
      FOOTPRINT_OFFLINE_MIGRATION: '1', DATABASE_URL: connection('legacy') };
  }
  const migrate = env => exec(process.execPath, [path.join(app, 'scripts/migrate-cutover.js')], env);
  pg('createdb', [...dbArgs, 'legacy']);
  assert.equal(await boot(fixture('missing')), 503);
  await stop();
  pass('missing maintenance file returns 503');
  migrate(fixture('seed', 'MAINTENANCE'));
  const auth = { username: 'student_fixture', password: randomUUID() + 'Z5' };
  assert.equal(await boot(fixture('seed-runtime', 'RUNNING')), 200);
  const post = (route, body) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await post('/api/register', auth)).status, 200);
  await drain();
  pass('authenticated control drain, 503, zero tasks, unknowns and pools');
  // Model the prior schema where cutover_schema was already 1. Only mutate our newly created database.
  const c = new Client({ connectionString: connection('legacy') });
  await c.connect();
  try {
    await c.query('ALTER TABLE todos DROP COLUMN activity_id');
    assert.equal((await c.query("SELECT value FROM settings WHERE key='cutover_schema'")).rows[0].value, '1');
  } finally { await c.end(); }
  const dump = path.join(root, 'legacy.dump');
  pg('pg_dump', [...dbArgs, '-Fc', '-f', dump, 'legacy']);
  const checksum = hash(fs.readFileSync(dump));
  pg('createdb', [...dbArgs, 'probe']);
  pg('pg_restore', [...dbArgs, '--exit-on-error', '-d', 'probe', dump]);
  const login = async () => {
    const r = await post('/api/login', auth);
    assert.equal(r.status, 200);
    const { token } = await r.json();
    assert.ok(token);
    return { Authorization: 'Bearer ' + token };
  };
  const schedule = headers => fetch(base + '/api/schedule?from=2026-12-25&to=2026-12-25', { headers });
  const before = await boot({ ...fixture('unmigrated', 'RUNNING'), DATABASE_URL: connection('probe') });
  if (before === 200) {
    const status = (await schedule(await login())).status;
    await drain();
    throw Error('unmigrated healthz=200, signed-in schedule=' + status);
  }
  assert.equal(before, 'HOLD');
  assert.match(fs.readFileSync(path.join(root, 'run.log'), 'utf8'), /todos\.activity_id/);
  await stop(); // Preserve the failed clone and its HOLD. The upgrade uses the separate original.
  pass('restored old snapshot refused before business listener opens');
  const env = fixture('upgrade', 'MAINTENANCE');
  for (let i = 0; i < 2; i++) migrate(env);
  assert.equal(hash(fs.readFileSync(dump)), checksum);
  assert.equal(await boot(fixture('upgraded-runtime', 'RUNNING')), 200);
  assert.deepEqual(await (await fetch(base + '/healthz')).json(), { ok: true });
  const headers = await login();
  const r = await schedule(headers);
  assert.equal(r.status, 200);
  const data = await r.json();
  assert.ok(Array.isArray(data.pool) && Array.isArray(data.blocks));
  assert.equal((await fetch(base + '/api/activities', { headers })).status, 200);
  pass('two offline migrations, health, old account login, schedule and activities');
  const files = {};
  for (const file of ['assets/icons/beian.png', 'index.html', 'web/index.html', 'school.html', 'js/pages/auth.js',
    'css/app.css', 'web/styles.css', 'css/schedule-rpg.css', 'js/api.js', 'js/pages/home.js', 'js/schedule-engine.js',
    'web/api.js', 'web/schedule-panel.js', 'css/activity-evidence.css', 'js/activity-evidence.js']) {
    const url = base + '/' + file;
    const response = await fetch(url);
    assert.equal(response.status, 200);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(hash(bytes), hash(fs.readFileSync(path.resolve(app, '../public', file))), file);
    const etag = response.headers.get('etag');
    assert.ok(etag);
    assert.equal(response.headers.get('cache-control'), file.endsWith('.png') ? 'public, max-age=3600' : 'public, no-cache');
    // Undici adds no-cache for conditional requests unless a policy is supplied.
    assert.equal((await fetch(url, { headers: { 'If-None-Match': etag, 'Cache-Control': 'max-age=0' } })).status, 304, file);
    files[file] = { bytes: bytes.length, sha256: hash(bytes) };
  }
  await drain();
  pass('15 HTTP assets, SHA-256, cache headers and 304, final drain');
  if (process.argv.includes('--mini')) {
    pg('createdb', [...dbArgs, 'mini']);
    const isolated = state => ({ ...fixture('mini-' + state, state), DATABASE_URL: connection('mini') });
    migrate(isolated('MAINTENANCE'));
    assert.equal(await boot(isolated('RUNNING')), 200);
    const client = spawn(process.execPath, [path.resolve(app, '../miniprogram/tests/parity-contract.js')], {
      windowsHide: true, stdio: 'inherit', env: { ...process.env, PARITY_ISOLATED_TEST: '1', PARITY_TEST_BASE_URL: base },
    });
    const [code] = await once(client, 'exit');
    await drain();
    assert.equal(code, 0);
    pass('mini-program controller contract with isolated API');
  }
  fs.writeFileSync(path.join(root, 'report.json'), JSON.stringify({ checksum, files, checks }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await stop();
  if (running) pg('pg_ctl', ['-D', pgDir, '-m', 'fast', '-w', 'stop']);
});
