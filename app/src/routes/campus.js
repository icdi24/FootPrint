// 校园积分：学校发放 / 活动奖励入账、兑换校内礼品。与个人积分 point_ledger 完全隔离。
const express = require('express');
const { makeMiddleware } = require('../middleware');
const { campusBalanceOf, campusLedgerAdd, grantCampusPoints, campusAudit, voidCampusPoints } = require('../campus');
const { tx } = require('../db');
const { nowIso } = require('../tz');
const log = require('../log');

module.exports = function campusRoutes(db) {
  const r = express.Router();
  const mw = makeMiddleware(db);

  // 我的校园积分余额 + 兑换记录
  r.get('/campus/me', mw.requireUser, async (req, res, next) => {
    try {
      const balance = await campusBalanceOf(db, req.user.id);
      const reds = await db.all(
        `SELECT cr.*, cg.title AS gift_title, cg.emoji AS gift_emoji
           FROM campus_redemptions cr
           LEFT JOIN campus_gifts cg ON cg.id = cr.gift_id
          WHERE cr.user_id = ? ORDER BY cr.id DESC LIMIT 100`,
        [req.user.id]
      );
      res.json({
        balance,
        redemptions: reds.map((x) => ({
          id: x.id, giftId: x.gift_id, giftTitle: x.gift_title, giftEmoji: x.gift_emoji,
          pointsCharged: Number(x.points_charged), status: x.status,
          appliedAt: x.applied_at, fulfilledAt: x.fulfilled_at,
        })),
      });
    } catch (e) { next(e); }
  });

  // 我的过审流水 + 余额（供③成就面板 / 数据导出取数）
  r.get('/campus/me/records', mw.requireUser, async (req, res, next) => {
    try {
      const balance = await campusBalanceOf(db, req.user.id);
      const records = await db.all(
        'SELECT id, delta, type, note, ref_type, ref_id, created_at FROM campus_point_ledger WHERE user_id = ? ORDER BY id DESC LIMIT 200',
        [req.user.id]
      );
      res.json({
        balance,
        records: records.map((x) => ({
          id: x.id, delta: Number(x.delta), type: x.type, note: x.note,
          refType: x.ref_type, refId: Number(x.ref_id), createdAt: x.created_at,
        })),
      });
    } catch (e) { next(e); }
  });

  // 校园礼品列表（仅 active）
  r.get('/campus/gifts', mw.requireUser, async (req, res, next) => {
    try {
      const gifts = await db.all(
        "SELECT * FROM campus_gifts WHERE status = 'active' ORDER BY id DESC"
      );
      res.json({
        redeemEnabled: String(process.env.CAMPUS_REDEEM_OPEN || '').toLowerCase() === '1',
        gifts: gifts.map((g) => ({
          id: g.id, title: g.title, description: g.description, emoji: g.emoji,
          imageId: g.image_id, pointsCost: Number(g.points_cost),
          stock: g.stock === null ? null : Number(g.stock),
        })),
      });
    } catch (e) { next(e); }
  });

  // 兑换礼品：扣校园积分 + 库存 -1，写兑换记录（简化流程，不做锁分/撤回）
  r.post('/campus/gifts/:id/redeem', mw.requireUser, async (req, res, next) => {
    try {
      // MVP 兑换冻结：默认关闭，后端拦一道防绕过（不只靠 UI 藏入口）；设 CAMPUS_REDEEM_OPEN=1 开放
      if (String(process.env.CAMPUS_REDEEM_OPEN || '').toLowerCase() !== '1') {
        return res.status(400).json({ error: '校园礼品兑换暂未开放' });
      }
      const gift = await db.get('SELECT * FROM campus_gifts WHERE id = ?', [Number(req.params.id) || 0]);
      if (!gift) return res.status(404).json({ error: '礼品不存在' });
      if (gift.status !== 'active') return res.status(400).json({ error: '礼品已下架' });
      if (gift.stock !== null && Number(gift.stock) <= 0) return res.status(400).json({ error: '礼品已兑完' });
      const cost = Number(gift.points_cost);
      const balance = await campusBalanceOf(db, req.user.id);
      if (balance < cost) return res.status(400).json({ error: `校园积分不够：还差 ${cost - balance} 分` });

      let redId;
      await tx(db, async (c) => {
        await campusLedgerAdd(c, {
          userId: req.user.id, delta: -cost, type: 'gift_redeem',
          refType: 'campus_gift', refId: gift.id, note: `兑换「${gift.title}」`,
        });
        const info = await c.run(
          "INSERT INTO campus_redemptions (gift_id, user_id, points_charged, status, applied_at) VALUES (?, ?, ?, 'applied', ?) RETURNING id",
          [gift.id, req.user.id, cost, nowIso()]
        );
        redId = Number(info.id);
        if (gift.stock !== null) {
          const newStock = Number(gift.stock) - 1;
          if (newStock <= 0) {
            await c.run("UPDATE campus_gifts SET stock = 0, status = 'archived', updated_at = ? WHERE id = ?", [nowIso(), gift.id]);
          } else {
            await c.run('UPDATE campus_gifts SET stock = ?, updated_at = ? WHERE id = ?', [newStock, nowIso(), gift.id]);
          }
        }
      });
      log.log('campus_redeem', `${req.user.nickname} 兑换校园礼品「${gift.title}」-${cost} 校园积分`);
      res.json({ ok: true, redemptionId: redId, balance: await campusBalanceOf(db, req.user.id) });
    } catch (e) { next(e); }
  });

  // 学校确认发放（供管理端；MVP 冻结，接口保留）
  r.post('/campus/redemptions/:id/done', mw.requireUser, mw.requireCampusAdmin, async (req, res, next) => {
    try {
      const red = await db.get('SELECT * FROM campus_redemptions WHERE id = ?', [Number(req.params.id) || 0]);
      if (!red) return res.status(404).json({ error: '兑换记录不存在' });
      if (red.status !== 'applied') return res.status(400).json({ error: '当前状态不能标记完成' });
      await db.run("UPDATE campus_redemptions SET status = 'done', fulfilled_at = ? WHERE id = ?", [nowIso(), red.id]);
      log.log('campus_redeem_done', `校园兑换 #${red.id} 已完成`);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  // 学校手动发放校园积分（仅 admin；note 必填；入审计）
  r.post('/campus/admin/grant', mw.requireUser, mw.requireSchoolAdmin, async (req, res, next) => {
    try {
      const b = req.body || {};
      const userId = Number(b.userId) || 0;
      const amount = Number(b.amount);
      const note = String(b.note || '').trim();
      if (!note) return res.status(400).json({ error: '发放备注（note）必填' });
      const target = await db.get('SELECT id, login_name, nickname FROM users WHERE id = ?', [userId]);
      if (!target) return res.status(404).json({ error: '用户不存在' });
      const result = await grantCampusPoints(db, { userId, amount, type: 'school_grant', note });
      await campusAudit(db, { actorId: req.user.id, action: 'grant', targetUserId: userId, amount, refId: result.id, reason: note });
      log.log('campus_grant', `学校向 ${target.login_name || target.nickname} 发放 ${amount} 校园积分`);
      res.json({ ok: true, balance: result.balanceAfter });
    } catch (e) { next(e); }
  });

  // 冲销校园积分（负条目，不删原流水；school_reviewer 冲自己过审的，admin 冲任意）
  r.post('/campus/admin/void', mw.requireUser, mw.requireCampusAdmin, async (req, res, next) => {
    try {
      const b = req.body || {};
      const userId = Number(b.userId) || 0;
      const amount = Number(b.amount);
      const refId = Number(b.refId) || 0;
      const reason = String(b.reason || '').trim();
      if (!reason) return res.status(400).json({ error: '冲销理由（reason）必填' });
      const target = await db.get('SELECT id FROM users WHERE id = ?', [userId]);
      if (!target) return res.status(404).json({ error: '用户不存在' });
      // school_reviewer 只能冲自己过审的流水：refId 必填且必须是自己的 approve 审计（堵 refId=0 绕过洞）
      if (req.user.role === 'school_reviewer') {
        if (!refId) return res.status(400).json({ error: '审核员冲销需提供原过审流水的 refId' });
        const orig = await db.get('SELECT id FROM campus_audit WHERE id = ? AND action = ? AND actor_id = ?', [refId, 'approve', req.user.id]);
        if (!orig) return res.status(403).json({ error: '只能冲销自己过审的流水' });
      }
      const result = await voidCampusPoints(db, { userId, amount, reason, actorId: req.user.id, refId });
      log.log('campus_void', `${req.user.login_name} 冲销 ${userId} 的 ${amount} 校园积分`);
      res.json({ ok: true, balance: result.balanceAfter });
    } catch (e) { next(e); }
  });

  // 管理端全量流水（admin 视角）：含负条目，支持按学生 / 类型 / 时间筛选（供「官方积分账 / 冲销记录」页签）
  r.get('/campus/admin/ledger', mw.requireUser, mw.requireCampusAdmin, async (req, res, next) => {
    try {
      const q = req.query || {};
      const where = [];
      const params = [];
      if (q.userId) { where.push('l.user_id = ?'); params.push(Number(q.userId)); }
      if (q.type) { where.push('l.type = ?'); params.push(String(q.type)); }
      if (q.from) { where.push('l.created_at >= ?'); params.push(String(q.from)); }
      if (q.to) { where.push('l.created_at <= ?'); params.push(String(q.to)); }
      const cond = where.length ? 'WHERE ' + where.join(' AND ') : '';
      const rows = await db.all(
        `SELECT l.*, u.login_name AS username, u.nickname, u.avatar
           FROM campus_point_ledger l LEFT JOIN users u ON u.id = l.user_id
           ${cond} ORDER BY l.id DESC LIMIT 500`,
        params
      );
      res.json({
        ledger: rows.map((x) => ({
          id: Number(x.id), userId: x.user_id, username: x.username, nickname: x.nickname, avatar: x.avatar,
          delta: Number(x.delta), balanceAfter: Number(x.balance_after), type: x.type,
          refType: x.ref_type, refId: Number(x.ref_id), note: x.note, createdAt: x.created_at,
        })),
      });
    } catch (e) { next(e); }
  });

  // 学校上架/创建校园礼品（供管理端；MVP 冻结，接口保留）
  r.post('/campus/admin/gifts', mw.requireUser, mw.requireCampusAdmin, async (req, res, next) => {
    try {
      const b = req.body || {};
      const title = String(b.title || '').trim();
      if (!title || title.length > 30) return res.status(400).json({ error: '礼品名称需为 1–30 字' });
      const pointsCost = Number(b.pointsCost);
      if (!Number.isInteger(pointsCost) || pointsCost < 1) return res.status(400).json({ error: '积分价需为正整数' });
      const stock = b.stock === undefined || b.stock === null ? null : Number(b.stock);
      if (stock !== null && (!Number.isInteger(stock) || stock < 0)) return res.status(400).json({ error: '库存需为非负整数' });
      const description = String(b.description || '').slice(0, 300);
      const emoji = String(b.emoji || '🎁').slice(0, 8);
      const info = await db.run(
        `INSERT INTO campus_gifts (title, description, emoji, points_cost, stock, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?, ?) RETURNING id`,
        [title, description, emoji, pointsCost, stock, nowIso(), nowIso()]
      );
      res.json({ gift: await db.get('SELECT * FROM campus_gifts WHERE id = ?', [Number(info.id)]) });
    } catch (e) { next(e); }
  });

  return r;
};
