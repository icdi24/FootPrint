const { tx } = require('../db');
// 学院活动：官方活动 / 参加 / 打卡 / 审核。审核通过自动发校园积分（activity_reward）。
const express = require('express');
const { makeMiddleware } = require('../middleware');
const { grantCampusPoints, campusAudit } = require('../campus');
const { nowIso, todayStr } = require('../tz');
const log = require('../log');

const MAX_TITLE = 40;
const MAX_DESC = 500;
const MAX_EVIDENCE = 500;

module.exports = function activitiesRoutes(db) {
  const r = express.Router();
  const mw = makeMiddleware(db);

  function activityBrief(a, memberCount, joined, myCheckin) {
    return {
      id: a.id, title: a.title, description: a.description, emoji: a.emoji,
      pointsReward: Number(a.points_reward), startDate: a.start_date || null, endDate: a.end_date || null,
      status: a.status, memberCount, joined, myCheckin, createdAt: a.created_at,
    };
  }

  async function isJoined(activityId, userId) {
    const m = await db.get('SELECT 1 FROM activity_members WHERE activity_id = ? AND user_id = ?', [activityId, userId]);
    return !!m;
  }

  async function memberCount(activityId) {
    const m = await db.get('SELECT COUNT(*)::int AS c FROM activity_members WHERE activity_id = ?', [activityId]);
    return Number(m.c);
  }

  // 学生在某活动的最新打卡状态（学生端看审核进度）
  async function myLatestCheckin(activityId, userId) {
    const c = await db.get(
      'SELECT id, status, reason, created_at FROM activity_checkins WHERE activity_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1',
      [activityId, userId]
    );
    return c ? { id: Number(c.id), status: c.status, reason: c.reason, createdAt: c.created_at } : null;
  }

  // 创建官方活动（管理端）
  r.post('/activities', mw.requireUser, mw.requireCampusAdmin, async (req, res, next) => {
    try {
      const b = req.body || {};
      const title = String(b.title || '').trim().slice(0, MAX_TITLE);
      if (!title) return res.status(400).json({ error: '活动名称不能为空' });
      const description = String(b.description || '').slice(0, MAX_DESC);
      const emoji = String(b.emoji || '📚').slice(0, 8);
      const pointsReward = Number(b.pointsReward) || 0;
      if (!Number.isInteger(pointsReward) || pointsReward < 0) return res.status(400).json({ error: '奖励积分需为非负整数' });
      const startDate = b.startDate ? String(b.startDate).slice(0, 10) : null;
      const endDate = b.endDate ? String(b.endDate).slice(0, 10) : null;
      const now = nowIso();
      const info = await db.run(
        `INSERT INTO activities (title, description, emoji, points_reward, start_date, end_date, status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?) RETURNING id`,
        [title, description, emoji, pointsReward, startDate, endDate, req.user.id, now, now]
      );
      const a = await db.get('SELECT * FROM activities WHERE id = ?', [Number(info.id)]);
      log.log('activity_create', `${req.user.login_name} 创建活动「${title}」`);
      res.status(201).json({ activity: activityBrief(a, 0, false, null) });
    } catch (e) { next(e); }
  });

  // 浏览活动：默认只回 active（进行中）；?includeEnded=1 含已结束/归档，供管理端处理遗留待审
  r.get('/activities', mw.requireUser, async (req, res, next) => {
    try {
      const includeEnded = req.query.includeEnded === '1';
      const where = includeEnded ? "status IN ('active','archived')" : "status = 'active'";
      const rows = await db.all(`SELECT * FROM activities WHERE ${where} ORDER BY id DESC`);
      const list = [];
      for (const a of rows) {
        list.push(activityBrief(a, await memberCount(a.id), await isJoined(a.id, req.user.id), await myLatestCheckin(a.id, req.user.id)));
      }
      res.json({ activities: list });
    } catch (e) { next(e); }
  });

  // 参加活动
  r.post('/activities/:id/join', mw.requireUser, async (req, res, next) => {
    try {
      const a = await db.get('SELECT * FROM activities WHERE id = ?', [Number(req.params.id) || 0]);
      if (!a) return res.status(404).json({ error: '活动不存在' });
      if (a.status !== 'active') return res.status(400).json({ error: '活动已结束' });
      const todoId = await tx(db, async (conn) => {
        const joined = await conn.run(
          'INSERT INTO activity_members (activity_id,user_id,joined_at) VALUES (?,?,?) ON CONFLICT DO NOTHING',
          [a.id, req.user.id, nowIso()]
        );
        if (!joined.changes) throw Object.assign(new Error('你已经参加过这个活动了'), { status: 400 });
        const card = await conn.run(
          `INSERT INTO todos (user_id, activity_id, title, note, date_tag, due_date, estimated_minutes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 30, ?, ?) RETURNING id`,
          [req.user.id, a.id, a.title, '学院活动「' + a.title + '」', a.start_date ? 'date' : 'anytime', a.start_date || null, nowIso(), nowIso()]
        );
        return card.id;
      });
      log.log('activity_join', `${req.user.login_name} 参加活动「${a.title}」`);
      res.json({ ok: true, joined: true, activityId: a.id, todoId });
    } catch (e) { next(e); }
  });

  // 提交打卡（预检：已 join + 活动期内 + 证据非空）
  r.post('/activities/:id/checkin', mw.requireUser, async (req, res, next) => {
    try {
      const a = await db.get('SELECT * FROM activities WHERE id = ?', [Number(req.params.id) || 0]);
      if (!a) return res.status(404).json({ error: '活动不存在' });
      if (a.status !== 'active') return res.status(400).json({ error: '活动已结束' });
      const today = todayStr();
      if (a.start_date && today < a.start_date) return res.status(400).json({ error: '活动还没开始' });
      if (a.end_date && today > a.end_date) return res.status(400).json({ error: '活动已结束' });
      const b = req.body || {};
      const evidenceText = String(b.evidenceText || '').trim().slice(0, MAX_EVIDENCE);
      const evidenceIds = b.evidenceIds ?? [];
      if (!Array.isArray(evidenceIds) || evidenceIds.some(id => !Number.isInteger(id) || id <= 0 || id > 2147483647)) {
        return res.status(400).json({ error: '图片编号无效，请重新上传' });
      }
      if (!evidenceText && !evidenceIds.length) return res.status(400).json({ error: '证据不能为空（文字或图片至少一个）' });
      const info = await tx(db, async (conn) => {
        // 首次打卡还没有 checkin 行，锁住报名记录来串行化同一学生的提交。
        const member = await conn.get(
          'SELECT 1 FROM activity_members WHERE activity_id=? AND user_id=? FOR UPDATE', [a.id, req.user.id]);
        if (!member) throw Object.assign(new Error('先参加活动再打卡'), { status: 400 });
        const prev = await conn.get(
          `SELECT id, status FROM activity_checkins WHERE activity_id=? AND user_id=?
           ORDER BY (status <> 'rejected') DESC, id DESC LIMIT 1`, [a.id, req.user.id]);
        if (prev && prev.status !== 'rejected') {
          throw Object.assign(new Error('该活动已有待审或通过的打卡，请刷新活动列表'), { status: 409 });
        }
        if (evidenceIds.length) {
          const images = await conn.get(
            "SELECT COUNT(*)::int AS n FROM uploads WHERE user_id=? AND kind='evidence' AND id=ANY(?::int[])",
            [req.user.id, evidenceIds]);
          if (images.n !== evidenceIds.length) throw Object.assign(new Error('图片不可用或重复，请重新选择'), { status: 400 });
        }
        return conn.run(
          `INSERT INTO activity_checkins (activity_id, user_id, evidence_text, evidence_ids, status, resubmit_of, created_at)
           VALUES (?, ?, ?, ?, 'pending', ?, ?) RETURNING id`,
          [a.id, req.user.id, evidenceText, evidenceIds.join(','), prev?.id ?? null, nowIso()]
        );
      });
      log.log('activity_checkin', `${req.user.login_name} 活动「${a.title}」打卡 #${Number(info.id)}`);
      res.status(201).json({ ok: true, checkinId: Number(info.id) });
    } catch (e) { next(e); }
  });

  // 待审核打卡（管理端）
  r.get('/activities/:id/checkins', mw.requireUser, mw.requireCampusAdmin, async (req, res, next) => {
    try {
      const a = await db.get('SELECT * FROM activities WHERE id = ?', [Number(req.params.id) || 0]);
      if (!a) return res.status(404).json({ error: '活动不存在' });
      const rows = await db.all(
        `SELECT c.*, u.login_name AS username, u.avatar FROM activity_checkins c JOIN users u ON u.id = c.user_id
          WHERE c.activity_id = ? AND c.status = 'pending' ORDER BY c.id ASC`,
        [a.id]
      );
      res.json({
        checkins: rows.map((c) => ({
          id: c.id, userId: c.user_id, username: c.username, avatar: c.avatar,
          evidenceText: c.evidence_text, evidenceIds: c.evidence_ids ? c.evidence_ids.split(',').map(Number) : [],
          resubmitOf: c.resubmit_of, createdAt: c.created_at,
        })),
      });
    } catch (e) { next(e); }
  });

  // 审核通过：自动发校园积分 + 入审计
  r.post('/activities/:id/checkins/:checkinId/approve', mw.requireUser, mw.requireCampusAdmin, async (req, res, next) => {
    try {
      const result = await tx(db, async (conn) => {
        const a = await conn.get('SELECT * FROM activities WHERE id = ?', [Number(req.params.id) || 0]);
        if (!a) throw Object.assign(new Error('活动不存在'), { status: 404 });
        const c = await conn.get('SELECT * FROM activity_checkins WHERE id = ? AND activity_id = ? FOR UPDATE', [Number(req.params.checkinId) || 0, a.id]);
        if (!c) throw Object.assign(new Error('打卡不存在'), { status: 404 });
        if (c.status !== 'pending') throw Object.assign(new Error('当前状态不能审核'), { status: 400 });
        await conn.run("UPDATE activity_checkins SET status = 'approved', reviewed_by = ?, reviewed_at = ? WHERE id = ?", [req.user.id, nowIso(), c.id]);
        const reward = Number(a.points_reward);
        if (reward > 0) {
          await grantCampusPoints(conn, { userId: c.user_id, amount: reward, type: 'activity_reward', refType: 'activity_checkin', refId: c.id, note: `活动「${a.title}」打卡奖励` });
        }
        const audit = await campusAudit(conn, { actorId: req.user.id, action: 'approve', targetUserId: c.user_id, amount: reward, refType: 'activity_checkin', refId: c.id, reason: a.title });
        return { ok: true, reward, auditId: audit.id };
      });
      log.log('activity_approve', `${req.user.login_name} 通过活动打卡 #${req.params.checkinId}`);
      res.json(result);
    } catch (e) { next(e); }
  });

  // 驳回（可重交）
  r.post('/activities/:id/checkins/:checkinId/reject', mw.requireUser, mw.requireCampusAdmin, async (req, res, next) => {
    try {
      const result = await tx(db, async (conn) => {
        const a = await conn.get('SELECT * FROM activities WHERE id = ?', [Number(req.params.id) || 0]);
        if (!a) throw Object.assign(new Error('活动不存在'), { status: 404 });
        const c = await conn.get('SELECT * FROM activity_checkins WHERE id = ? AND activity_id = ? FOR UPDATE', [Number(req.params.checkinId) || 0, a.id]);
        if (!c) throw Object.assign(new Error('打卡不存在'), { status: 404 });
        if (c.status !== 'pending') throw Object.assign(new Error('当前状态不能审核'), { status: 400 });
        const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : '';
        if (!reason) throw Object.assign(new Error('驳回理由必填'), { status: 400 });
        await conn.run("UPDATE activity_checkins SET status = 'rejected', reason = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?", [reason, req.user.id, nowIso(), c.id]);
        const audit = await campusAudit(conn, { actorId: req.user.id, action: 'reject', targetUserId: c.user_id, refType: 'activity_checkin', refId: c.id, reason: reason || a.title });
        return { ok: true, auditId: audit.id };
      });
      log.log('activity_reject', `${req.user.login_name} 驳回活动打卡 #${req.params.checkinId}`);
      res.json(result);
    } catch (e) { next(e); }
  });

  // tx 回滚后再返回活动业务错误；其余异常仍交给全局 500 处理。
  r.use((err, req, res, next) => {
    if (res.headersSent || ![400, 404, 409].includes(err.status)) return next(err);
    res.status(err.status).json({ error: err.message });
  });
  return r;
};
