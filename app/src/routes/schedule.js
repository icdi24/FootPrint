// 日程时间块 CRUD（Tab1 日程表）。按 Asia/Shanghai 日期存 block_date。
// 时间块只是排程落点，本身不计积分；日常目标打卡走 goals 的既有链路（含 point_ledger）。
// 软删除（deleted_at = 移回手牌栏 / 删除）。严格按 user_id 校验归属。
const express = require('express');
const { nowIso, todayStr, addDaysStr } = require('../tz');
const { makeMiddleware } = require('../middleware');
const { tx } = require('../db');
const log = require('../log');
const { scheduleError, scheduleMutation } = require('../schedule-lock');
const { localMinute } = require('../schedule-planner');

const SOURCE_TYPES = ['daily', 'mini', 'todo', 'custom'];

function isValidDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(s + 'T00:00:00Z').toJSON()?.slice(0, 10) === s;
}

// HH:MM -> 当天分钟数（0–1439）
function hhmmToMin(s) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s || ''));
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function blockRow(r) {
  return {
    id: Number(r.id),
    userId: Number(r.user_id),
    blockDate: r.block_date,
    startMin: Number(r.start_min),
    durationMin: Number(r.duration_min),
    sourceType: r.source_type,
    sourceId: r.source_id != null ? Number(r.source_id) : null,
    title: r.title,
    note: r.note || '',
    remind: !!Number(r.remind),
    fixed: r.fixed,
    revision: r.revision,
    done: !!Number(r.done),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

async function ownedBlock(c, req) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw scheduleError(404, '时间块不存在');
  const block = await c.get(
    'SELECT * FROM schedule_blocks WHERE user_id = ? AND id = ? AND deleted_at IS NULL', [req.user.id, id]
  );
  if (!block) throw scheduleError(404, '时间块不存在');
  const revision = req.method === 'DELETE' && req.query.revision !== undefined
    ? Number(req.query.revision) : req.body?.revision;
  if (revision !== undefined && revision !== block.revision) {
    throw scheduleError(409, '时间块已修改，请刷新后重试');
  }
  return block;
}

async function ownedSource(c, userId, type, value, ignoreId = 0) {
  const id = value === null || value === undefined || value === '' ? null : Number(value);
  if (id !== null && (!Number.isInteger(id) || id < 1 || id > 2147483647)) throw scheduleError(400, '关联编号无效');
  if (type === 'todo') {
    const todo = await c.get(
      'SELECT id FROM todos WHERE id = ? AND user_id = ? AND deleted_at IS NULL AND done = 0', [id, userId]
    );
    if (!todo) throw scheduleError(400, '关联的待办不存在、已完成或不属于你');
    const duplicate = await c.get(
      `SELECT id FROM schedule_blocks WHERE user_id = ? AND source_type = 'todo' AND source_id = ?
         AND deleted_at IS NULL AND id <> ? LIMIT 1`, [userId, id, ignoreId]
    );
    if (duplicate) throw scheduleError(409, '这条待办已有时间块');
  } else if (id !== null && (type === 'daily' || type === 'mini')) {
    const goal = await c.get('SELECT id FROM goals WHERE id = ? AND owner_id = ?', [id, userId]);
    if (!goal) throw scheduleError(400, '关联的目标不存在或不属于你');
  }
  return id;
}

async function conflictsWithSchedule(c, userId, date, start, duration, ignoreId = 0) {
  const rows = await c.all(
    `SELECT block_date, start_min, duration_min FROM schedule_blocks WHERE user_id = ? AND deleted_at IS NULL
       AND id <> ? AND block_date BETWEEN ? AND ?`,
    [userId, ignoreId, addDaysStr(date, -1), date]
  );
  const from = localMinute(date, start);
  return rows.some((row) => {
    const other = localMinute(row.block_date, row.start_min);
    return from < other + row.duration_min && other < from + duration;
  });
}

module.exports = function scheduleRoutes(db) {
  const r = express.Router();
  const mw = makeMiddleware(db);

  // 查询日期区间内的日程块 + 当前用户未排程手牌池
  r.get('/schedule', mw.requireUser, async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    try {
      const from = isValidDate(req.query.from) ? req.query.from : todayStr();
      const to = isValidDate(req.query.to) ? req.query.to : from;
      if (to < from) return res.status(400).json({ error: 'to 不能早于 from' });
      const { blocks, poolTodos } = await tx(db, async (c) => ({
        blocks: await c.all(
          `SELECT * FROM schedule_blocks
           WHERE user_id = ? AND deleted_at IS NULL AND block_date >= ? AND block_date <= ?
           ORDER BY block_date, start_min, id`, [req.user.id, from, to]
        ),
        // 同一快照读取手牌和时间轴，避免并发移动时在两处同时显示。
        poolTodos: await c.all(
          `SELECT t.* FROM todos t
           WHERE t.user_id = ? AND t.deleted_at IS NULL AND t.done = 0
             AND NOT EXISTS (SELECT 1 FROM schedule_blocks sb
                             WHERE sb.user_id = t.user_id AND sb.source_type = 'todo'
                               AND sb.source_id = t.id AND sb.deleted_at IS NULL)
           ORDER BY t.id DESC`, [req.user.id]
        ),
      }), { readOnly: true });
      res.json({
        from, to,
        blocks: blocks.map(blockRow),
        pool: poolTodos.map((t) => ({
          id: Number(t.id),
          title: t.title,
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
    res.set('Cache-Control', 'no-store');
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
          title: t.title,
          estimatedMinutes: Number(t.estimated_minutes),
          bigGoalId: t.big_goal_id != null ? Number(t.big_goal_id) : null,
          dateTag: t.date_tag,
          dueDate: t.due_date || null,
        })),
      });
    } catch (e) { next(e); }
  });

  // 新建时间块
  r.post('/schedule/blocks', mw.requireUser, scheduleMutation(db, async (req, c) => {
    const b = req.body || {};
    if (!isValidDate(b.block_date)) throw scheduleError(400, 'block_date 需为 YYYY-MM-DD');
    const startMin = Number(b.start_min);
    if (!Number.isInteger(startMin) || startMin < 0 || startMin > 1439) {
      throw scheduleError(400, 'start_min 需为 0–1439 的整数');
    }
    const durationMin = Number(b.duration_min);
    if (!Number.isInteger(durationMin) || durationMin < 15) {
      throw scheduleError(400, 'duration_min 至少 15 分钟');
    }
    if (startMin + durationMin > 1440) throw scheduleError(400, '时间块超出当天 24:00');
    const sourceType = SOURCE_TYPES.includes(b.source_type) ? b.source_type : 'custom';
    const title = String(b.title || '').trim();
    if (!title || title.length > 60) throw scheduleError(400, '名称需为 1–60 字');
    const note = String(b.note || '').trim().slice(0, 1000);

    const sourceId = await ownedSource(c, req.user.id, sourceType, b.source_id);
    if (await conflictsWithSchedule(c, req.user.id, b.block_date, startMin, durationMin)) {
      throw scheduleError(409, '与已有排程冲突，请换一个时段');
    }

    const remind = b.remind ? 1 : 0;
    const info = await c.run(
      `INSERT INTO schedule_blocks (user_id, block_date, start_min, duration_min, source_type, source_id, title, note, remind, done, deleted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?) RETURNING id`,
      [req.user.id, b.block_date, startMin, durationMin, sourceType, sourceId, title, note, remind, nowIso(), nowIso()]
    );
    const row = await c.get('SELECT * FROM schedule_blocks WHERE id = ?', [Number(info.id)]);
    if (sourceType === 'todo') {
      await c.run(
        `UPDATE todos SET schedule_deferred_until = NULL, updated_at = ?
           WHERE user_id = ? AND id = ? AND schedule_deferred_until IS NOT NULL`, [nowIso(), req.user.id, sourceId]
      );
    }
    return { block: blockRow(row) };
  }));

  // 更新时间块（拖拽移动日期/时段、拉伸改时长、编辑备注/提醒、切换完成态）
  r.patch('/schedule/blocks/:id', mw.requireUser, scheduleMutation(db, async (req, c) => {
    const block = await ownedBlock(c, req);
    const b = req.body || {};
    const sets = [];
    const params = [];

    if (b.block_date !== undefined) {
      if (!isValidDate(b.block_date)) throw scheduleError(400, 'block_date 需为 YYYY-MM-DD');
      sets.push('block_date = ?'); params.push(b.block_date);
    }
    if (b.start_min !== undefined) {
      const startMin = Number(b.start_min);
      if (!Number.isInteger(startMin) || startMin < 0 || startMin > 1439) {
        throw scheduleError(400, 'start_min 需为 0–1439 的整数');
      }
      sets.push('start_min = ?'); params.push(startMin);
    }
    if (b.duration_min !== undefined) {
      const durationMin = Number(b.duration_min);
      if (!Number.isInteger(durationMin) || durationMin < 15) {
        throw scheduleError(400, 'duration_min 至少 15 分钟');
      }
      sets.push('duration_min = ?'); params.push(durationMin);
    }
    // 移动/拉伸后兜底校验不跨天
    const newStart = b.start_min !== undefined ? Number(b.start_min) : block.start_min;
    const newDur = b.duration_min !== undefined ? Number(b.duration_min) : block.duration_min;
    const newDate = b.block_date ?? block.block_date;
    const moved = newDate !== block.block_date || newStart !== block.start_min || newDur !== block.duration_min;
    if (moved && newStart + newDur > 1440) {
      throw scheduleError(400, '时间块超出当天 24:00');
    }
    if (moved && await conflictsWithSchedule(c, req.user.id, newDate, newStart, newDur, block.id)) {
      throw scheduleError(409, '与已有排程冲突，请换一个时段');
    }
    if (b.title !== undefined) {
      const title = String(b.title).trim();
      if (!title || title.length > 60) throw scheduleError(400, '名称需为 1–60 字');
      sets.push('title = ?'); params.push(title);
    }
    if (b.note !== undefined) {
      sets.push('note = ?'); params.push(String(b.note).trim().slice(0, 1000));
    }
    if (b.remind !== undefined) {
      sets.push('remind = ?'); params.push(b.remind ? 1 : 0);
    }
    if (b.fixed !== undefined) {
      if (typeof b.fixed !== 'boolean') throw scheduleError(400, '固定安排设置无效');
      sets.push('fixed = ?'); params.push(b.fixed);
    }
    if (b.done !== undefined) {
      sets.push('done = ?'); params.push(b.done ? 1 : 0);
    }
    if (b.source_type !== undefined || b.source_id !== undefined) {
      const type = b.source_type === undefined ? block.source_type : b.source_type;
      if (!SOURCE_TYPES.includes(type)) throw scheduleError(400, 'source_type 非法');
      const sourceId = await ownedSource(c, req.user.id, type, b.source_id === undefined ? block.source_id : b.source_id, block.id);
      sets.push('source_type = ?', 'source_id = ?'); params.push(type, sourceId);
    }

    if (!sets.length) throw scheduleError(400, '没有可更新的字段');
    sets.push('updated_at = ?', 'revision = revision + 1'); params.push(nowIso());
    params.push(req.user.id, block.id);
    const row = await c.get(`UPDATE schedule_blocks SET ${sets.join(', ')} WHERE user_id = ? AND id = ? RETURNING *`, params);
    if (row.source_type === 'todo' && (moved || row.source_id !== block.source_id)) {
      await c.run(
        `UPDATE todos SET schedule_deferred_until = NULL, updated_at = ?
           WHERE user_id = ? AND id = ? AND schedule_deferred_until IS NOT NULL`, [nowIso(), req.user.id, row.source_id]
      );
    }
    return { block: blockRow(row) };
  }));

  // 软删除 / 移回手牌栏
  r.delete('/schedule/blocks/:id', mw.requireUser, scheduleMutation(db, async (req, c) => {
    const block = await ownedBlock(c, req);
    await c.run('UPDATE schedule_blocks SET deleted_at = ?, updated_at = ?, revision = revision + 1 WHERE user_id = ? AND id = ?',
      [nowIso(), nowIso(), req.user.id, block.id]);
    return { ok: true };
  }));

  // 一键精准导入指定日期的日常目标：
  // 仅导入设置了打卡时间窗口（window_start/window_end）的活跃日常目标；
  // 同一天同 source_id 自动防重；返回本次导入数量与块列表
  r.post('/schedule/import-daily', mw.requireUser, scheduleMutation(db, async (req, c) => {
    const b = req.body || {};
    const blockDate = isValidDate(b.date) ? b.date : todayStr();
    // 活跃日常目标 + 设置了打卡时间窗口
    const goals = await c.all(
      `SELECT id, title, emoji, window_start, window_end, duration_min
       FROM goals
       WHERE owner_id = ? AND type = 'daily' AND status = 'active'
         AND window_start IS NOT NULL AND window_end IS NOT NULL
       ORDER BY id`,
      [req.user.id]
    );
    const created = [];
    let skippedConflicts = 0;
    for (const g of goals) {
      const startMin = hhmmToMin(g.window_start);
      if (startMin == null) continue; // 窗口格式不对就跳过，不影响其它目标
      // 同一天同 source_id 防重
      const dup = await c.get(
        `SELECT id FROM schedule_blocks
         WHERE user_id = ? AND block_date = ? AND source_type = 'daily' AND source_id = ? AND deleted_at IS NULL`,
        [req.user.id, blockDate, g.id]
      );
      if (dup) continue;
      const durationMin = Math.max(15, Number(g.duration_min) || 30);
      if (startMin + durationMin > 1440 || await conflictsWithSchedule(c, req.user.id, blockDate, startMin, durationMin)) {
        skippedConflicts++;
        continue;
      }
      const info = await c.run(
        `INSERT INTO schedule_blocks (user_id, block_date, start_min, duration_min, source_type, source_id, title, note, remind, done, deleted_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'daily', ?, ?, '', 0, 0, NULL, ?, ?) RETURNING id`,
        [req.user.id, blockDate, startMin, durationMin, g.id, (g.emoji ? g.emoji + ' ' : '') + g.title, nowIso(), nowIso()]
      );
      const row = await c.get('SELECT * FROM schedule_blocks WHERE id = ?', [Number(info.id)]);
      created.push(blockRow(row));
    }
    log.log('schedule_import_daily', `${req.user.nickname} 导入 ${blockDate} 日常目标 ${created.length} 块`);
    return { imported: created.length, blocks: created, skippedConflicts };
  }));

  return r;
};
