// 小组共同目标：与双人绑定（pairs/pair_members）完全并行的多人维度。
// 小组 5 张表写点集中在本文件，用显式 group_id 关联，不用触发器、不碰 point_ledger。
const express = require('express');
const crypto = require('crypto');
const { makeMiddleware } = require('../middleware');
const { memberOf, groupOwner, memberGroups } = require('../group');
const { tx } = require('../db');
const { nowIso, todayStr } = require('../tz');
const log = require('../log');

const METRIC_TYPES = ['count', 'duration', 'checkin_days'];
const ORG_TYPES = ['', 'class', 'club', 'college'];
const MAX_NAME = 40;
const MAX_DESC = 500;
const MAX_NOTE = 500;
const MAX_APPLY_MSG = 200;
const INVITE_HOURS = 24;

// 组级总榜折算：把三种计量统一折成「分钟」（系数暂为常量，可后续迁到 settings 表）
// count 1 次 = 30 分钟；duration amount 已是分钟；checkin_days 1 天 = 120 分钟（2 小时）
const GROUP_METRIC_MINUTES = { count: 30, duration: 1, checkin_days: 120 };

// 生成折算 SQL 表达式（可带表别名，如 'gc' → gc.amount * 30）
function metricMinutesExpr(alias) {
  const p = alias ? alias + '.' : '';
  const cases = METRIC_TYPES.map((mt) => `WHEN '${mt}' THEN ${p}amount * ${GROUP_METRIC_MINUTES[mt]}`).join(' ');
  return `CASE ${p}metric_type ${cases} ELSE ${p}amount END`;
}

function newInviteCode() {
  return crypto.randomBytes(6).toString('hex').toUpperCase();
}

const httpError = (status, message) => Object.assign(new Error(message), { status });

const toNum = (v) => Number(v);

async function memberCountOf(db, groupId) {
  const r = await db.get(
    "SELECT COUNT(*)::int AS c FROM group_members WHERE group_id = ? AND status = 'active'",
    [groupId]
  );
  return Number(r.c);
}

async function goalProgress(db, goalId) {
  const r = await db.get(
    'SELECT COALESCE(SUM(amount), 0) AS p FROM group_contributions WHERE group_goal_id = ?',
    [goalId]
  );
  return toNum(r.p);
}

// 把一条 group_goals 行序列化为带 progress/ratio 的对象；progress 由调用方传入（单条/批量共用）
function goalWithProgress(g, progress) {
  const p = toNum(progress);
  const target = toNum(g.target_value);
  return {
    id: g.id,
    groupId: g.group_id,
    createdBy: g.created_by,
    title: g.title,
    emoji: g.emoji,
    description: g.description,
    metricType: g.metric_type,
    unit: g.unit,
    targetValue: target,
    startDate: g.start_date || null,
    endDate: g.end_date || null,
    status: g.status,
    progress: p,
    ratio: target > 0 ? Number((p / target).toFixed(4)) : 0,
    createdAt: g.created_at,
    updatedAt: g.updated_at,
  };
}

// 批量：一次查询聚合组内所有目标 progress（利用冗余 group_id 列），避免 N+1
async function goalsWithProgress(db, groupId, rows) {
  if (!rows.length) return [];
  const agg = await db.all(
    'SELECT group_goal_id, COALESCE(SUM(amount), 0) AS p FROM group_contributions WHERE group_id = ? GROUP BY group_goal_id',
    [groupId]
  );
  const map = new Map(agg.map((r) => [Number(r.group_goal_id), toNum(r.p)]));
  return rows.map((g) => goalWithProgress(g, map.get(g.id) || 0));
}

function groupBrief(g, memberCount, myRole) {
  return {
    id: g.id,
    name: g.name,
    emoji: g.emoji,
    description: g.description,
    isPublic: Number(g.is_public) === 1,
    isOfficial: Number(g.is_official) === 1,
    orgType: g.org_type || '',
    status: g.status,
    memberCount,
    myRole,
    createdAt: g.created_at,
  };
}

