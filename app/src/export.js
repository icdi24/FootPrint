// 全量导出 / 导入：JSON（恢复用）+ 各表 CSV，打包成一个 zip。
const AdmZip = require('adm-zip');
const { tx } = require('./db');

const TABLES = [
  'users',
  'pairs',
  'pair_members',
  'pair_events',
  'goals',
  'check_ins',
  'point_ledger',
  'goal_milestones',
  'verifications',
  'wish_items',
  'wish_history',
  'redemptions',
  'uploads',
  'settings',
  'usage_daily',
  // ===== AI 工作流 / 多人化新增表（按依赖顺序：父表在前，保证恢复时 INSERT 与 DELETE 的 FK 顺序正确）=====
  'big_goals',
  'user_profiles',
  'profile_versions',
  'profile_changes',
  'plan_versions',
  'diaries',
  'zoowy_sessions',
  'zoowy_messages',
  'ai_calls',
  'user_settings',
  'pair_invites',
  'pair_messages',
  'hall_listings',
  'hall_invites',
  // ===== zoowy v2 新增表 =====
  'planning_drafts',
  'zoowy_compactions',
  'zoowy_turns',
  'zoowy_offers',
  // ===== Tab1 日程表 / Tab2 公告板 =====
  'todos',
  'schedule_blocks',
  'harvest_actions',
  'schedule_proposals',
  'schedule_reminder_settings',
  'schedule_reminders',
  'groups', 'group_members', 'group_applications', 'group_goals', 'group_contributions', 'group_invites',
  'campus_point_ledger', 'campus_gifts', 'campus_redemptions', 'campus_audit',
  'activities', 'activity_members', 'activity_checkins',
];

// 不是每张表都有 id 列（goal_milestones / pair_members 是联合主键，settings 主键是 key，
// user_settings 主键是 user_id，pair_invites 主键是 code），
// 统一 ORDER BY id 会让整个备份直接崩掉（日志里的 backup_fail: column "id" does not exist）
// 统一 ORDER BY id 会让整个备份直接崩掉（日志里的 backup_fail: column "id" does not exist）
const ORDER_BY = {
  goal_milestones: 'goal_id, threshold',
  settings: 'key',
  usage_daily: 'user_id, usage_date, package_name',
  user_settings: 'user_id',
  pair_invites: 'code',
  pair_members: 'pair_id, user_id', // 联合主键，无 id 列
  zoowy_compactions: 'session_id',
  zoowy_turns: 'user_id, request_id',
  planning_drafts: 'id',
  zoowy_offers: 'id',
  schedule_reminder_settings: 'user_id',
  group_members: 'group_id, user_id',
  group_invites: 'code',
  activity_members: 'activity_id, user_id',
};

async function dumpAll(db) {
  if (db.pool && !db.inTransaction) return tx(db, dumpAll, { readOnly: true, timeoutMs: 30000 });
  const tables = {};
  for (const t of TABLES) {
    const order = ORDER_BY[t] || 'id';
    tables[t] = await db.all(`SELECT * FROM ${t} ORDER BY ${order}`);
  }
  return tables;
}

