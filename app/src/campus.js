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
async function grantCampusPoints(db, { userId, amount, type, note = '' }) {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw Object.assign(new Error('发放数量需为正整数'), { status: 400 });
  }
  return campusLedgerAdd(db, { userId, delta: amount, type, note });
}

module.exports = { campusBalanceOf, campusLedgerAdd, grantCampusPoints };
