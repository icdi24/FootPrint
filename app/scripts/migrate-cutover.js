// Explicit migration only. Never pointed at an existing/production database by tests.
require('../src/env').loadEnvFile();
const { openDb } = require('../src/db');
if (!process.env.DATABASE_URL || process.env.FOOTPRINT_OFFLINE_MIGRATION !== '1') {
  throw new Error('显式迁移需要 DATABASE_URL 和 FOOTPRINT_OFFLINE_MIGRATION=1；必须先隔离全部写者并备份');
}
const path = require('node:path');
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, '..', 'data');
require('../src/write-guard').assertWriteAllowed({ offline: true });
require('../src/deletion-journal').withDeletionJournal(dataDir, async (journal) => {
  require('../src/write-guard').assertWriteAllowed({ offline: true });
  const db = await openDb(process.env.DATABASE_URL, journal);
  await db.pool.end();
}).then(() => console.log('migration complete')).catch((e) => {
  console.error(e.message); process.exitCode = 1;
});
