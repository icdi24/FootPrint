// 大目标与计划链（P1-#6）：CRUD、小目标绑定、手改、整体顺延/提前、调序、解绑。
// 规则（待办计划 1.2）：
//  - 未启动（plan_status='planned'）不进统计、不进「我们」页、不在首页
//  - 手改与 AI 重排走同一套链路：写库 → plan_versions 快照（source 标 user/ai）
//  - 重排/调序只碰 planned 的；released/achieved 锁死
//  - 首页只露当前该做的 1–2 个：惰性释放保持至多 2 个 released 未完成
const express = require('express');
const { nowIso, todayStr } = require('../tz');
const { makeMiddleware } = require('../middleware');
const { IMPLEMENTATIONS, snapshotPlan } = require('../agent/tools');
const ai = require('../ai');
const log = require('../log');
const { getPoints } = require('../points');
const { tx } = require('../db');

function isValidDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s + 'T00:00:00Z').getTime());
}

// 惰性释放：planned 且到日期的 → released，保持「released 且未完成」至多 2 个（首页露 1–2 个）
async function releaseChain(db, bigGoalId, ownerId) {
  const cur = await db.get(
    "SELECT COUNT(*) AS c FROM goals WHERE big_goal_id = ? AND owner_id = ? AND plan_status = 'released' AND status NOT IN ('achieved','abandoned')",
    [bigGoalId, ownerId]
  );
  let slots = Math.max(0, 2 - Number(cur.c));
  if (!slots) return;
  const due = await db.all(
    `SELECT id FROM goals WHERE big_goal_id = ? AND owner_id = ? AND plan_status = 'planned'
       AND planned_date IS NOT NULL AND planned_date <= ?
     ORDER BY COALESCE(plan_order, 999999), planned_date, id`,
    [bigGoalId, ownerId, todayStr()]
  );
  for (const g of due) {
    if (slots <= 0) break;
    await db.run("UPDATE goals SET plan_status = 'released', updated_at = ? WHERE id = ?", [nowIso(), g.id]);
    slots -= 1;
  }
}

// 链的展示形态（含未启动的全部）
async function chainOf(db, bigGoalId, ownerId) {
  return db.all(
    `SELECT id, title, emoji, description, status, accept_criteria, est_total_min, difficulty,
            planned_date, plan_order, plan_status, start_date, end_date, streak_count,
            duration_min, total_points, created_at, updated_at
     FROM goals WHERE big_goal_id = ? AND owner_id = ? AND status != 'archived'
     ORDER BY COALESCE(plan_order, 999999), COALESCE(planned_date, '9999-12-31'), id`,
    [bigGoalId, ownerId]
  );
}

