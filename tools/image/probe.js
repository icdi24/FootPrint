'use strict';
// Self-contained so the very same assertions can run on stdin inside the container.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function checkFiles(root, manifest, running = false) {
  const read = name => fs.readFileSync(path.join(root, name));
  const expected = new Set(['src', 'scripts', 'package.json', 'package-lock.json', 'node_modules', 'data']);
  if (running) expected.add('control');
  for (const name of fs.readdirSync(path.join(root, 'app'))) {
    assert.ok(expected.has(name), 'unexpected entry in /app');
  }
  const data = path.join(root, 'app/data');
  if (!running && fs.existsSync(data)) assert.equal(fs.readdirSync(data).length, 0, 'prepopulated data volume');
  const files = Object.keys(manifest.files).filter(name => name.startsWith('app/') || name.startsWith('public/'));
  for (const name of files) {
    const body = read(name);
    assert.equal(body.length, manifest.files[name].bytes, name);
    assert.equal(sha256(body), manifest.files[name].sha256, name);
  }
  for (const dir of ['app/src', 'app/scripts', 'public']) {
    for (const item of fs.readdirSync(path.join(root, dir), { recursive: true, withFileTypes: true })) {
      if (item.isDirectory()) continue;
      const name = path.relative(root, path.join(item.parentPath, item.name)).split(path.sep).join('/');
      assert.ok(item.isFile() && manifest.files[name], 'unexpected image file: ' + name);
    }
  }
  const packages = JSON.parse(read('app/package-lock.json')).packages;
  let installed = 0;
  for (const [location, dep] of Object.entries(packages)) {
    if (!location || dep.dev) continue;
    const file = 'app/' + location + '/package.json';
    if (dep.optional && !fs.existsSync(path.join(root, file))) continue;
    assert.equal(JSON.parse(read(file)).version, dep.version, location);
    installed++;
  }
  return { files: files.length, installed };
}

async function readback(manifest, port = 3000) {
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
  const get = (file, headers) => fetch('http://127.0.0.1:' + port + '/' + file,
    { headers, signal: AbortSignal.timeout(5000), redirect: 'error' });
  const health = await get('healthz');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true });
  const results = {};
  for (const file of manifest.assets) {
    const response = await get(file);
    assert.equal(response.status, 200, file);
    const bytes = Buffer.from(await response.arrayBuffer());
    const hash = sha256(bytes);
    assert.equal(hash, manifest.files['public/' + file].sha256, file);
    const cache = response.headers.get('cache-control');
    assert.equal(cache, file.endsWith('.png') ? 'public, max-age=3600' : 'public, no-cache', file);
    const etag = response.headers.get('etag');
    assert.ok(etag, file);
    const conditional = await get(file, { 'If-None-Match': etag, 'Cache-Control': 'max-age=0' });
    assert.equal(conditional.status, 304, file);
    if (['index.html', 'web/index.html', 'school.html', 'js/pages/auth.js'].includes(file)) {
      for (const value of ['href="https://beian.miit.gov.cn/"', '粤ICP备2026202660号',
        'href="https://beian.mps.gov.cn/#/query/webSearch?code=44122302000094"', '粤公网安备44122302000094号']) {
        assert.ok(bytes.includes(value), file + ' registration link');
      }
    }
    if (file.endsWith('index.html')) {
      assert.match(bytes.toString(), /href="\/?css\/activity-evidence\.css"/);
      assert.match(bytes.toString(), /src="\/?js\/activity-evidence\.js"/);
    }
    results[file] = { status: response.status, conditional: conditional.status, sha256: hash, cache };
  }
  return { health: health.status, results };
}
module.exports = { checkFiles, readback };
