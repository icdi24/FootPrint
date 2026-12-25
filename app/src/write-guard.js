const fs = require('node:fs');
const path = require('node:path');

// This is an additional veto, never a mechanism for clearing HOLD or proving
// external writers have stopped. CLI operations require explicit offline state.
function assertWriteAllowed({ offline = false } = {}) {
  const { lifecycle } = require('./lifecycle');
  if (lifecycle.state === 'DRAIN_TIMEOUT_HOLD' || lifecycle.unknown.length) {
    throw new Error('Write refused: unresolved HOLD');
  }
  const defaultDir = path.join(__dirname, '..', 'control');
  const dir = process.env.CONTROL_DIR || lifecycle.dir
    || (fs.existsSync(path.join(defaultDir, 'maintenance.json')) ? defaultDir : null);
  if (!dir) {
    if (offline) throw new Error('Offline operation requires CONTROL_DIR');
    return; // Existing embedded callers without a configured control plane.
  }
  let record;
  try { record = JSON.parse(fs.readFileSync(path.join(dir, 'maintenance.json'), 'utf8')); }
  catch { throw new Error('Write refused: missing or corrupt maintenance state'); }
  if (record.version !== 1 || !['RUNNING', 'DRAINING', 'MAINTENANCE', 'QUIESCENT'].includes(record.state)
    || (Array.isArray(record.unknown) && record.unknown.length)) {
    throw new Error('Write refused: unresolved HOLD or invalid maintenance state');
  }
  if (offline && !['MAINTENANCE', 'QUIESCENT'].includes(record.state)) {
    throw new Error('Offline operation requires MAINTENANCE or QUIESCENT');
  }
}
module.exports = { assertWriteAllowed };