function bigGoalsRoutes(db) {
  const r = express.Router();
  const mw = makeMiddleware(db);

  const OWN = async (req, res, next) => {
    try {
      const bg = await db.get('SELECT * FROM big_goals WHERE id = ?', [Number(req.params.id) || 0]);
      if (!bg || bg.owner_id !== req.user.id) return res.status(404).json({ error: '大目标不存在' });
      req.bigGoal = bg;
      next();
    } catch (e) { next(e); }
  };

  // 创建大目标
  r.post('/biggoals', mw.requireUser, async (req, res, next) => {
    try {
      const b = req.body || {};
      const title = String(b.title || '').trim();
      if (!title || title.length > 40) return res.status(400).json({ error: '名称需为 1–40 字' });
      const info = await db.run(
        "INSERT INTO big_goals (owner_id, title, emoji, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
        [req.user.id, title, String(b.emoji || '🏔️').slice(0, 8), String(b.description || '').trim().slice(0, 500), nowIso(), nowIso()]
      );
      const bg = await db.get('SELECT * FROM big_goals WHERE id = ?', [Number(info.id)]);
      log.log('biggoal_create', `${req.user.nickname} 建大目标「${title}」`);
      res.json({ bigGoal: bg });
    } catch (e) { next(e); }
  });

  // 大目标列表（自己的）
  r.get('/biggoals', mw.requireUser, async (req, res, next) => {
    try {
      const rows = await db.all(
        "SELECT * FROM big_goals WHERE owner_id = ? AND status != 'archived' ORDER BY id DESC",
        [req.user.id]
      );
      const out = [];
      for (const bg of rows) {
        const cnt = await db.get(
          "SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status = 'achieved') AS done FROM goals WHERE big_goal_id = ? AND owner_id = ? AND status != 'archived'",
          [bg.id, req.user.id]
        );
        out.push({ ...bg, done: Number(cnt.done), total: Number(cnt.total) });
      }
      res.json({ bigGoals: out });
    } catch (e) { next(e); }
  });

  // 大目标详情：整条路线（含未启动）+ 客观计数；顺带惰性释放
  r.get('/biggoals/:id', mw.requireUser, OWN, async (req, res, next) => {
    try {
      await releaseChain(db, req.bigGoal.id, req.user.id);
      const bg = await db.get('SELECT * FROM big_goals WHERE id = ?', [req.bigGoal.id]);
      const chain = await chainOf(db, req.bigGoal.id, req.user.id);
      const done = chain.filter((g) => g.status === 'achieved').length;
      res.json({ bigGoal: bg, chain, done, total: chain.length });
    } catch (e) { next(e); }
  });

  // 改大目标（标题/图标/描述/状态）
  r.patch('/biggoals/:id', mw.requireUser, OWN, async (req, res, next) => {
    try {
      const b = req.body || {};
      if (b.title !== undefined) {
        const title = String(b.title).trim();
        if (!title || title.length > 40) return res.status(400).json({ error: '名称需为 1–40 字' });
        await db.run('UPDATE big_goals SET title = ?, updated_at = ? WHERE id = ?', [title, nowIso(), req.bigGoal.id]);
      }
      if (b.emoji !== undefined) {
        await db.run('UPDATE big_goals SET emoji = ?, updated_at = ? WHERE id = ?', [String(b.emoji).slice(0, 8), nowIso(), req.bigGoal.id]);
      }
      if (b.description !== undefined) {
        if (String(b.description).length > 500) return res.status(400).json({ error: '描述不能超过 500 字' });
        await db.run('UPDATE big_goals SET description = ?, updated_at = ? WHERE id = ?', [String(b.description).trim(), nowIso(), req.bigGoal.id]);
      }
      if (b.status !== undefined) {
        if (!['active', 'done', 'archived'].includes(b.status)) return res.status(400).json({ error: 'status 不对' });
        await db.run('UPDATE big_goals SET status = ?, updated_at = ? WHERE id = ?', [b.status, nowIso(), req.bigGoal.id]);
      }
      const bg = await db.get('SELECT * FROM big_goals WHERE id = ?', [req.bigGoal.id]);
      res.json({ bigGoal: bg });
    } catch (e) { next(e); }
  });

  // 删除大目标（软删除：状态置 archived，保留记录；链上小目标一并归档）
  r.delete('/biggoals/:id', mw.requireUser, OWN, async (req, res, next) => {
    try {
      const now = nowIso();
      await db.run('UPDATE big_goals SET status = ?, updated_at = ? WHERE id = ?', ['archived', now, req.bigGoal.id]);
      // 链上还没达成的小目标一起归档，避免它们留在列表里没有归属
      await db.run(
        `UPDATE goals SET status = 'archived', updated_at = ?
         WHERE big_goal_id = ? AND owner_id = ? AND status != 'achieved'`,
        [now, req.bigGoal.id, req.user.id]
      );
      log.log('biggoal_delete', `${req.user.nickname} 删除大目标「${req.bigGoal.title}」`);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  // 绑已有小目标到链上（goal 必须是自己的 stage 目标）
  r.post('/biggoals/:id/goals', mw.requireUser, OWN, async (req, res, next) => {
    try {
      const b = req.body || {};
      const goal = await db.get("SELECT * FROM goals WHERE id = ? AND owner_id = ?", [Number(b.goal_id) || 0, req.user.id]);
      if (!goal) return res.status(404).json({ error: '目标不存在' });
      if (goal.type !== 'stage') return res.status(400).json({ error: '只能把小目标挂到大目标上' });
      if (goal.big_goal_id && goal.big_goal_id !== req.bigGoal.id) {
        return res.status(400).json({ error: '这个小目标已挂在别的大目标上，先解绑' });
      }
      const planned = b.planned_date || goal.planned_date || todayStr();
      if (!isValidDate(planned)) return res.status(400).json({ error: '日期格式不对' });
      let order = Number(b.plan_order);
      if (!Number.isInteger(order)) {
        const m = await db.get('SELECT COALESCE(MAX(plan_order), 0) AS m FROM goals WHERE big_goal_id = ?', [req.bigGoal.id]);
        order = Number(m.m) + 1;
      }
      await db.run(
        "UPDATE goals SET big_goal_id = ?, planned_date = ?, plan_order = ?, plan_status = 'planned', updated_at = ? WHERE id = ?",
        [req.bigGoal.id, planned, order, nowIso(), goal.id]
      );
      await snapshotPlan(db, req.bigGoal.id, 'user', `bind:${goal.title}`);
      const updated = await db.get('SELECT * FROM goals WHERE id = ?', [goal.id]);
      res.json({ goal: updated });
    } catch (e) { next(e); }
  });

  // 手改链上小目标（日期/内容/顺序）。手改优先：AI 重排默认不动手改过的（重排只处理 planned）
  r.patch('/biggoals/:id/goals/:goalId', mw.requireUser, OWN, async (req, res, next) => {
    try {
      const goal = await db.get(
        'SELECT * FROM goals WHERE id = ? AND owner_id = ? AND big_goal_id = ?',
        [Number(req.params.goalId) || 0, req.user.id, req.bigGoal.id]
      );
      if (!goal) return res.status(404).json({ error: '链上没有这个目标' });
      // 严控已送审/已验收/已结束状态的编辑权限
      if (goal.status === 'reviewing') {
        return res.status(400).json({ error: '该小目标已送审等待验收，暂不可编辑' });
      }
      if (goal.status === 'achieved') {
        return res.status(400).json({ error: '该小目标已验收通过，不可编辑' });
      }
      if (goal.status === 'abandoned' || goal.status === 'archived') {
        return res.status(400).json({ error: '该小目标已结束，不可编辑' });
      }
      const b = req.body || {};
      // 严禁通过此接口修改 status、total_points 或绕过验收流程
      if (b.status !== undefined || b.total_points !== undefined) {
        return res.status(400).json({ error: '不允许通过此接口修改状态或积分' });
      }
      if (b.planned_date !== undefined) {
        if (!isValidDate(b.planned_date)) return res.status(400).json({ error: '日期格式不对' });
        await db.run('UPDATE goals SET planned_date = ?, updated_at = ? WHERE id = ?', [b.planned_date, nowIso(), goal.id]);
      }
      if (b.title !== undefined) {
        const title = String(b.title).trim();
        if (!title || title.length > 30) return res.status(400).json({ error: '名称需为 1–30 字' });
        await db.run('UPDATE goals SET title = ?, updated_at = ? WHERE id = ?', [title, nowIso(), goal.id]);
      }
      if (b.description !== undefined) {
        if (String(b.description).length > 200) return res.status(400).json({ error: '描述不能超过 200 字' });
        await db.run('UPDATE goals SET description = ?, updated_at = ? WHERE id = ?', [String(b.description).trim(), nowIso(), goal.id]);
      }
      if (b.accept_criteria !== undefined) {
        if (String(b.accept_criteria).length > 500) return res.status(400).json({ error: '验收标准不能超过 500 字' });
        await db.run('UPDATE goals SET accept_criteria = ?, updated_at = ? WHERE id = ?', [String(b.accept_criteria).trim(), nowIso(), goal.id]);
      }
      if (b.plan_order !== undefined) {
        const o = Number(b.plan_order);
        if (!Number.isInteger(o) || o < 1) return res.status(400).json({ error: '顺序需为正整数' });
        await db.run('UPDATE goals SET plan_order = ?, updated_at = ? WHERE id = ?', [o, nowIso(), goal.id]);
      }
      await snapshotPlan(db, req.bigGoal.id, 'user', `edit_goal:${goal.id}`);
      const updated = await db.get('SELECT * FROM goals WHERE id = ?', [goal.id]);
      const chain = await chainOf(db, req.bigGoal.id, req.user.id);
      res.json({ goal: updated, chain });
    } catch (e) { next(e); }
  });

  // 整体顺延/提前：复用 agent 工具里的同一实现（手改与 AI 重排同一套链路）
  r.post('/biggoals/:id/shift', mw.requireUser, OWN, async (req, res, next) => {
    try {
      const b = req.body || {};
      const impl = IMPLEMENTATIONS.shift_plan_dates;
      const result = await impl.run({ db, userId: req.user.id }, {
        big_goal_id: req.bigGoal.id, from_date: b.from_date, days: b.days,
      });
      if (!result.ok) return res.status(400).json({ error: result.error });
      log.log('plan_shift', `${req.user.nickname} 挪动大目标 ${req.bigGoal.id} 的计划：${result.moved} 项 ${result.days} 天`);
      res.json(result);
    } catch (e) { next(e); }
  });

  // 调序：只动 planned 的
  r.post('/biggoals/:id/reorder', mw.requireUser, OWN, async (req, res, next) => {
    try {
      const orders = Array.isArray(req.body && req.body.orders) ? req.body.orders : [];
      if (!orders.length || orders.length > 50) return res.status(400).json({ error: 'orders 需为 1–50 项' });
      let moved = 0;
      for (const o of orders) {
        const goal = await db.get(
          "SELECT id, plan_status, status FROM goals WHERE id = ? AND owner_id = ? AND big_goal_id = ?",
          [Number(o.goal_id) || 0, req.user.id, req.bigGoal.id]
        );
        if (!goal) continue;
        if (goal.plan_status !== 'planned' || goal.status === 'achieved' || goal.status === 'abandoned') continue; // 锁死
        const ord = Number(o.plan_order);
        if (!Number.isInteger(ord) || ord < 1) continue;
        await db.run('UPDATE goals SET plan_order = ?, updated_at = ? WHERE id = ?', [ord, nowIso(), goal.id]);
        moved += 1;
      }
      if (moved) await snapshotPlan(db, req.bigGoal.id, 'user', `reorder:${moved}`);
      res.json({ ok: true, moved });
    } catch (e) { next(e); }
  });

  // 解绑（只允许未启动的；目标本身不删）
  r.delete('/biggoals/:id/goals/:goalId', mw.requireUser, OWN, async (req, res, next) => {
    try {
      const goal = await db.get(
        'SELECT * FROM goals WHERE id = ? AND owner_id = ? AND big_goal_id = ?',
        [Number(req.params.goalId) || 0, req.user.id, req.bigGoal.id]
      );
      if (!goal) return res.status(404).json({ error: '链上没有这个目标' });
      if (goal.plan_status !== 'planned') return res.status(400).json({ error: '已释放/已达成的小目标不能解绑' });
      await db.run(
        'UPDATE goals SET big_goal_id = NULL, planned_date = NULL, plan_order = NULL, plan_status = NULL, updated_at = ? WHERE id = ?',
        [nowIso(), goal.id]
      );
      await snapshotPlan(db, req.bigGoal.id, 'user', `unbind:${goal.title}`);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  // ===== 让荔子拆解：预览（复用真实规划链路，零表变更，预览阶段绝不写 goals）=====
  r.post('/biggoals/:id/decompose-preview', mw.requireUser, OWN, async (req, res, next) => {
    try {
      // 已归档/已删除的大目标不允许拆解
      if (req.bigGoal.status === 'archived') {
        return res.status(400).json({ error: '已归档的大目标不能拆解' });
      }
      // AI 服务必须可用
      if (!aiAvailable()) {
        return res.status(503).json({ error: '荔子暂时走神了（AI 服务未配置），请稍后重试，不会影响已有路线' });
      }

      const bg = req.bigGoal;
      const ownerId = req.user.id;

      // 读取已有路线作为上下文（绝不读对方数据）
      const existingChain = await chainOf(db, bg.id, ownerId);

      // 构造给 AI 的拆解上下文
      const existingSummary = existingChain.map((g, i) => {
        return `${i + 1}. 「${g.title}」${g.planned_date ? `（计划 ${g.planned_date}）` : '（未排期）'} 状态:${g.status}/${g.plan_status || '无'}${g.accept_criteria ? ` 验收:${g.accept_criteria}` : ''}`;
      }).join('\n');

      const userPrompt = JSON.stringify({
        bigGoal: { id: bg.id, title: bg.title, description: bg.description || '', status: bg.status },
        existingCount: existingChain.length,
        existingChain: existingSummary,
        today: todayStr(),
      });

      let parsed;
      try {
        const result = await ai.chat(db, {
          userId: ownerId,
          workflow: 'plan',
          action: 'decompose_preview',
          json: true,
          maxTokens: 3000,
          timeoutMs: 45000,
          messages: [
            { role: 'system', content: [
              '你是「荔子」，一个规划助手。用户有一个长期大目标，希望你再帮忙拆解出几个可执行的小目标步骤。',
              '只返回 JSON 对象，格式为 {"summary":"一句话拆解说明","steps":[{"title":"步骤标题","description":"步骤说明","accept_criteria":"验收标准","planned_date":"2026-12-20","duration_min":60}]}。',
              '规则：1) steps 为 1–6 个，按执行先后排序。2) title 不超过 30 字。3) description 不超过 200 字。4) accept_criteria 写成能被「是/否」回答的标准，不超过 500 字。5) planned_date 为 YYYY-MM-DD 格式，不早于今天。6) duration_min 为 5–100000 的整数，代表预估总时长（分钟）。7) 新步骤应补充而非重复已有路线，参考 existingChain 避免重复。8) 不要编造已完成的事实。',
            ].join('\n') },
            { role: 'user', content: userPrompt },
          ],
        });
        parsed = result.parsed;
      } catch (e) {
        // AI 服务临时不可用或超时，返回清晰的 503/500
        const status = e.kind === 'timeout' || e.kind === 'network' || e.kind === 'http' ? 503 : 500;
        return res.status(status).json({ error: '荔子暂时走神了，请稍后重试，不会影响已有路线' });
      }

      // 校验 AI 返回结构
      if (!parsed || !Array.isArray(parsed.steps) || !parsed.steps.length || parsed.steps.length > 6) {
        return res.status(500).json({ error: '荔子这次没拆好，请稍后重试' });
      }
      const validSteps = [];
      for (let i = 0; i < parsed.steps.length; i++) {
        const s = parsed.steps[i];
        if (!s || typeof s.title !== 'string' || !s.title.trim() || s.title.trim().length > 30) {
          return res.status(500).json({ error: '荔子拆解的步骤标题有问题，请重试' });
        }
        const desc = typeof s.description === 'string' ? s.description.trim().slice(0, 200) : '';
        const crit = typeof s.accept_criteria === 'string' ? s.accept_criteria.trim().slice(0, 500) : '';
        if (!crit) {
          return res.status(500).json({ error: '荔子漏写了验收标准，请重试' });
        }
        let plannedDate = null;
        if (typeof s.planned_date === 'string' && isValidDate(s.planned_date) && s.planned_date >= todayStr()) {
          plannedDate = s.planned_date;
        }
        let durationMin = 600;
        if (Number.isInteger(Number(s.duration_min)) && Number(s.duration_min) >= 5 && Number(s.duration_min) <= 100000) {
          durationMin = Number(s.duration_min);
        }
        validSteps.push({
          index: i,
          title: s.title.trim(),
          description: desc,
          accept_criteria: crit,
          planned_date: plannedDate,
          duration_min: durationMin,
        });
      }

      const summary = typeof parsed.summary === 'string' ? parsed.summary.trim().slice(0, 200) : `荔子建议拆解出 ${validSteps.length} 个新步骤`;

      // 计算已有路线指纹（用于确认时比对，防止期间手改）
      const { createHash } = require('node:crypto');
      const chainSig = createHash('sha256').update(JSON.stringify({
        bigGoal: { id: bg.id, title: bg.title, status: bg.status, updated_at: bg.updated_at },
        chain: existingChain.map((g) => ({ id: g.id, title: g.title, plan_order: g.plan_order, plan_status: g.plan_status, status: g.status })),
      })).digest('hex');

      const proposal = {
        summary,
        steps: validSteps,
        existing_chain_signature: chainSig,
        existing_count: existingChain.length,
        source: 'decompose_preview',
      };

      // 写入 planning_drafts，status='ready'，预览阶段绝不写 goals；RETURNING 直接拿到草案 id
      const draftInfo = await db.run(
        `INSERT INTO planning_drafts (owner_id, big_goal_id, goal, kind, weekly_minutes, status, proposal, revision)
         VALUES (?, ?, ?, 'stage', NULL, 'ready', ?, 1) RETURNING id`,
        [ownerId, bg.id, bg.title, JSON.stringify(proposal)]
      );

      log.log('decompose_preview', `${req.user.nickname} 预览大目标「${bg.title}」拆解：${validSteps.length} 步`);

      res.json({
        draft_id: Number(draftInfo.id),
        big_goal_id: bg.id,
        summary,
        existing_count: existingChain.length,
        steps: validSteps,
      });
    } catch (e) { next(e); }
  });

  // ===== 让荔子拆解：确认（事务 + 并发锁，追加新步骤，绝不删改已有小目标）=====
  r.post('/biggoals/:id/decompose-confirm', mw.requireUser, OWN, async (req, res, next) => {
    try {
      if (req.bigGoal.status === 'archived') {
        return res.status(400).json({ error: '已归档的大目标不能拆解' });
      }
      const b = req.body || {};
      const draftId = Number(b.draft_id);
      if (!Number.isInteger(draftId) || draftId < 1) {
        return res.status(400).json({ error: '缺少有效的草案 ID' });
      }
      const ownerId = req.user.id;
      const bgId = req.bigGoal.id;

      const result = await tx(db, async (c) => {
        // 并发锁：锁定 planning_drafts 与大目标记录
        await c.get('SELECT pg_advisory_xact_lock(7394, ?)', [ownerId]);

        // 事务内锁定大目标行
        const bg = await c.get(
          "SELECT * FROM big_goals WHERE id = ? AND owner_id = ? AND status != 'archived' FOR UPDATE",
          [bgId, ownerId]
        );
        if (!bg) throw Object.assign(new Error('大目标已变更或已归档'), { status: 409, expose: true });

        // 校验 draft_id 存在、归属本人、属于该 big_goal_id、状态为 ready
        const draft = await c.get(
          'SELECT * FROM planning_drafts WHERE id = ? AND owner_id = ? AND big_goal_id = ? FOR UPDATE',
          [draftId, ownerId, bgId]
        );
        if (!draft) throw Object.assign(new Error('找不到这个拆解草案'), { status: 404, expose: true });
        if (draft.status === 'applied') throw Object.assign(new Error('该拆解已确认，请勿重复提交'), { status: 409, expose: true });
        if (draft.status !== 'ready') throw Object.assign(new Error('草案状态异常，请重新预览'), { status: 409, expose: true });

        const proposal = typeof draft.proposal === 'string' ? JSON.parse(draft.proposal) : draft.proposal;
        if (!proposal || !Array.isArray(proposal.steps) || !proposal.steps.length) {
          throw Object.assign(new Error('草案内容损坏，请重新预览'), { status: 500, expose: true });
        }

        // 比对已有路线指纹（防止预览后手改了路线）
        if (proposal.existing_chain_signature) {
          const { createHash } = require('node:crypto');
          const currentChain = await c.all(
            `SELECT id, title, plan_order, plan_status, status, updated_at FROM goals
             WHERE big_goal_id = ? AND owner_id = ? AND status != 'archived'
             ORDER BY COALESCE(plan_order, 999999), id`,
            [bgId, ownerId]
          );
          const currentSig = createHash('sha256').update(JSON.stringify({
            bigGoal: { id: bg.id, title: bg.title, status: bg.status, updated_at: bg.updated_at },
            chain: currentChain.map((g) => ({ id: g.id, title: g.title, plan_order: g.plan_order, plan_status: g.plan_status, status: g.status })),
          })).digest('hex');
          if (currentSig !== proposal.existing_chain_signature) {
            throw Object.assign(new Error('预览后路线已变化，请重新预览'), { status: 409, expose: true });
          }
        }

        // 允许前端传入 steps 子集；未传则使用 draft 内全部步骤
        let stepsToCreate = proposal.steps;
        if (Array.isArray(b.steps) && b.steps.length) {
          // 严格校验前端传入的步骤
          const validated = [];
          for (const s of b.steps) {
            if (!s || typeof s.title !== 'string' || !s.title.trim() || s.title.trim().length > 30) {
              throw Object.assign(new Error('步骤标题需为 1–30 字'), { status: 400, expose: true });
            }
            const desc = typeof s.description === 'string' ? s.description.trim().slice(0, 200) : '';
            const crit = typeof s.accept_criteria === 'string' ? s.accept_criteria.trim().slice(0, 500) : '';
            if (!crit) throw Object.assign(new Error('每个步骤必须写验收标准'), { status: 400, expose: true });
            let plannedDate = null;
            if (typeof s.planned_date === 'string' && isValidDate(s.planned_date) && s.planned_date >= todayStr()) {
              plannedDate = s.planned_date;
            }
            let durationMin = 600;
            if (Number.isInteger(Number(s.duration_min)) && Number(s.duration_min) >= 5 && Number(s.duration_min) <= 100000) {
              durationMin = Number(s.duration_min);
            }
            validated.push({
              title: s.title.trim(), description: desc, accept_criteria: crit,
              planned_date: plannedDate, duration_min: durationMin,
            });
          }
          if (!validated.length) throw Object.assign(new Error('请至少保留一个步骤'), { status: 400, expose: true });
          stepsToCreate = validated;
        } else {
          // 使用 draft 内步骤，做一次字段规整
          stepsToCreate = proposal.steps.map((s) => ({
            title: String(s.title).trim().slice(0, 30),
            description: typeof s.description === 'string' ? s.description.trim().slice(0, 200) : '',
            accept_criteria: typeof s.accept_criteria === 'string' ? s.accept_criteria.trim().slice(0, 500) : '',
            planned_date: (typeof s.planned_date === 'string' && isValidDate(s.planned_date)) ? s.planned_date : null,
            duration_min: (Number.isInteger(Number(s.duration_min)) && Number(s.duration_min) >= 5) ? Number(s.duration_min) : 600,
          }));
        }

        if (stepsToCreate.length > 6) {
          throw Object.assign(new Error('一次最多确认 6 个步骤'), { status: 400, expose: true });
        }

        // 计算现有路线最大 plan_order（空链从 0 起）
        const orderRow = await c.get(
          'SELECT COALESCE(MAX(plan_order), 0) AS m FROM goals WHERE big_goal_id = ? AND owner_id = ?',
          [bgId, ownerId]
        );
        let order = Number(orderRow.m);

        // 判断链首/已有进行中节点，决定后续状态
        // 既有进行中或已释放节点 → 后续新步骤为 planned；否则首个为 released
        const hasActive = await c.get(
          `SELECT 1 AS c FROM goals WHERE big_goal_id = ? AND owner_id = ?
           AND (plan_status = 'released' OR status = 'active') LIMIT 1`,
          [bgId, ownerId]
        );
        const cfg = await getPoints(db);

        const { createGoal } = require('./goals');
        const createdGoals = [];
        let prevId = null;
        const today = todayStr();
        const now = nowIso();

        for (let i = 0; i < stepsToCreate.length; i++) {
          const step = stepsToCreate[i];
          order += 1;
          // 复用 goals 创建规则（积分计算在 createGoal 内完成，严禁接受前端手工积分）
          const goalId = await createGoal(c, ownerId, {
            type: 'stage',
            title: step.title,
            description: step.description,
            accept_criteria: step.accept_criteria,
            est_total_min: step.duration_min,
            start_date: today,
            active: false, // 默认草稿
          }, cfg);

          // 决定 plan_status：首个步骤且链上无进行中节点 → released；否则 planned
          const isFirst = i === 0;
          const planStatus = (isFirst && !hasActive) ? 'released' : 'planned';

          await c.run(
            `UPDATE goals SET big_goal_id = ?, plan_order = ?, planned_date = ?, plan_status = ?, prerequisite_goal_id = ?, updated_at = ?
             WHERE id = ?`,
            [bgId, order, step.planned_date, planStatus, prevId, now, goalId]
          );
          prevId = goalId;
          createdGoals.push({
            id: goalId, title: step.title, plan_order: order,
            plan_status: planStatus, planned_date: step.planned_date,
          });
        }

        // 记录计划快照
        await snapshotPlan(c, bgId, 'user', `decompose_confirm:${draftId}`);

        // 标记 planning_drafts.status = 'applied'（复用现有状态枚举）
        await c.run(
          "UPDATE planning_drafts SET status = 'applied', result = ? WHERE id = ?",
          [JSON.stringify({ bigGoalId: bgId, goalIds: createdGoals.map((g) => g.id) }), draftId]
        );

        return { createdGoals };
      });

      // 返回最新完整路线列表
      const chain = await chainOf(db, bgId, ownerId);
      log.log('decompose_confirm', `${req.user.nickname} 确认大目标 ${bgId} 拆解：新增 ${result.createdGoals.length} 个小目标`);

      res.json({ ok: true, created_goals: result.createdGoals, chain });
    } catch (e) {
      // 暴露带 expose 标记的业务错误（携带 status）
      if (e.expose && e.status) {
        return res.status(e.status).json({ error: e.message });
      }
      next(e);
    }
  });

  return r;
}

module.exports = bigGoalsRoutes;
// 供验收通过路由联动释放下一个（goals.js approve）
bigGoalsRoutes.releaseChain = releaseChain;

function aiAvailable() {
  return ai.aiAvailable();
}