module.exports = function groupsRoutes(db) {
  const r = express.Router();
  const mw = makeMiddleware(db);
  const { notifyUser } = require('../ws'); // 延迟 require，避免加载顺序耦合

  // ── 路由内中间件 ────────────────────────────────────────────
  async function loadGroup(req, res, next) {
    try {
      const g = await db.get('SELECT * FROM groups WHERE id = ?', [Number(req.params.id) || 0]);
      if (!g) return res.status(404).json({ error: '小组不存在' });
      req.group = g;
      next();
    } catch (e) { next(e); }
  }

  async function requireMember(req, res, next) {
    try {
      if (!(await memberOf(db, req.user.id, req.group.id))) {
        return res.status(403).json({ error: '你不是这个小组的成员' });
      }
      next();
    } catch (e) { next(e); }
  }

  async function requireOwner(req, res, next) {
    try {
      if (!(await groupOwner(db, req.group.id, req.user.id))) {
        return res.status(403).json({ error: '只有组长能这样操作' });
      }
      next();
    } catch (e) { next(e); }
  }

  function requireActive(req, res, next) {
    if (req.group.status !== 'active') return res.status(400).json({ error: '小组已解散' });
    next();
  }

  async function loadGoal(req, res, next) {
    try {
      const g = await db.get('SELECT * FROM group_goals WHERE id = ?', [Number(req.params.goalId) || 0]);
      if (!g || Number(g.group_id) !== Number(req.group.id)) {
        return res.status(404).json({ error: '目标不存在' });
      }
      req.groupGoal = g;
      next();
    } catch (e) { next(e); }
  }

  // ── 建组 / 我的组 / 搜索（先于 /groups/:id 注册）────────────────
  r.post('/groups', mw.requireUser, async (req, res, next) => {
    try {
      const b = req.body || {};
      const name = String(b.name || '').trim().slice(0, MAX_NAME);
      if (!name) return res.status(400).json({ error: '组名不能为空' });
      const emoji = String(b.emoji || '🏕️').slice(0, 8);
      const description = String(b.description || '').slice(0, MAX_DESC);
      const isPublic = b.isPublic ? 1 : 0;
      const orgType = String(b.orgType || '').trim();
      if (orgType && !ORG_TYPES.includes(orgType)) return res.status(400).json({ error: '组织类型无效' });
      const now = nowIso();
      let groupId;
      await tx(db, async (c) => {
        const info = await c.run(
          'INSERT INTO groups (owner_id, name, emoji, description, is_public, is_official, org_type, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?) RETURNING id',
          [req.user.id, name, emoji, description, isPublic, orgType, 'active', now, now]
        );
        groupId = Number(info.id);
        await c.run(
          "INSERT INTO group_members (group_id, user_id, role, status, joined_at) VALUES (?, ?, 'owner', 'active', ?)",
          [groupId, req.user.id, now]
        );
      });
      const g = await db.get('SELECT * FROM groups WHERE id = ?', [groupId]);
      log.log('group_create', `${req.user.login_name} 创建小组「${name}」#${groupId}`);
      res.status(201).json(groupBrief(g, 1, 'owner'));
    } catch (e) { next(e); }
  });

  r.get('/groups/mine', mw.requireUser, async (req, res, next) => {
    try {
      const rows = await memberGroups(db, req.user.id);
      res.json({ groups: rows.map((g) => groupBrief(g, Number(g.member_count), g.role)) });
    } catch (e) { next(e); }
  });

  r.get('/groups/search', mw.requireUser, async (req, res, next) => {
    try {
      const q = String(req.query.q || '').trim();
      const like = q ? `%${q}%` : null;
      const rows = like
        ? await db.all(
            `SELECT g.*, (SELECT COUNT(*)::int FROM group_members gm WHERE gm.group_id = g.id AND gm.status = 'active') AS member_count
               FROM groups g
              WHERE g.status = 'active' AND g.is_public = 1 AND g.name ILIKE ?
                AND NOT EXISTS (SELECT 1 FROM group_members gm2 WHERE gm2.group_id = g.id AND gm2.user_id = ? AND gm2.status = 'active')
              ORDER BY g.id DESC LIMIT 50`,
            [like, req.user.id]
          )
        : await db.all(
            `SELECT g.*, (SELECT COUNT(*)::int FROM group_members gm WHERE gm.group_id = g.id AND gm.status = 'active') AS member_count
               FROM groups g
              WHERE g.status = 'active' AND g.is_public = 1
                AND NOT EXISTS (SELECT 1 FROM group_members gm2 WHERE gm2.group_id = g.id AND gm2.user_id = ? AND gm2.status = 'active')
              ORDER BY g.id DESC LIMIT 50`,
            [req.user.id]
          );
      res.json({
        groups: rows.map((g) => ({
          id: g.id, name: g.name, emoji: g.emoji, description: g.description,
          memberCount: Number(g.member_count), isPublic: true, createdAt: g.created_at,
        })),
      });
    } catch (e) { next(e); }
  });

  // ── 组详情 / 资料 ───────────────────────────────────────────
  r.get('/groups/:id', mw.requireUser, loadGroup, requireMember, async (req, res, next) => {
    try {
      const g = req.group;
      const [members, goals] = await Promise.all([
        db.all(
          `SELECT u.id, u.login_name AS username, u.avatar, gm.role, gm.status, gm.joined_at,
                  COALESCE(SUM(${metricMinutesExpr('gc')}), 0) AS contribution
             FROM group_members gm
             JOIN users u ON u.id = gm.user_id
             LEFT JOIN group_contributions gc ON gc.group_id = gm.group_id AND gc.user_id = gm.user_id
            WHERE gm.group_id = ?
            GROUP BY u.id, u.login_name, u.avatar, gm.role, gm.status, gm.joined_at
            ORDER BY gm.joined_at ASC`,
          [g.id]
        ),
        db.all("SELECT * FROM group_goals WHERE group_id = ? AND status IN ('active','achieved') ORDER BY id DESC", [g.id]),
      ]);
      const myRole = (await db.get(
        "SELECT role FROM group_members WHERE group_id = ? AND user_id = ? AND status = 'active'",
        [g.id, req.user.id]
      ))?.role || null;
      const goalList = await goalsWithProgress(db, g.id, goals);
      let applications = [];
      if (myRole === 'owner') {
        applications = (await db.all(
          `SELECT a.id, a.user_id, a.message, a.created_at, u.login_name AS username, u.avatar
             FROM group_applications a JOIN users u ON u.id = a.user_id
            WHERE a.group_id = ? AND a.status = 'pending' ORDER BY a.id ASC`,
          [g.id]
        )).map((a) => ({
          id: a.id, userId: a.user_id, username: a.username, avatar: a.avatar,
          message: a.message, createdAt: a.created_at,
        }));
      }
      res.json({
        ...groupBrief(g, members.filter((m) => m.status === 'active').length, myRole),
        ownerId: g.owner_id,
        members: members.map((m) => ({
          id: m.id, username: m.username, avatar: m.avatar, role: m.role,
          status: m.status, joinedAt: m.joined_at, contribution: toNum(m.contribution),
        })),
        goals: goalList,
        applications,
      });
    } catch (e) { next(e); }
  });

  r.patch('/groups/:id', mw.requireUser, loadGroup, requireOwner, requireActive, async (req, res, next) => {
    try {
      const b = req.body || {};
      const fields = [];
      const params = [];
      if (b.name !== undefined) {
        const v = String(b.name).trim().slice(0, MAX_NAME);
        if (!v) return res.status(400).json({ error: '组名不能为空' });
        fields.push('name = ?'); params.push(v);
      }
      if (b.emoji !== undefined) { fields.push('emoji = ?'); params.push(String(b.emoji).slice(0, 8)); }
      if (b.description !== undefined) { fields.push('description = ?'); params.push(String(b.description).slice(0, MAX_DESC)); }
      if (b.isPublic !== undefined) { fields.push('is_public = ?'); params.push(b.isPublic ? 1 : 0); }
      if (b.orgType !== undefined) {
        const v = String(b.orgType || '').trim();
        if (v && !ORG_TYPES.includes(v)) return res.status(400).json({ error: '组织类型无效' });
        fields.push('org_type = ?'); params.push(v);
      }
      if (!fields.length) return res.json(groupBrief(req.group, await memberCountOf(db, req.group.id), 'owner'));
      fields.push('updated_at = ?'); params.push(nowIso());
      params.push(req.group.id);
      await db.run(`UPDATE groups SET ${fields.join(', ')} WHERE id = ?`, params);
      const g = await db.get('SELECT * FROM groups WHERE id = ?', [req.group.id]);
      res.json(groupBrief(g, await memberCountOf(db, g.id), 'owner'));
    } catch (e) { next(e); }
  });

  // 学校认证官方小组（管理端）：置 is_official=1 + 组织类型
  r.post('/groups/:id/official', mw.requireUser, mw.requireAdmin, loadGroup, async (req, res, next) => {
    try {
      const b = req.body || {};
      const orgType = String(b.orgType || '').trim();
      if (orgType && !ORG_TYPES.includes(orgType)) return res.status(400).json({ error: '组织类型无效' });
      await db.run(
        'UPDATE groups SET is_official = 1, org_type = ?, updated_at = ? WHERE id = ?',
        [orgType, nowIso(), req.group.id]
      );
      const g = await db.get('SELECT * FROM groups WHERE id = ?', [req.group.id]);
      log.log('group_official', `${req.user.login_name} 认证小组 #${req.group.id} 为官方（${orgType || '未分类'}）`);
      res.json(groupBrief(g, await memberCountOf(db, g.id), 'owner'));
    } catch (e) { next(e); }
  });

  // ── 申请 / 处理 ─────────────────────────────────────────────
  r.post('/groups/:id/apply', mw.requireUser, loadGroup, requireActive, async (req, res, next) => {
    try {
      const g = req.group;
      if (Number(g.is_public) !== 1) return res.status(400).json({ error: '这是私密小组，不能直接申请加入' });
      if (await memberOf(db, req.user.id, g.id)) return res.status(400).json({ error: '你已经是这个小组的成员了' });
      const dup = await db.get(
        "SELECT 1 FROM group_applications WHERE group_id = ? AND user_id = ? AND status = 'pending'",
        [g.id, req.user.id]
      );
      if (dup) return res.status(409).json({ error: '你已有待处理的申请' });
      const message = String((req.body && req.body.message) || '').slice(0, MAX_APPLY_MSG);
      const info = await db.run(
        "INSERT INTO group_applications (group_id, user_id, message, status, created_at) VALUES (?, ?, ?, 'pending', ?) RETURNING id",
        [g.id, req.user.id, message, nowIso()]
      );
      notifyUser(g.owner_id, { type: 'group_application', groupId: g.id, groupName: g.name });
      log.log('group_apply', `${req.user.login_name} 申请加入小组 ${g.id}`);
      res.status(201).json({ ok: true, applicationId: Number(info.id) });
    } catch (e) { next(e); }
  });

  r.get('/groups/:id/applications', mw.requireUser, loadGroup, requireOwner, async (req, res, next) => {
    try {
      const rows = await db.all(
        `SELECT a.id, a.user_id, a.message, a.status, a.created_at, u.login_name AS username, u.avatar
           FROM group_applications a JOIN users u ON u.id = a.user_id
          WHERE a.group_id = ? AND a.status = 'pending'
          ORDER BY a.id ASC`,
        [req.group.id]
      );
      res.json({
        applications: rows.map((a) => ({
          id: a.id, userId: a.user_id, username: a.username, avatar: a.avatar,
          message: a.message, createdAt: a.created_at,
        })),
      });
    } catch (e) { next(e); }
  });

  r.post('/groups/applications/:appId/approve', mw.requireUser, async (req, res, next) => {
    try {
      const appId = Number(req.params.appId) || 0;
      const app = await db.get("SELECT * FROM group_applications WHERE id = ? AND status = 'pending'", [appId]);
      if (!app) return res.status(404).json({ error: '申请不存在或已处理' });
      const g = await db.get('SELECT * FROM groups WHERE id = ?', [app.group_id]);
      if (!g || g.status !== 'active') return res.status(400).json({ error: '小组不存在或已解散' });
      if (!(await groupOwner(db, g.id, req.user.id))) return res.status(403).json({ error: '只有组长能处理申请' });
      const now = nowIso();
      const already = await db.get(
        "SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ? AND status = 'active'",
        [g.id, app.user_id]
      );
      await tx(db, async (c) => {
        await c.run("UPDATE group_applications SET status = 'approved', responded_at = ? WHERE id = ?", [now, appId]);
        if (!already) {
          await c.run(
            `INSERT INTO group_members (group_id, user_id, role, status, joined_at) VALUES (?, ?, 'member', 'active', ?)
             ON CONFLICT (group_id, user_id) DO UPDATE SET status='active', joined_at=EXCLUDED.joined_at
             WHERE group_members.status='left'`,
            [g.id, app.user_id, now]
          );
        }
      });
      notifyUser(app.user_id, { type: 'group_application_approved', groupId: g.id, groupName: g.name });
      log.log('group_approve', `${req.user.login_name} 通过 ${app.user_id} 加入小组 ${g.id}`);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  r.post('/groups/applications/:appId/reject', mw.requireUser, async (req, res, next) => {
    try {
      const appId = Number(req.params.appId) || 0;
      const app = await db.get("SELECT * FROM group_applications WHERE id = ? AND status = 'pending'", [appId]);
      if (!app) return res.status(404).json({ error: '申请不存在或已处理' });
      const g = await db.get('SELECT * FROM groups WHERE id = ?', [app.group_id]);
      if (!(await groupOwner(db, g.id, req.user.id))) return res.status(403).json({ error: '只有组长能处理申请' });
      await db.run("UPDATE group_applications SET status = 'rejected', responded_at = ? WHERE id = ?", [nowIso(), appId]);
      notifyUser(app.user_id, { type: 'group_application_rejected', groupId: g.id, groupName: g.name });
      log.log('group_reject', `${req.user.login_name} 拒绝 ${app.user_id} 加入小组 ${g.id}`);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  r.post('/groups/applications/:appId/withdraw', mw.requireUser, async (req, res, next) => {
    try {
      const appId = Number(req.params.appId) || 0;
      const app = await db.get("SELECT * FROM group_applications WHERE id = ? AND status = 'pending'", [appId]);
      if (!app) return res.status(404).json({ error: '申请不存在或已处理' });
      if (Number(app.user_id) !== Number(req.user.id)) return res.status(403).json({ error: '只能撤回自己的申请' });
      await db.run("UPDATE group_applications SET status = 'withdrawn', responded_at = ? WHERE id = ?", [nowIso(), appId]);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  // ── 共同目标 / 贡献 ─────────────────────────────────────────
  r.post('/groups/:id/goals', mw.requireUser, loadGroup, requireMember, requireActive, async (req, res, next) => {
    try {
      const b = req.body || {};
      const title = String(b.title || '').trim().slice(0, MAX_NAME);
      if (!title) return res.status(400).json({ error: '目标标题不能为空' });
      const metricType = String(b.metricType || 'count');
      if (!METRIC_TYPES.includes(metricType)) return res.status(400).json({ error: '计量类型不支持' });
      const unit = String(b.unit || '').trim().slice(0, 20)
        || (metricType === 'duration' ? '分钟' : metricType === 'checkin_days' ? '天' : '次');
      const targetValue = Number(b.targetValue);
      if (!Number.isFinite(targetValue) || targetValue <= 0) return res.status(400).json({ error: '目标值必须是正数' });
      const emoji = String(b.emoji || '🎯').slice(0, 8);
      const description = String(b.description || '').slice(0, MAX_DESC);
      const startDate = b.startDate ? String(b.startDate).slice(0, 10) : null;
      const endDate = b.endDate ? String(b.endDate).slice(0, 10) : null;
      const now = nowIso();
      const info = await db.run(
        `INSERT INTO group_goals (group_id, created_by, title, emoji, description, metric_type, unit, target_value, start_date, end_date, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?) RETURNING id`,
        [req.group.id, req.user.id, title, emoji, description, metricType, unit, targetValue, startDate, endDate, now, now]
      );
      const g = await db.get('SELECT * FROM group_goals WHERE id = ?', [Number(info.id)]);
      log.log('group_goal_create', `${req.user.login_name} 在小组 ${req.group.id} 建目标「${title}」`);
      res.status(201).json(goalWithProgress(g, 0));
    } catch (e) { next(e); }
  });

  r.get('/groups/:id/goals', mw.requireUser, loadGroup, requireMember, async (req, res, next) => {
    try {
      const rows = await db.all(
        "SELECT * FROM group_goals WHERE group_id = ? AND status IN ('active','achieved') ORDER BY id DESC",
        [req.group.id]
      );
      res.json({ goals: await goalsWithProgress(db, req.group.id, rows) });
    } catch (e) { next(e); }
  });

  r.get('/groups/:id/goals/:goalId', mw.requireUser, loadGroup, requireMember, loadGoal, async (req, res, next) => {
    try {
      const detail = goalWithProgress(req.groupGoal, await goalProgress(db, req.groupGoal.id));
      const contribs = await db.all(
        `SELECT gc.*, u.login_name AS username, u.avatar
           FROM group_contributions gc JOIN users u ON u.id = gc.user_id
          WHERE gc.group_goal_id = ? ORDER BY gc.id DESC`,
        [req.groupGoal.id]
      );
      detail.contributions = contribs.map((c) => ({
        id: c.id, userId: c.user_id, username: c.username, avatar: c.avatar,
        amount: toNum(c.amount), metricType: c.metric_type, contribDate: c.contrib_date,
        note: c.note, createdAt: c.created_at,
      }));
      res.json(detail);
    } catch (e) { next(e); }
  });

  r.patch('/groups/:id/goals/:goalId', mw.requireUser, loadGroup, requireMember, requireActive, loadGoal, async (req, res, next) => {
    try {
      const g = req.groupGoal;
      const isCreator = Number(g.created_by) === Number(req.user.id);
      const isOwner = await groupOwner(db, req.group.id, req.user.id);
      if (!isCreator && !isOwner) return res.status(403).json({ error: '只有创建人或组长能改目标' });
      if (g.status === 'archived') return res.status(400).json({ error: '目标已归档' });
      const b = req.body || {};
      const fields = [];
      const params = [];
      if (b.title !== undefined) {
        const v = String(b.title).trim().slice(0, MAX_NAME);
        if (!v) return res.status(400).json({ error: '目标标题不能为空' });
        fields.push('title = ?'); params.push(v);
      }
      if (b.description !== undefined) { fields.push('description = ?'); params.push(String(b.description).slice(0, MAX_DESC)); }
      if (b.emoji !== undefined) { fields.push('emoji = ?'); params.push(String(b.emoji).slice(0, 8)); }
      if (b.unit !== undefined) { fields.push('unit = ?'); params.push(String(b.unit).trim().slice(0, 20) || '次'); }
      if (b.targetValue !== undefined) {
        if (g.status === 'achieved') return res.status(400).json({ error: '已达成目标不能再改目标值' });
        const v = Number(b.targetValue);
        if (!Number.isFinite(v) || v <= 0) return res.status(400).json({ error: '目标值必须是正数' });
        fields.push('target_value = ?'); params.push(v);
      }
      if (!fields.length) return res.json(goalWithProgress(g, await goalProgress(db, g.id)));
      fields.push('updated_at = ?'); params.push(nowIso());
      params.push(g.id);
      await db.run(`UPDATE group_goals SET ${fields.join(', ')} WHERE id = ?`, params);
      const updated = await db.get('SELECT * FROM group_goals WHERE id = ?', [g.id]);
      res.json(goalWithProgress(updated, await goalProgress(db, updated.id)));
    } catch (e) { next(e); }
  });

  r.post('/groups/:id/goals/:goalId/contribute', mw.requireUser, loadGroup, requireMember, requireActive, loadGoal, async (req, res, next) => {
    try {
      const g = req.groupGoal;
      const mt = g.metric_type;
      let amount;
      if (mt === 'checkin_days') {
        amount = 1;
      } else {
        amount = Number((req.body && req.body.amount));
        if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: '贡献量必须是正数' });
      }
      const contribDate = String((req.body && req.body.contrib_date) || todayStr());
      const note = String((req.body && req.body.note) || '').slice(0, MAX_NOTE);
      // checkin_days 用部分唯一索引 + ON CONFLICT 原子去重，杜绝并发重复打卡
      const conflictClause = mt === 'checkin_days'
        ? "ON CONFLICT (group_goal_id, user_id, contrib_date) WHERE metric_type = 'checkin_days' DO NOTHING"
        : '';
      const info = await db.run(
        `INSERT INTO group_contributions (group_goal_id, group_id, user_id, amount, metric_type, contrib_date, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?) ${conflictClause} RETURNING id`,
        [g.id, g.group_id, req.user.id, amount, mt, contribDate, note, nowIso()]
      );
      if (!info.id) return res.status(409).json({ error: '今天已经给这个目标打过卡了' });

      // 组内广播（遍历成员逐个推送）
      const members = await db.all(
        "SELECT user_id FROM group_members WHERE group_id = ? AND status = 'active'",
        [g.group_id]
      );
      for (const m of members) {
        notifyUser(m.user_id, { type: 'group_contribution', goalId: g.id, groupId: g.group_id, userId: req.user.id, amount });
      }

      // 达成检测：进度达标自动置 achieved（并广播），此后 PATCH 会锁 target_value
      const progress = await goalProgress(db, g.id);
      const target = toNum(g.target_value);
      let achieved = false;
      if (g.status === 'active' && target > 0 && progress >= target) {
        await db.run("UPDATE group_goals SET status = 'achieved', updated_at = ? WHERE id = ? AND status = 'active'", [nowIso(), g.id]);
        achieved = true;
        for (const m of members) {
          notifyUser(m.user_id, { type: 'group_goal_achieved', goalId: g.id, groupId: g.group_id, goalTitle: g.title });
        }
      }

      res.json({
        ok: true,
        contributionId: Number(info.id),
        progress,
        ratio: target > 0 ? Number((progress / target).toFixed(4)) : 0,
        achieved,
      });
    } catch (e) { next(e); }
  });

  r.get('/groups/:id/goals/:goalId/leaderboard', mw.requireUser, loadGroup, requireMember, loadGoal, async (req, res, next) => {
    try {
      const rows = await db.all(
        `SELECT u.id AS user_id, u.login_name AS username, u.avatar, COALESCE(SUM(gc.amount), 0) AS total
           FROM group_contributions gc JOIN users u ON u.id = gc.user_id
          WHERE gc.group_goal_id = ?
          GROUP BY u.id, u.login_name, u.avatar
          ORDER BY total DESC`,
        [req.groupGoal.id]
      );
      res.json({
        leaderboard: rows.map((row) => ({
          userId: row.user_id, username: row.username, avatar: row.avatar, total: toNum(row.total),
        })),
      });
    } catch (e) { next(e); }
  });

  r.delete('/groups/:id/goals/:goalId', mw.requireUser, loadGroup, requireOwner, loadGoal, async (req, res, next) => {
    try {
      await db.run("UPDATE group_goals SET status = 'archived', updated_at = ? WHERE id = ?", [nowIso(), req.groupGoal.id]);
      log.log('group_goal_archive', `${req.user.login_name} 归档目标 ${req.groupGoal.id}`);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  // ── 组级总贡献榜（时间映射折算，跨 count/duration/checkin_days 三种计量）────
  r.get('/groups/:id/leaderboard', mw.requireUser, loadGroup, requireMember, async (req, res, next) => {
    try {
      const rows = await db.all(
        `SELECT u.id AS user_id, u.login_name AS username, u.avatar,
                COALESCE(SUM(${metricMinutesExpr('gc')}), 0) AS total
           FROM group_contributions gc JOIN users u ON u.id = gc.user_id
          WHERE gc.group_id = ?
          GROUP BY u.id, u.login_name, u.avatar
          ORDER BY total DESC`,
        [req.group.id]
      );
      res.json({
        unit: 'minutes',
        leaderboard: rows.map((row) => ({
          userId: row.user_id, username: row.username, avatar: row.avatar, total: toNum(row.total),
        })),
      });
    } catch (e) { next(e); }
  });

  // ── 私密组邀请码（24h 有效、可多人使用）─────────────────────
  async function currentInvite(groupId) {
    return db.get(
      'SELECT * FROM group_invites WHERE group_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1',
      [groupId, nowIso()]
    );
  }

  async function ensureInvite(groupId, userId) {
    const cur = await currentInvite(groupId);
    if (cur) return cur;
    const code = newInviteCode();
    const expiresAt = new Date(Date.now() + INVITE_HOURS * 3600 * 1000).toISOString();
    await db.run(
      'INSERT INTO group_invites (code, group_id, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
      [code, groupId, userId, nowIso(), expiresAt]
    );
    return { code, expires_at: expiresAt };
  }

  r.post('/groups/:id/invite', mw.requireUser, loadGroup, requireOwner, requireActive, async (req, res, next) => {
    try {
      const inv = await ensureInvite(req.group.id, req.user.id);
      res.json({ code: inv.code, expiresAt: inv.expires_at });
    } catch (e) { next(e); }
  });

  r.get('/groups/:id/invite', mw.requireUser, loadGroup, requireOwner, async (req, res, next) => {
    try {
      const inv = await currentInvite(req.group.id);
      res.json({ invite: inv ? { code: inv.code, expiresAt: inv.expires_at } : null });
    } catch (e) { next(e); }
  });

  r.post('/groups/:id/invite/revoke', mw.requireUser, loadGroup, requireOwner, async (req, res, next) => {
    try {
      await db.run('UPDATE group_invites SET revoked_at = ? WHERE group_id = ? AND revoked_at IS NULL', [nowIso(), req.group.id]);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  // 用邀请码加入（无需审批，码即通行证）；私密组唯一入口，公开组也可用
  r.post('/groups/join', mw.requireUser, async (req, res, next) => {
    try {
      const code = String((req.body && req.body.code) || '').trim().toUpperCase();
      if (!code) return res.status(400).json({ error: '请填邀请码' });
      const inv = await db.get('SELECT * FROM group_invites WHERE code = ?', [code]);
      if (!inv) return res.status(400).json({ error: '邀请码不对' });
      if (inv.revoked_at) return res.status(400).json({ error: '邀请码已撤销' });
      if (new Date(inv.expires_at).getTime() < Date.now()) return res.status(400).json({ error: '邀请码已过期' });
      const g = await db.get('SELECT * FROM groups WHERE id = ?', [inv.group_id]);
      if (!g || g.status !== 'active') return res.status(400).json({ error: '小组不存在或已解散' });
      if (await memberOf(db, req.user.id, g.id)) return res.status(400).json({ error: '你已经是这个小组的成员了' });
      await db.run(
        `INSERT INTO group_members (group_id, user_id, role, status, joined_at) VALUES (?, ?, 'member', 'active', ?)
         ON CONFLICT (group_id, user_id) DO UPDATE SET status='active', joined_at=EXCLUDED.joined_at
         WHERE group_members.status='left'`,
        [g.id, req.user.id, nowIso()]
      );
      notifyUser(g.owner_id, { type: 'group_member_joined', groupId: g.id, groupName: g.name, userId: req.user.id });
      log.log('group_join', `${req.user.login_name} 用邀请码加入小组 ${g.id}`);
      res.json({ ok: true, groupId: g.id });
    } catch (e) { next(e); }
  });

  // ── 退出 / 解散 ─────────────────────────────────────────────
  r.post('/groups/:id/leave', mw.requireUser, loadGroup, requireMember, async (req, res, next) => {
    try {
      const g = req.group;
      if (await groupOwner(db, g.id, req.user.id)) {
        return res.status(400).json({ error: '组长不能直接退出，请先解散小组' });
      }
      await db.run("UPDATE group_members SET status = 'left' WHERE group_id = ? AND user_id = ?", [g.id, req.user.id]);
      log.log('group_leave', `${req.user.login_name} 退出小组 ${g.id}`);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  r.post('/groups/:id/dissolve', mw.requireUser, loadGroup, requireOwner, requireActive, async (req, res, next) => {
    try {
      await db.run("UPDATE groups SET status = 'dissolved', updated_at = ? WHERE id = ?", [nowIso(), req.group.id]);
      log.log('group_dissolve', `${req.user.login_name} 解散小组 ${req.group.id}`);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  return r;
};
