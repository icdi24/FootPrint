// Executed with node -e inside the reviewed container. Do not print headers,
// response bodies, task labels or exception details.
'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const env = process.env;
let step = 'control configuration';

function record(name) {
  const file = '/app/control/' + name;
  assert(fs.lstatSync(file).isFile());
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

async function get(port, route, expected, token) {
  const response = await fetch('http://127.0.0.1:' + port + route, {
    redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: token ? { Authorization: 'Bearer ' + token } : {}
  });
  assert.equal(response.status, expected);
  return response.json();
}

async function verify() {
  const mode = process.argv[1];
  assert(['drained', 'running'].includes(mode));
  const drained = mode === 'drained';
  const state = drained ? 'QUIESCENT' : 'RUNNING';
  const token = env.FOOTPRINT_CONTROL_TOKEN;
  assert(token && token.trim().length >= 32);
  assert.equal(env.CONTROL_DIR, '/app/control');
  assert.equal(env.DATA_DIR, '/app/data');
  assert.equal(env.PORT, '3000');
  assert.equal(env.CONTROL_PORT || '3002', '3002');
  const epoch = record('instance.lock').epoch;
  assert.equal(typeof epoch, 'string');
  assert(epoch.length > 0);

  async function checkState() {
    step = 'control status / HOLD';
    const status = await get(3002, '/status', 200, token);
    assert.equal(status.state, state);
    assert.equal(status.epoch, epoch);
    assert.deepEqual(status.unknown, []);
    if (drained) {
      assert.deepEqual(status.tasks, []);
      assert.equal(status.pools, 0);
    }
    step = 'persistent state / HOLD';
    const disk = record('maintenance.json');
    assert.equal(disk.version, 1);
    assert.equal(disk.state, state);
    if (Object.hasOwn(disk, 'unknown')) assert.deepEqual(disk.unknown, []);
    if (drained) assert.equal(disk.epoch, epoch);
    assert.equal(record('instance.lock').epoch, epoch);
  }

  await checkState();
  step = 'health';
  if (drained) {
    assert.equal((await get(3000, '/healthz', 503)).code, 'maintenance');
  } else {
    assert.deepEqual(await get(3000, '/healthz', 200), { ok: true });
    step = 'synthetic session';
    const session = fs.readFileSync(0, 'utf8').trim();
    assert(/^[A-Za-z0-9_-]{16,}$/.test(session) && session !== token);
    const day = new Date().toISOString().slice(0, 10);
    const url = '/api/schedule?from=' + day + '&to=' + day;
    step = 'anonymous schedule';
    await get(3000, url, 401);
    step = 'authenticated schedule';
    const result = await get(3000, url, 200, session);
    assert.equal(result.from, day);
    assert.equal(result.to, day);
    assert(Array.isArray(result.pool) && Array.isArray(result.blocks));
    step = 'authenticated activities';
    const resultActivities = await get(3000, '/api/activities', 200, session);
    assert(Array.isArray(resultActivities.activities));
  }
  await checkState();
  console.log('verified ' + mode);
}

verify().catch(() => {
  console.error('BLOCKED at ' + step);
  process.exitCode = 1;
});
