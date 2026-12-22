// 校园积分：独立账，与个人积分 point_ledger 完全隔离。
// 学校发放 + 活动奖励入账，礼品兑换扣分；统一走 campus_point_ledger。
const { nowIso } = require('./tz');

// 校园积分余额
async function campusBalanceOf(db, userId) {
  const row = await db.get(
    'SELECT COALESCE(SUM(delta), 0) AS bal FROM campus_point_ledger WHERE user_id = ?',
    [userId]
  );
  return Number(row.bal);
}

// 校园积分流水写入（只增，含 balance_after 快照）
async function campusLedgerAdd(db, { userId, delta, type, refType = '', refId = 0, note = '' }) {
  // 同一学生的不同入账也要串行计算余额快照。
  await db.get('SELECT id FROM users WHERE id = ? FOR NO KEY UPDATE', [userId]);
  const row = await db.get(
    'SELECT COALESCE(SUM(delta), 0) AS bal FROM campus_point_ledger WHERE user_id = ?',
    [userId]
  );
  const balanceAfter = Number(row.bal) + delta;
  const info = await db.run(
    `INSERT INTO campus_point_ledger (user_id, delta, balance_after, type, ref_type, ref_id, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [userId, delta, balanceAfter, type, refType, refId, note, nowIso()]
  );
  return { id: Number(info.id), balanceAfter };
}

// 统一发放入口：学校手动（school_grant）与活动自动（activity_reward）都走这里。
// 只发正数，负发放直接拒绝（扣分只能走礼品兑换的 gift_redeem）。
async function grantCampusPoints(db, { userId, amount, type, note = '', refType = '', refId = 0 }) {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw Object.assign(new Error('发放数量需为正整数'), { status: 400 });
  }
  return campusLedgerAdd(db, { userId, delta: amount, type, note, refType, refId });
}

// 审计：grant / approve / reject / void 全记录（谁/何时/对谁/金额/理由）。返回审计记录 id（供冲销回填 refId）。
async function campusAudit(db, { actorId, action, targetUserId, amount = 0, refType = '', refId = 0, reason = '' }) {
  const info = await db.run(
    `INSERT INTO campus_audit (actor_id, action, target_user_id, amount, ref_type, ref_id, reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [actorId, action, targetUserId, amount, refType, refId, reason, nowIso()]
  );
  return { id: Number(info.id) };
}

// 冲销：写负条目（不删原流水），并记审计
async function voidCampusPoints(db, { userId, amount, reason, actorId, refId = 0 }) {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw Object.assign(new Error('冲销数量需为正整数'), { status: 400 });
  }
  const audit = await campusAudit(db, { actorId, action: 'void', targetUserId: userId, amount, refType: 'campus_audit', refId, reason });
  const entry = await campusLedgerAdd(db, { userId, delta: -amount, type: 'void', refType: 'campus_audit', refId, note: reason || '冲销' });
  return { ...entry, auditId: audit.id };
}

module.exports = { campusBalanceOf, campusLedgerAdd, grantCampusPoints, campusAudit, voidCampusPoints };
