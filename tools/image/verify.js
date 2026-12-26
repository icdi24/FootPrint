'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');
const { prepare } = require('./prepare');

const [sha, image, container, extra] = process.argv.slice(2);
assert.match(image || '', /^sha256:[0-9a-f]{64}$/, 'use a full local image ID');
if (container !== undefined) assert.match(container, /^[0-9a-f]{64}$/, 'use a full container ID');
assert.equal(extra, undefined);
const { dir, manifest } = prepare(sha);
const config = join(dir, 'docker-config');
fs.mkdirSync(config);
const host = process.platform === 'win32' ? 'npipe:////./pipe/dockerDesktopLinuxEngine' : 'unix:///var/run/docker.sock';
function docker(args, input) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^DOCKER_/i.test(key)) delete env[key];
  return execFileSync('docker', ['--config', config, '--host', host, ...args],
    { env, input, encoding: 'utf8', timeout: 60000 }).trim();
}
const revision = 'org.opencontainers.image.revision';
assert.equal(docker(['image', 'inspect', '--format', '{{index .Config.Labels "' + revision + '"}}', image]), sha);
const probe = fs.readFileSync(join(__dirname, 'probe.js'), 'utf8') +
  '\nconst manifest = ' + JSON.stringify(manifest) + ';\n';
const result = { commit: sha, image, sourceSha256: manifest.sourceSha256, finalImage: 'INCOMPLETE' };
result.content = JSON.parse(docker(['run', '--pull=never', '--rm', '-i', '--network=none',
  '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges', '--entrypoint=node', image, '-'],
probe + 'console.log(JSON.stringify(checkFiles("/", manifest)));'));
if (container) {
  // Never exec into an unrelated service. Only the explicit rehearsal instance opts in.
  const format = '{{.Image}} {{.State.Running}} {{index .Config.Labels "footprint.rehearsal"}}';
  assert.equal(docker(['container', 'inspect', '--format', format, container]), image + ' true ' + sha);
  result.container = container;
  result.http = JSON.parse(docker(['exec', '-i', container, 'node', '-'],
    probe + 'checkFiles("/", manifest, true); readback(manifest).then(data => console.log(JSON.stringify(data)));'));
}
result.candidateContent = 'PASS';
result.candidateHTTP = container ? 'PASS' : 'INCOMPLETE';
fs.writeFileSync(join(dir, 'verification.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ dir, ...result }, null, 2));
