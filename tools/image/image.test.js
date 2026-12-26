'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const { once } = require('node:events');
const { join, resolve } = require('node:path');
const { execFileSync } = require('node:child_process');
const { prepare, extractContext, checkLock, allowed, digest } = require('./prepare');
const { readback, checkFiles } = require('./probe');

const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: resolve(__dirname, '../..'), encoding: 'utf8' }).trim();
const { dir, manifest } = prepare(sha);
const context = join(dir, 'context');
const read = name => fs.readFileSync(join(context, name));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('Windows drive prefixes stay in cwd and never reach tar arguments', () => {
  const cwd = 'C:\\synthetic folder\\脚印\\fp-candidate-example';
  const calls = [];
  extractContext(cwd, (...args) => calls.push(args));
  assert.deepEqual(calls, [['tar', ['-xf', 'context.tar', '-C', 'context'], { cwd }]]);
});

test('only full SHA, reviewed inputs and regular source files', () => {
  assert.throws(() => prepare('main'));
  assert.throws(() => prepare(sha.slice(0, 12)));
  for (const file of ['.env', 'app/.env', 'app/data/backup.json', 'app/control/maintenance.json',
    'app/src/.env.js', 'app/src/../outside.js', 'app/node_modules/a.js', 'public/app-debug.apk',
    'public/data/a.js', 'public/node_modules/a.js', 'public/.git/config', 'public/key.pem', 'sites/site.js']) {
    assert.equal(allowed(file), false, file);
  }
  assert.equal(manifest.assets.length, 15);
  assert.equal(manifest.sourceSha256, digest(JSON.stringify(manifest.files)));
  const files = fs.readdirSync(context, { recursive: true, withFileTypes: true })
    .filter(item => !item.isDirectory());
  assert.equal(files.length, Object.keys(manifest.files).length);
  assert.ok(files.every(item => item.isFile()));
});

test('second export has identical tar bytes and full source manifest', () => {
  const again = prepare(sha);
  try { assert.deepEqual(again.manifest, manifest); }
  finally { fs.rmSync(again.dir, { recursive: true, force: true }); }
});

test('package drift and missing integrity are rejected', () => {
  const pkg = JSON.parse(read('app/package.json'));
  const lock = JSON.parse(read('app/package-lock.json'));
  assert.equal(checkLock(pkg, lock), manifest.packages);
  pkg.dependencies.pg = '0.0.0';
  assert.throws(() => checkLock(pkg, lock), /dependencies/);
  delete lock.packages['node_modules/pg'].integrity;
  assert.throws(() => checkLock(JSON.parse(read('app/package.json')), lock));
});

test('file and installed version mismatches fail the container probe', () => {
  const root = join(dir, 'fixture');
  fs.cpSync(context, root, { recursive: true });
  const lock = JSON.parse(read('app/package-lock.json'));
  for (const [name, value] of Object.entries(lock.packages)) {
    if (!name) continue;
    fs.mkdirSync(join(root, 'app', name), { recursive: true });
    fs.writeFileSync(join(root, 'app', name, 'package.json'), JSON.stringify({ version: value.version }));
  }
  assert.equal(checkFiles(root, manifest).installed, manifest.packages);
  fs.writeFileSync(join(root, 'app/.env'), 'fixture');
  assert.throws(() => checkFiles(root, manifest), /unexpected entry/);
  fs.unlinkSync(join(root, 'app/.env'));
  fs.writeFileSync(join(root, 'app/node_modules/pg/package.json'), '{"version":"0.0.0"}');
  assert.throws(() => checkFiles(root, manifest), /node_modules\/pg/);
  fs.writeFileSync(join(root, 'public/web/api.js'), 'stale');
  assert.throws(() => checkFiles(root, manifest), /web\/api.js/);
});

test('loopback HTTP fixture verifies content, links, cache, conditional requests and refuses redirects', async t => {
  let fault;
  const server = http.createServer((req, res) => {
    if (req.url === '/healthz') return res.end('{"ok":true}');
    const file = req.url.slice(1);
    if (fault === 'redirect') return res.writeHead(302, { Location: '/healthz' }).end();
    const cache = file.endsWith('.png') ? 'public, max-age=3600' : 'public, no-cache';
    if (fault !== 'etag') res.setHeader('etag', '"fixture"');
    res.setHeader('cache-control', fault === 'cache' ? 'private' : cache);
    if (req.headers['if-none-match'] === '"fixture"' && fault !== 'conditional') return res.writeHead(304).end();
    res.end(fault === 'hash' ? 'stale' : read('public/' + file));
  }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const port = server.address().port;
  assert.equal(Object.keys((await readback(manifest, port)).results).length, 15);
  for (fault of ['hash', 'etag', 'cache', 'conditional', 'redirect']) {
    await assert.rejects(readback(manifest, port), fault === 'redirect' ? /fetch failed/ : /beian\.png/);
  }
  fault = null;
  const index = join(context, 'public/index.html');
  const original = fs.readFileSync(index, 'utf8');
  for (const [target, pattern] of [['beian.miit.gov.cn', /registration link/], ['activity-evidence.js', /activity-evidence/]]) {
    const body = original.replace(target, 'broken');
    fs.writeFileSync(index, body);
    const altered = structuredClone(manifest);
    altered.files['public/index.html'].sha256 = digest(body);
    await assert.rejects(readback(altered, port), pattern);
  }
});
