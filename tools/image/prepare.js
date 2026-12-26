'use strict';
// Always read a fixed Git tree, never the checkout (including its CRLF filters).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const assets = [
  'assets/icons/beian.png', 'index.html', 'web/index.html', 'school.html', 'js/pages/auth.js',
  'css/app.css', 'web/styles.css', 'css/schedule-rpg.css', 'js/api.js', 'js/pages/home.js',
  'js/schedule-engine.js', 'web/api.js', 'web/schedule-panel.js',
  'css/activity-evidence.css', 'js/activity-evidence.js',
];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const inputs = ['Dockerfile', '.dockerignore', 'app/package.json', 'app/package-lock.json',
  'app/src', 'app/scripts', 'public'];
function allowed(file) {
  if (inputs.slice(0, 4).includes(file)) return true;
  if (file.split('/').some(p => !/^[\w-][\w.-]*$/.test(p) ||
    /^(node_modules|control|data|runtime|sites)$/i.test(p))) return false;
  return /^app\/(src|scripts)\/.+\.js$/.test(file) || /^app\/scripts\/.+\.py$/.test(file) ||
    /^public\/(.+\.(html|js|css|svg|png|webp|woff2)|(.+\/)?OFL\.txt)$/.test(file);
}
function checkLock(pkg, lock) {
  assert.equal(lock.lockfileVersion, 3);
  const root = lock.packages[''];
  for (const field of ['name', 'version', 'dependencies', 'engines']) {
    assert.deepEqual(root[field], pkg[field], field);
  }
  for (const name of Object.keys(pkg.dependencies)) assert.ok(lock.packages['node_modules/' + name], name);
  const entries = Object.entries(lock.packages).filter(([name]) => name);
  for (const [name, dep] of entries) {
    assert.match(name, /^(node_modules\/(@[\w.-]+\/)?[\w-][\w.-]*\/?)+$/);
    assert.match(dep.resolved, /^https:\/\/registry\.npmjs\.org\/[^?#]+\.tgz$/);
    assert.match(dep.integrity, /^sha512-[a-zA-Z0-9+/]{86}==$/);
    assert.ok(!dep.hasInstallScript, 'review --ignore-scripts before adding ' + name);
  }
  return entries.length;
}
function extractContext(dir, run = execFileSync) {
  // GNU tar in Git Bash interprets a drive prefix in -f as a remote host.
  run('tar', ['-xf', 'context.tar', '-C', 'context'], { cwd: dir });
}
function prepare(sha) {
  assert.match(sha || '', /^[a-f0-9]{40}$/, 'pass an explicit full commit SHA');
  const git = (...args) => execFileSync('git', ['--no-replace-objects', '-c', 'core.autocrlf=false', '-c', 'core.eol=lf', ...args],
    { cwd: resolve(__dirname, '../..'), encoding: 'utf8', env: { ...process.env, GIT_NO_LAZY_FETCH: '1' } });
  assert.equal(git('cat-file', '-t', sha).trim(), 'commit');
  const tree = git('ls-tree', '-rz', sha, '--', ...inputs).split('\0').filter(Boolean);
  const blobs = new Map();
  for (const item of tree) {
    const [entry, file] = item.split('\t');
    assert.match(entry, /^100(644|755) blob [0-9a-f]{40}$/);
    assert.ok(allowed(file), 'unexpected build input: ' + file);
    blobs.set(file, entry.split(' ')[2]);
  }
  const dir = fs.mkdtempSync(join(tmpdir(), 'fp-candidate-'));
  const context = join(dir, 'context');
  const archive = join(dir, 'context.tar');
  fs.mkdirSync(context);
  git('archive', '--format=tar', '-o', archive, sha, '--', ...inputs);
  extractContext(dir);
  const read = file => fs.readFileSync(join(context, file));
  const files = {};
  let bytes = 0;
  for (const [file, blob] of blobs) {
    const data = read(file);
    const actual = createHash('sha1').update('blob ' + data.length + '\0').update(data).digest('hex');
    assert.equal(actual, blob, file + ' differs from Git');
    files[file] = { bytes: data.length, sha256: digest(data) };
    bytes += data.length;
  }
  for (const file of ['app/src/index.js', 'app/scripts/migrate-cutover.js', 'app/scripts/rollback-fence.js',
    'app/scripts/restore.js', ...assets.map(p => 'public/' + p)]) assert.ok(files[file], file);
  const dockerfile = read('Dockerfile').toString().replaceAll('\r\n', '\n');
  assert.ok(dockerfile.includes('COPY app/package.json app/package-lock.json ./\nRUN npm ci --omit=dev --ignore-scripts'));
  assert.doesNotMatch(dockerfile, /^COPY (app\/?|\.) /m);
  const ignore = read('.dockerignore').toString().split(/\r?\n/).filter(s => s && !s.startsWith('#'));
  assert.equal(ignore[0], '**');
  for (const rule of ['!app/package-lock.json', '!app/src/**/*.js', '!app/scripts/**/*.js',
    '!public/**/*.js', '**/node_modules', '**/data', '**/control', '**/.*']) assert.ok(ignore.includes(rule), rule);
  const packages = checkLock(JSON.parse(read('app/package.json')), JSON.parse(read('app/package-lock.json')));
  const manifest = { commit: sha, tarSha256: digest(fs.readFileSync(archive)), bytes,
    sourceSha256: digest(JSON.stringify(files)), packages, assets, files };
  fs.writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return { dir, manifest };
}
module.exports = { prepare, extractContext, checkLock, allowed, assets, digest };
if (require.main === module) {
  const { dir, manifest: { files, assets, ...summary } } = prepare(process.argv[2]);
  console.log(JSON.stringify({ dir, ...summary, files: Object.keys(files).length, assets: assets.length,
    preflight: 'PASS', image: 'INCOMPLETE' }, null, 2));
}
