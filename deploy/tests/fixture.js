// Preloaded by the fake docker exec process only. No sockets or app files.
'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const test = process.env.SCENARIO;
const drained = process.argv[1] === 'drained';
const state = drained ? 'QUIESCENT' : 'RUNNING';
const epoch = 'fixture-epoch';
const token = 'fixture-control-'.repeat(3);
Object.assign(process.env, {
  PORT: '3000', CONTROL_PORT: '3002', DATA_DIR: '/app/data',
  CONTROL_DIR: test === 'directory' ? '/app/data' : '/app/control',
  FOOTPRINT_CONTROL_TOKEN: test === 'short' ? 'short' : token
});
const read = fs.readFileSync;
const pending = [{ label: 'synthetic' }];
let diskReads = 0;
fs.lstatSync = file => ({ isFile: () => test !== 'symlink' });
fs.readFileSync = (file, encoding) => {
  if (file === 0) return read(file, encoding);
  if (file === '/app/control/instance.lock') return JSON.stringify({ epoch });
  assert.equal(file, '/app/control/maintenance.json');
  diskReads++;
  // Leave /status clean even when the persisted state changes during the probe.
  const unknown = {
    'disk-unknown-empty': [],
    'disk-unknown-pending': pending,
    'disk-unknown-null': null,
    'disk-unknown-object': { length: 0 },
    'disk-unknown-string': '',
    'disk-unknown-number': 0,
    'disk-unknown-boolean': false,
    'disk-unknown-late-pending': diskReads === 1 ? [] : pending,
    'disk-unknown-late-null': diskReads === 1 ? undefined : null
  }[test];
  return test === 'corrupt' ? '{' : JSON.stringify({
    unknown,
    state: test === 'disk-hold' ? 'DRAIN_TIMEOUT_HOLD' : state,
    version: 1, epoch: test === 'epoch' ? 'stale' : epoch
  });
};
let checks = 0;
global.fetch = async (input, options) => {
  const url = new URL(input);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(options.method || 'GET', 'GET');
  assert.equal(options.redirect, 'error');
  const auth = options.headers.Authorization;
  const reply = (status, data) => ({ status, json: async () => data });
  fs.appendFileSync(process.env.TRACE, url.pathname + (auth ? ' signed\n' : ' anonymous\n'));
  if (url.pathname === '/status') {
    assert.equal(url.port, '3002');
    assert.equal(auth, 'Bearer ' + token);
    checks++;
    return reply(test === 'denied' ? 403 : 200, {
      state: test === 'hold' || (test === 'late' && checks > 1) ? 'DRAIN_TIMEOUT_HOLD' : state,
      tasks: test === 'tasks' ? [{}] : [], unknown: test === 'unknown' ? [{}] : [],
      pools: test === 'pools' ? 1 : 0, epoch
    });
  }
  assert.equal(url.port, '3000');
  if (url.pathname === '/healthz') {
    assert.equal(auth, undefined);
    return drained && test !== 'open' ? reply(503, { code: 'maintenance' }) : reply(200, { ok: true });
  }
  assert(!drained);
  if (url.pathname === '/api/schedule') {
    if (!auth) return reply(test === 'public' ? 200 : 401, {});
    assert.equal(auth, 'Bearer fixture-session-token');
    return reply(test === 'schedule' ? 500 : 200, {
      from: url.searchParams.get('from'), to: url.searchParams.get('to'),
      pool: [], blocks: test === 'shape' ? null : []
    });
  }
  assert.equal(url.pathname, '/api/activities');
  assert.equal(auth, 'Bearer fixture-session-token');
  return reply(test === 'activities' ? 500 : 200, { activities: [] });
};
