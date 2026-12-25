const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

function syncDirectory(dir) {
  // Windows cannot open directories for fsync. Linux durability must be tested
  // separately; do not treat a Windows test as power-loss durability evidence.
  if (process.platform === 'win32') return;
  const fd = fs.openSync(dir, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
function durableWrite(file, content) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  const fd = fs.openSync(temporary, 'wx', 0o600);
  try { fs.writeFileSync(fd, content); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
  fs.renameSync(temporary, file);
  syncDirectory(dir);
}
module.exports = { durableWrite, syncDirectory };
