// Optional Windows test. All writes go to a new temporary PG17 cluster.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { createHash } = require('node:crypto');

const bin = process.env.CUTOVER_PG_BIN;
assert(bin && path.isAbsolute(bin), 'Set CUTOVER_PG_BIN to the PG17 bin directory');
const bash = process.env.GIT_BASH_EXE || 'C:/Program Files/Git/bin/bash.exe';
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fp-deploy-pg-'));
const data = path.join(root, 'cluster');
const log = fs.openSync(path.join(root, 'test.log'), 'a');
const env = Object.fromEntries(Object.entries(process.env)
  .filter(([key]) => !/^(PG|MSYS|BASH_ENV|PATH$)/i.test(key)));
env.PATH = bin + path.delimiter + process.env.PATH;
console.log('Evidence', root);

function pg(tool, args, capture = false) {
  const p = spawnSync(path.join(bin, tool + '.exe'), args, {
    windowsHide: true, env, stdio: ['ignore', capture ? 'pipe' : log, log], encoding: 'utf8'
  });
  assert.equal(p.status, 0, tool + ' failed, see test.log');
  return p.stdout?.trim();
}

function verify(file, code, message) {
  const hash = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const result = spawnSync(bash, ['remote-deploy.sh', '--check-backup', file.replaceAll('\\', '/'), hash],
    { windowsHide: true, env, cwd: path.join(__dirname, '..'), encoding: 'utf8' });
  assert.equal(result.status, code, result.stderr);
  assert.match(result.stdout + result.stderr, message);
  console.log('PASS', path.basename(file), hash, 'exit', code);
}

async function run() {
  const host = '127.0.0.1';
  const socket = require('node:net').createServer().listen(0, host);
  await once(socket, 'listening');
  const port = String(socket.address().port);
  await new Promise(resolve => socket.close(resolve));
  const conn = ['-U', 'postgres', '-h', host, '-p', port];
  const sql = (db, query) => pg('psql', ['-XAt', ...conn, '-d', db, '-v', 'ON_ERROR_STOP=1', '-c', query], true);
  pg('initdb', ['-D', data, '-U', 'postgres', '-A', 'trust', '--encoding=UTF8', '--no-locale']);
  assert.equal(fs.readFileSync(path.join(data, 'PG_VERSION'), 'utf8').trim(), '17');
  try {
    pg('pg_ctl', ['-D', data, '-l', path.join(root, 'pg.log'), '-o', '-h ' + host + ' -p ' + port, '-w', 'start']);
    assert.equal(path.resolve(sql('postgres', 'SHOW data_directory')), data);
    assert.equal(sql('postgres', 'SHOW listen_addresses'), host);
    pg('createdb', [...conn, 'fixture']);
    sql('fixture', 'CREATE TABLE synthetic AS SELECT generate_series(1,50000) AS i');
    const dump = path.join(root, 'fixture.dump');
    pg('pg_dump', [...conn, '-Fc', '-f', dump, 'fixture']);
    verify(dump, 0, /PASS backup digest and decode/);
    const broken = path.join(root, 'broken.dump');
    const bytes = fs.readFileSync(dump);
    fs.writeFileSync(broken, bytes.subarray(0, bytes.length >> 1));
    verify(broken, 1, /Backup decode failed/);
    pg('createdb', [...conn, 'restored']);
    pg('pg_restore', [...conn, '--exit-on-error', '-d', 'restored', dump]);
    assert.equal(sql('restored', 'SELECT count(*), sum(i) FROM synthetic'), '50000|1250025000');
    console.log('PASS isolated restore and aggregate');
  } finally {
    if (fs.existsSync(path.join(data, 'postmaster.pid'))) pg('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
    assert(!fs.existsSync(path.join(data, 'postmaster.pid')));
    console.log('PASS test cluster stopped');
  }
}

run().finally(() => fs.closeSync(log));
