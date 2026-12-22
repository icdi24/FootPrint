// 日程时间块 CRUD（Tab1 日程表）。按 Asia/Shanghai 日期存 block_date。
// 时间块只是排程落点，本身不计积分；日常目标打卡走 goals 的既有链路（含 point_ledger）。
// 软删除（deleted_at = 移回手牌栏 / 删除）。严格按 user_id 校验归属。
const express = require('express');
const { nowIso, todayStr } = require('../tz');
const { makeMiddleware } = require('../middleware');
const log = require('../log');

const SOURCE_TYPES = ['daily', 'mini', 'todo', 'custom'];

function isValidDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s + 'T00:00:00Z').getTime());
}

// HH:MM -> 当天分钟数（0–1439）
function hhmmToMin(s) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s || ''));
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

// 时间块沿用 todo 的活动来源，不单独保存第二份关联。
const blockSelect = `SELECT b.*, t.activity_id, t.title AS todo_title FROM schedule_blocks b
  LEFT JOIN todos t ON b.source_type = 'todo' AND t.id = b.source_id AND t.user_id = b.user_id`;
function blockRow(r) {
  return {
    id: Number(r.id),
    userId: Number(r.user_id),
    blockDate: r.block_date,
    startMin: Number(r.start_min),
    durationMin: Number(r.duration_min),
    sourceType: r.source_type,
    sourceId: r.source_id != null ? Number(r.source_id) : null,
    activityId: r.activity_id ?? null,
    title: r.activity_id ? r.todo_title : r.title,
    note: r.note || '',
    remind: !!Number(r.remind),
    done: !!Number(r.done),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

module.exports = function scheduleRoutes(db) {
  const r = express.Router();
  const mw = makeMiddleware(db);

  // 通用归属校验：加载并校验 time block 属于当前用户且未软删
  async function loadOwnedBlock(req, res, next) {
    try {
      const id = Number(req.params.id) || 0;
      const block = await db.get(blockSelect + ' WHERE b.id = ? AND b.deleted_at IS NULL', [id]);
      if (!block) return res.status(404).json({ error: '时间块不存在' });
      if (block.user_id !== req.user.id) return res.status(403).json({ error: '只能操作自己的时间块' });
      req.block = block;
      next();
    } catch (e) { next(e); }
  }

  // 查询日期区间内的日程块 + 当前用户未排程手牌池
  r.get('/schedule', mw.requireUser, async (req, res, next) => {
    try {
      const from = isValidDate(req.query.from) ? req.query.from : todayStr();
      const to = isValidDate(req.query.to) ? req.query.to : from;
      if (to < from) return res.status(400).json({ error: 'to 不能早于 from' });
      const blocks = await db.all(
        blockSelect + ` WHERE b.user_id = ? AND b.deleted_at IS NULL AND b.block_date >= ? AND b.block_date <= ?
         ORDER BY b.block_date, b.start_min, b.id`,
        [req.user.id, from, to]
      );
      // 手牌池：当前用户未软删、且未排进任何时间块（todo 源）的待办
      const poolTodos = await db.all(
        `SELECT t.* FROM todos t
         WHERE t.user_id = ? AND t.deleted_at IS NULL AND t.done = 0
           AND NOT EXISTS (SELECT 1 FROM schedule_blocks sb
                           WHERE sb.user_id = t.user_id AND sb.source_type = 'todo'
                             AND sb.source_id = t.id AND sb.deleted_at IS NULL)
         ORDER BY t.id DESC`,
        [req.user.id]
      );
      res.json({
        from, to,
        blocks: blocks.map(blockRow),
        pool: poolTodos.map((t) => ({
          id: Number(t.id),
          activityId: t.activity_id ?? null,
          title: t.title,
          note: t.note || '',
          estimatedMinutes: Number(t.estimated_minutes),
          bigGoalId: t.big_goal_id != null ? Number(t.big_goal_id) : null,
          dateTag: t.date_tag,
          dueDate: t.due_date || null,
        })),
      });
    } catch (e) { next(e); }
  });

  // 独立手牌池接口
  r.get('/schedule/pool', mw.requireUser, async (req, res, next) => {
    try {
      const poolTodos = await db.all(
        `SELECT t.* FROM todos t
         WHERE t.user_id = ? AND t.deleted_at IS NULL AND t.done = 0
           AND NOT EXISTS (SELECT 1 FROM schedule_blocks sb
                           WHERE sb.user_id = t.user_id AND sb.source_type = 'todo'
                             AND sb.source_id = t.id AND sb.deleted_at IS NULL)
         ORDER BY t.id DESC`,
        [req.user.id]
      );
      res.json({
        pool: poolTodos.map((t) => ({
          id: Number(t.id),
          activityId: t.activity_id ?? null,
          title: t.title,
          note: t.note || '',
          estimatedMinutes: Number(t.estimated_minutes),
          bigGoalId: t.big_goal_id != null ? Number(t.big_goal_id) : null,
          dateTag: t.date_tag,
          dueDate: t.due_date || null,
        })),
      });
    } catch (e) { next(e); }
  });

  // 新建时间块
  r.post('/schedule/blocks', mw.requireUser, async (req, res, next) => {
    try {
      const b = req.body || {};
      if (!isValidDate(b.block_date)) return res.status(400).json({ error: 'block_date 需为 YYYY-MM-DD' });
      const startMin = Number(b.start_min);
      if (!Number.isInteger(startMin) || startMin < 0 || startMin > 1439) {
        return res.status(400).json({ error: 'start_min 需为 0–1439 的整数' });
      }
      const durationMin = Number(b.duration_min);
      if (!Number.isInteger(durationMin) || durationMin < 15) {
        return res.status(400).json({ error: 'duration_min 至少 15 分钟' });
      }
      if (startMin + durationMin > 1440) return res.status(400).json({ error: '时间块超出当天 24:00' });
      const sourceType = SOURCE_TYPES.includes(b.source_type) ? b.source_type : 'custom';
      const title = String(b.title || '').trim();
      if (!title || title.length > 60) return res.status(400).json({ error: '名称需为 1–60 字' });
      const note = String(b.note || '').trim().slice(0, 1000);

      let sourceId = null;
      if (sourceType === 'todo') {
        if (!b.source_id) return res.status(400).json({ error: 'todo 源必须提供 source_id' });
        const todo = await db.get('SELECT id, activity_id, title FROM todos WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [Number(b.source_id), req.user.id]);
        if (!todo) return res.status(400).json({ error: '关联的待办不存在或不属于你' });
        if (todo.activity_id && title !== todo.title) return res.status(400).json({ error: '请沿用学院活动标题' });
        sourceId = todo.id;
      } else if (sourceType === 'daily' || sourceType === 'mini') {
        if (b.source_id != null && b.source_id !== '') {
          const goal = await db.get('SELECT id, owner_id FROM goals WHERE id = ? AND owner_id = ?', [Number(b.source_id), req.user.id]);
          if (!goal) return res.status(400).json({ error: '关联的目标不存在或不属于你' });
          sourceId = goal.id;
        }
      } else if (b.source_id != null && b.source_id !== '') {
        sourceId = Number(b.source_id);
      }

      const remind = b.remind ? 1 : 0;
      const info = await db.run(
        `INSERT INTO schedule_blocks (user_id, block_date, start_min, duration_min, source_type, source_id, title, note, remind, done, deleted_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?) RETURNING id`,
        [req.user.id, b.block_date, startMin, durationMin, sourceType, sourceId, title, note, remind, nowIso(), nowIso()]
      );
      const row = await db.get(blockSelect + ' WHERE b.id = ?', [Number(info.id)]);
      res.json({ block: blockRow(row) });
    } catch (e) { next(e); }
  });

  // 更新时间块（拖拽移动日期/时段、拉伸改时长、编辑备注/提醒、切换完成态）
  r.patch('/schedule/blocks/:id', mw.requireUser, loadOwnedBlock, async (req, res, next) => {
    try {
      const b = req.body || {};
      const block = req.block;
      const nextType = b.source_type ?? block.source_type;
      const nextId = b.source_id === undefined ? block.source_id : Number(b.source_id);
      const changesSource = nextType !== block.source_type || Number(nextId) !== Number(block.source_id);
      if (block.activity_id && (changesSource || (b.title !== undefined && String(b.title).trim() !== block.todo_title))) {
        return res.status(400).json({ error: '学院活动标题和来源不可修改，可调整时段' });
      }
      if (changesSource && nextType === 'todo') {
        const todo = await db.get('SELECT activity_id FROM todos WHERE id=? AND user_id=? AND deleted_at IS NULL', [nextId, req.user.id]);
        if (!todo || todo.activity_id) return res.status(400).json({ error: '请从手牌池安排该待办' });
      }
      const sets = [];
      const params = [];

      if (b.block_date !== undefined) {
        if (!isValidDate(b.block_date)) return res.status(400).json({ error: 'block_date 需为 YYYY-MM-DD' });
        sets.push('block_date = ?'); params.push(b.block_date);
      }
      if (b.start_min !== undefined) {
        const startMin = Number(b.start_min);
        if (!Number.isInteger(startMin) || startMin < 0 || startMin > 1439) {
          return res.status(400).json({ error: 'start_min 需为 0–1439 的整数' });
        }
        sets.push('start_min = ?'); params.push(startMin);
      }
      if (b.duration_min !== undefined) {
        const durationMin = Number(b.duration_min);
        if (!Number.isInteger(durationMin) || durationMin < 15) {
          return res.status(400).json({ error: 'duration_min 至少 15 分钟' });
        }
        sets.push('duration_min = ?'); params.push(durationMin);
      }
      // 移动/拉伸后兜底校验不跨天
      const newStart = b.start_min !== undefined ? Number(b.start_min) : req.block.start_min;
      const newDur = b.duration_min !== undefined ? Number(b.duration_min) : req.block.duration_min;
      if (Number(newStart) + Number(newDur) > 1440) {
        return res.status(400).json({ error: '时间块超出当天 24:00' });
      }
      if (b.title !== undefined) {
        const title = String(b.title).trim();
        if (!title || title.length > 60) return res.status(400).json({ error: '名称需为 1–60 字' });
        sets.push('title = ?'); params.push(title);
      }
      if (b.note !== undefined) {
        sets.push('note = ?'); params.push(String(b.note).trim().slice(0, 1000));
      }
      if (b.remind !== undefined) {
        sets.push('remind = ?'); params.push(b.remind ? 1 : 0);
      }
      if (b.done !== undefined) {
        sets.push('done = ?'); params.push(b.done ? 1 : 0);
      }
      if (b.source_type !== undefined) {
        if (!SOURCE_TYPES.includes(b.source_type)) return res.status(400).json({ error: 'source_type 非法' });
        sets.push('source_type = ?'); params.push(b.source_type);
      }
      if (b.source_id !== undefined) {
        sets.push('source_id = ?'); params.push(b.source_id === null || b.source_id === '' ? null : Number(b.source_id));
      }

      if (!sets.length) return res.status(400).json({ error: '没有可更新的字段' });
      sets.push('updated_at = ?'); params.push(nowIso());
      params.push(req.block.id);
      await db.run(`UPDATE schedule_blocks SET ${sets.join(', ')} WHERE id = ?`, params);
      const row = await db.get(blockSelect + ' WHERE b.id = ?', [req.block.id]);
      res.json({ block: blockRow(row) });
    } catch (e) { next(e); }
  });

  // 软删除 / 移回手牌栏
  r.delete('/schedule/blocks/:id', mw.requireUser, loadOwnedBlock, async (req, res, next) => {
    try {
      await db.run('UPDATE schedule_blocks SET deleted_at = ?, updated_at = ? WHERE id = ?', [nowIso(), nowIso(), req.block.id]);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  // 一键精准导入指定日期的日常目标：
  // 仅导入设置了打卡时间窗口（window_start/window_end）的活跃日常目标；
  // 同一天同 source_id 自动防重；返回本次导入数量与块列表
  r.post('/schedule/import-daily', mw.requireUser, async (req, res, next) => {
    try {
      const b = req.body || {};
      const blockDate = isValidDate(b.date) ? b.date : todayStr();
      // 活跃日常目标 + 设置了打卡时间窗口
      const goals = await db.all(
        `SELECT id, title, emoji, window_start, window_end, duration_min
         FROM goals
         WHERE owner_id = ? AND type = 'daily' AND status = 'active'
           AND window_start IS NOT NULL AND window_end IS NOT NULL
         ORDER BY id`,
        [req.user.id]
      );
      const created = [];
      for (const g of goals) {
        const startMin = hhmmToMin(g.window_start);
        if (startMin == null) continue; // 窗口格式不对就跳过，不影响其它目标
        // 同一天同 source_id 防重
        const dup = await db.get(
          `SELECT id FROM schedule_blocks
           WHERE user_id = ? AND block_date = ? AND source_type = 'daily' AND source_id = ? AND deleted_at IS NULL`,
          [req.user.id, blockDate, g.id]
        );
        if (dup) continue;
        const durationMin = Math.max(15, Number(g.duration_min) || 30);
        const info = await db.run(
          `INSERT INTO schedule_blocks (user_id, block_date, start_min, duration_min, source_type, source_id, title, note, remind, done, deleted_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'daily', ?, ?, '', 0, 0, NULL, ?, ?) RETURNING id`,
          [req.user.id, blockDate, startMin, durationMin, g.id, (g.emoji ? g.emoji + ' ' : '') + g.title, nowIso(), nowIso()]
        );
        const row = await db.get(blockSelect + ' WHERE b.id = ?', [Number(info.id)]);
        created.push(blockRow(row));
      }
      log.log('schedule_import_daily', `${req.user.nickname} 导入 ${blockDate} 日常目标 ${created.length} 块`);
      res.json({ imported: created.length, blocks: created });
    } catch (e) { next(e); }
  });

  return r;
};
