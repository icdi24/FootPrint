// 校园积分：学校发放 / 活动奖励入账、兑换校内礼品。与个人积分 point_ledger 完全隔离。
const express = require('express');
const { makeMiddleware } = require('../middleware');
const { campusBalanceOf, campusLedgerAdd, grantCampusPoints } = require('../campus');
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

  // 校园礼品列表（仅 active）
  r.get('/campus/gifts', mw.requireUser, async (req, res, next) => {
    try {
      const gifts = await db.all(
        "SELECT * FROM campus_gifts WHERE status = 'active' ORDER BY id DESC"
      );
      res.json({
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

  // 学校确认发放（供管理端）
  r.post('/campus/redemptions/:id/done', mw.requireUser, mw.requireAdmin, async (req, res, next) => {
    try {
      const red = await db.get('SELECT * FROM campus_redemptions WHERE id = ?', [Number(req.params.id) || 0]);
      if (!red) return res.status(404).json({ error: '兑换记录不存在' });
      if (red.status !== 'applied') return res.status(400).json({ error: '当前状态不能标记完成' });
      await db.run("UPDATE campus_redemptions SET status = 'done', fulfilled_at = ? WHERE id = ?", [nowIso(), red.id]);
      log.log('campus_redeem_done', `校园兑换 #${red.id} 已完成`);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  // 学校手动发放校园积分（供管理端）
  r.post('/campus/admin/grant', mw.requireUser, mw.requireAdmin, async (req, res, next) => {
    try {
      const b = req.body || {};
      const userId = Number(b.userId) || 0;
      const amount = Number(b.amount);
      const note = String(b.note || '');
      const target = await db.get('SELECT id, login_name, nickname FROM users WHERE id = ?', [userId]);
      if (!target) return res.status(404).json({ error: '用户不存在' });
      const result = await grantCampusPoints(db, { userId, amount, type: 'school_grant', note });
      log.log('campus_grant', `学校向 ${target.login_name || target.nickname} 发放 ${amount} 校园积分`);
      res.json({ ok: true, balance: result.balanceAfter });
    } catch (e) { next(e); }
  });

  // 学校上架/创建校园礼品（供管理端）
  r.post('/campus/admin/gifts', mw.requireUser, mw.requireAdmin, async (req, res, next) => {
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
