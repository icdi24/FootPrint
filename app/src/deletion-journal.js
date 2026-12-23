// All cooperating journal readers/writers share this fail-closed file lease.
// A crashed owner leaves the lease in place; never remove it by age alone.
const fs = require('node:fs');
const path = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');
const scope = new AsyncLocalStorage();
const filename = dir => path.join(dir, 'privacy-deletions.jsonl');
const raw = dir => fs.existsSync(filename(dir)) ? fs.readFileSync(filename(dir), 'utf8') : null;
function parse(text) {
  const seen = new Map();
  for (const line of (text || '').split('\n').filter(Boolean)) {
    const e = JSON.parse(line);
    if (!e || !['userId', 'sessionId', 'generation'].every(k => Number.isSafeInteger(e[k]) && e[k] > 0)
      || !Number.isSafeInteger(e.throughMessageId) || e.throughMessageId < 0
      || typeof e.userCreatedAt !== 'string' || !Number.isFinite(Date.parse(e.userCreatedAt))
      || typeof e.clearedAt !== 'string' || !Number.isFinite(Date.parse(e.clearedAt))) throw new Error('Invalid privacy journal entry');
    const key = JSON.stringify([e.userCreatedAt, e.userId, e.sessionId, e.generation]);
    const prior = seen.get(key);
    if (prior && (prior.throughMessageId !== e.throughMessageId || prior.clearedAt !== e.clearedAt)) {
      throw new Error(`Conflicting privacy journal intent: user=${e.userId} session=${e.sessionId} generation=${e.generation}`);
    }
    seen.set(key, Object.freeze({ userCreatedAt: e.userCreatedAt, userId: e.userId, sessionId: e.sessionId,
      generation: e.generation, throughMessageId: e.throughMessageId, clearedAt: e.clearedAt }));
  }
  return Object.freeze([...seen.values()]);
}
function hold(error) {
  const { lifecycle } = require('./lifecycle');
  lifecycle.holdUnknown('privacy journal validation/lease failed');
  if (!lifecycle.file && process.env.CONTROL_DIR) require('./durable-files').durableWrite(
    path.join(process.env.CONTROL_DIR, 'maintenance.json'), JSON.stringify({ version: 1, state: 'DRAIN_TIMEOUT_HOLD' }));
  return error;
}
function readDeletionJournal(dir) { try { return parse(raw(dir)); } catch (e) { throw hold(e); } }
async function withDeletionJournal(dir, fn) {
  require('./write-guard').assertWriteAllowed();
  dir = path.resolve(dir);
  const current = scope.getStore();
  if (current?.dir === dir) { current.assertCurrent(); return fn(current); }
  let fd;
  const lock = path.join(dir, 'privacy-deletions.lock');
  try {
    // Validate before creating even the lease; conflicts preserve the journal bytes.
    const before = raw(dir); parse(before);
    fs.mkdirSync(dir, { recursive: true });
    fd = fs.openSync(lock, 'wx', 0o600);
    let snapshot = raw(dir);
    if (snapshot !== before) throw new Error('Privacy journal changed during preflight');
    const guard = { dir, entries: parse(snapshot), assertCurrent() {
      require('./write-guard').assertWriteAllowed();
      if (raw(dir) !== snapshot) throw hold(new Error('Privacy journal changed after preflight'));
    }, append(entry) {
      this.assertCurrent();
      const addition = (snapshot && !snapshot.endsWith('\n') ? '\n' : '') + JSON.stringify(entry) + '\n';
      const next = (snapshot || '') + addition;
      const entries = parse(next); // Reject conflicting intent BEFORE durable append.
      fs.appendFileSync(filename(dir), addition, { encoding: 'utf8', flush: true });
      snapshot = next; this.entries = entries;
    } };
    return await scope.run(guard, async () => { const result = await fn(guard); guard.assertCurrent(); return result; });
  } catch (e) { throw hold(e); }
  finally { if (fd !== undefined) { fs.closeSync(fd); fs.unlinkSync(lock); } }
}
module.exports = { readDeletionJournal, withDeletionJournal };