function csvEscape(v) {
  if (v === null || v === undefined) return '';
  const value = typeof v === 'object' ? JSON.stringify(v) : String(v);
  // Spreadsheet readers treat leading whitespace/control characters and =,+,-,@ as formula prefixes.
  const formula = typeof v === 'string' && (/^[\s\u0000-\u001f]*[=+\-@]/u.test(value) || /^[\t\r\n]/u.test(value));
  const s = formula ? "'" + value : value;
  if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function toCsv(rows) {
  if (!rows.length) return '';
  const head = Object.keys(rows[0]);
  const lines = [head.map(csvEscape).join(',')];
  for (const r of rows) {
    lines.push(head.map((h) => csvEscape(r[h])).join(','));
  }
  return lines.join('\r\n');
}

async function buildExportZip(db) {
  const tables = await dumpAll(db);
  const json = JSON.stringify(
    { app: 'footprint', version: 1, scope: 'full', exportedAt: new Date().toISOString(), tables },
    null,
    2
  );
  const zip = new AdmZip();
  zip.addFile('data.json', Buffer.from(json, 'utf8'));
  for (const t of TABLES) {
    zip.addFile(`${t}.csv`, Buffer.from(toCsv(tables[t] || []), 'utf8'));
  }
  return zip;
}

// 从导出 JSON 恢复：先备份当前库，再整表替换（事务内完成）。
async function restoreFromJson(db, jsonText, dataDir) {
  return require('./deletion-journal').withDeletionJournal(dataDir, async (journal) => {
  const data = JSON.parse(jsonText);
  if (data?.scope === 'personal' || data?.app === 'footprint-personal') {
    throw new Error('个人导出不能用于全库恢复，请选择管理员的完整备份');
  }
  if (!data || data.app !== 'footprint' || !data.tables || typeof data.tables !== 'object') {
    throw new Error('不是荔程碑的导出文件（缺少 app/tables 标记）');
  }
  const { applyHistoryDeletion } = require('./agent/history-privacy');
  const deletions = journal.entries;
  const { backupNow } = require('./backup');
  journal.assertCurrent();
  await backupNow(db, dataDir, journal);
  await tx(db, async (c) => {
    journal.assertCurrent();
    // 先清空 sessions / login_attempts：它们不在导出清单（登录态/限流状态不随恢复迁移），
    // 但 sessions 有 FK 指向 users，必须先删掉，否则下面的 DELETE FROM users 会撞外键。
    await c.exec('DELETE FROM sessions');
    await c.exec('DELETE FROM login_attempts');
    // 再按依赖逆序清空所有导出的业务表
    for (const t of [...TABLES].reverse()) {
      await c.exec(`DELETE FROM ${t}`);
    }
    for (const t of TABLES) {
      const rows = data.tables[t];
      if (!Array.isArray(rows) || !rows.length) continue;
      const cols = Object.keys(rows[0]);
      if (cols.some((column) => !/^[a-z_][a-z0-9_]*$/.test(column))) throw new Error('备份包含无效字段名');
      const sql = `INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
      for (const r of rows) {
        // A backup cannot resume work that belonged to a previous process.
        const restored = t === 'zoowy_turns' && ['running', 'cancelling'].includes(r.state)
          ? { ...r, state: 'failed' } : r;
        await c.run(sql, cols.map((k) => t === 'schedule_proposals' && ['options', 'receipt'].includes(k) && restored[k] !== null
          ? JSON.stringify(restored[k]) : restored[k]));
      }
    }
    // The journal is independent of the backup and must survive database replacement.
    for (const entry of deletions) { journal.assertCurrent(); await applyHistoryDeletion(c, entry); }
    // 显式 id 插入不会推进 SERIAL 序列，恢复后首次新建目标/兑换/注册会撞主键，这里逐表对齐。
    // 只处理带 id 列的表：pg_get_serial_sequence 对无 id 列的表（pair_members/settings 等）会直接报错，
    // 故先经 information_schema 确认存在 id 列。
    for (const t of TABLES) {
      const hasId = await c.get(
        `SELECT 1 AS h FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ? AND column_name = 'id'`,
        [t]
      );
      if (!hasId) continue;
      const seq = await c.get(`SELECT pg_get_serial_sequence(?, 'id') AS s`, [t]);
      if (!seq || !seq.s) continue;
      const max = await c.get(`SELECT MAX(id) AS m FROM ${t}`);
      if (max && max.m != null) {
        await c.exec(`SELECT setval('${seq.s}', ${max.m})`);
      } else {
        await c.exec(`SELECT setval('${seq.s}', 1, false)`);
      }
    }
    journal.assertCurrent();
  });
  return true;
  });
}

module.exports = { dumpAll, buildExportZip, restoreFromJson, TABLES, toCsv };
