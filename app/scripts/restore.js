// 从导出的 JSON 恢复：node scripts/restore.js <导出文件 data.json>
// 安全闸：当前库非空时拒绝（会整表替换账号与业务数据）；确需覆盖请设 FORCE_RESTORE=1
const fs = require('fs');
const path = require('path');
const { openDb } = require('../src/db');
const { restoreFromJson } = require('../src/export');
const logMod = require('../src/log');

const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, '..', 'data');
const DATABASE_URL = process.env.DATABASE_URL || 'postgres://postgres:footprint_dev_pw@localhost:5432/footprint';

(async () => {
  const file = process.argv[2];
  if (!file) {
    console.error('用法：node scripts/restore.js <data.json>');
    console.error('说明：恢复前自动快照当前库；JSON 来自「设置 → 数据 → 导出」zip 里的 data.json');
    process.exit(1);
  }
  if (!fs.existsSync(file)) {
    console.error(`文件不存在：${file}`);
    process.exit(1);
  }
  const json = fs.readFileSync(file, 'utf8');
  require('../src/write-guard').assertWriteAllowed({ offline: true });
  await require('../src/deletion-journal').withDeletionJournal(DATA_DIR, async (journal) => {
  const db = await openDb(DATABASE_URL, journal);
  logMod.init(path.join(DATA_DIR, 'logs'));
  try {
    const cnt = await db.get('SELECT COUNT(*) AS c FROM users');
    if (Number(cnt.c) > 0 && process.env.FORCE_RESTORE !== '1') {
      console.error(`当前库已有 ${cnt.c} 个账号，拒绝恢复（恢复会整表替换所有账号与业务数据）。`);
      console.error('确需覆盖请先备份，然后设 FORCE_RESTORE=1 重试。');
      throw new Error('非空数据库恢复未授权');
    }
    await restoreFromJson(db, json, DATA_DIR);
    logMod.log('restore', `从 ${file} 恢复数据`);
    console.log('恢复完成。业务数据已替换。');
    process.exitCode = 0;
  } catch (e) {
    console.error('恢复失败：' + e.message);
    process.exitCode = 1;
  }
  finally { await db.pool.end(); }
  });
})().catch(e => { console.error('恢复失败：' + e.message); process.exitCode = 1; });
