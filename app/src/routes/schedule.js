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

const SOURCE_TYPES = ['daily', 'mini', 'big', 'todo', 'custom'];

// 手牌分组：与「任务」页四区真实命名一致，顺序也一致
const POOL_GROUPS = [
  { key: 'commission', name: '自由委托', sourceType: 'todo' },
  { key: 'daily', name: '每日修行', sourceType: 'daily' },
  { key: 'bounty', name: '阶段悬赏', sourceType: 'mini' },
  { key: 'mainline', name: '长期主线', sourceType: 'big' },
];
const GROUP_NAME = Object.fromEntries(POOL_GROUPS.map((g) => [g.key, g.name]));

function isValidDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(s + 'T00:00:00Z').toJSON()?.slice(0, 10) === s;
}

// HH:MM -> 当天分钟数（0–1439）
function hhmmToMin(s) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s || ''));
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

// 当天分钟数 -> HH:MM（冲突提示与详情用，24:00 边界用 1440 表示）
function minToHHMM(m) {
  const v = Math.max(0, Math.min(1440, Math.round(m)));
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
}

// 某待办当前的已排时长与活跃分段数（零表变更，纯查询计算；忽略 ignoreId 用于 PATCH 排除自身）
async function todoScheduleStats(c, userId, todoId, ignoreId = 0) {
  const row = await c.get(
    `SELECT COALESCE(SUM(duration_min), 0)::integer AS scheduled_minutes, COUNT(*)::integer AS active_block_count
       FROM schedule_blocks
      WHERE user_id = ? AND source_type = 'todo' AND source_id = ? AND deleted_at IS NULL AND id <> ?`,
    [userId, todoId, ignoreId]
  );
  return {
    scheduledMinutes: Number(row.scheduled_minutes || 0),
    activeBlockCount: Number(row.active_block_count || 0),
  };
}

// 待办剩余可排时长（estimated_minutes 兜底 30）
function remainingMinutesOf(todo, scheduledMinutes) {
  const estimated = Number((todo && todo.estimated_minutes != null) ? todo.estimated_minutes : 30);
  return Math.max(0, estimated - scheduledMinutes);
}

// 手牌池查询：未完成未删除的待办，且「未排过」或「仍有 ≥15 分钟剩余可排时长」。
// 已排满（有活跃分段且剩余 <15）不再出现，防止重复派发。
const POOL_TODO_SQL = `
  SELECT t.*, s.scheduled_minutes, s.active_block_count
    FROM todos t
    LEFT JOIN LATERAL (
      SELECT COALESCE(SUM(duration_min), 0)::integer AS scheduled_minutes, COUNT(*)::integer AS active_block_count
        FROM schedule_blocks sb
       WHERE sb.user_id = t.user_id AND sb.source_type = 'todo' AND sb.source_id = t.id AND sb.deleted_at IS NULL
    ) s ON TRUE
   WHERE t.user_id = ? AND t.deleted_at IS NULL AND t.done = 0
     AND (s.active_block_count = 0 OR GREATEST(0, COALESCE(t.estimated_minutes, 30) - s.scheduled_minutes) >= 15)
   ORDER BY t.id DESC`;

// 手牌条目 DTO：附带剩余时长相关字段，供前端多段徽章与再排入默认时长使用
function poolTodoDto(t) {
  const scheduledMinutes = Number(t.scheduled_minutes || 0);
  return {
    id: Number(t.id),
    activityId: t.activity_id ?? null,
    title: t.title,
    estimatedMinutes: Number(t.estimated_minutes != null ? t.estimated_minutes : 30),
    scheduledMinutes,
    remainingMinutes: remainingMinutesOf(t, scheduledMinutes),
    activeBlockCount: Number(t.active_block_count || 0),
    bigGoalId: t.big_goal_id != null ? Number(t.big_goal_id) : null,
    dateTag: t.date_tag,
    dueDate: t.due_date || null,
    note: t.note || '',
  };
}

/* 四类可拖手牌：todo 按剩余时长多段派发；daily/mini/big 是长期可反复排入的来源，
   始终各保留一张卡（显示当日已排与剩余），退回任意一段后卡片不消失、不产生重复卡；
   独立 custom 块不进入池。 */
async function buildPool(c, userId, date) {
  const items = [];
  const todos = await c.all(POOL_TODO_SQL, [userId]);
  for (const t of todos) {
    const dto = poolTodoDto(t);
    items.push({
      ...dto,
      uid: dto.id, id: dto.id, sourceType: 'todo',
      group: 'commission', groupName: GROUP_NAME.commission,
      date: dto.dueDate || date,
    });
  }

  for (const [type, sourceType, group, estCol, defEst, uidBase] of [
    ['daily', 'daily', 'daily', 'duration_min', 30, 1000000],
    ['stage', 'mini', 'bounty', 'est_total_min', 60, 2000000],
  ]) {
    const rows = await c.all(
      `SELECT g.id, g.title, g.description, g.${estCol} AS est_min,
              COALESCE(SUM(sb.duration_min), 0)::integer AS scheduled_minutes,
              COUNT(sb.id)::integer AS active_block_count
         FROM goals g
         LEFT JOIN schedule_blocks sb
           ON sb.user_id = g.owner_id AND sb.source_type = $3
          AND sb.source_id = g.id AND sb.deleted_at IS NULL AND sb.block_date = $4
        WHERE g.owner_id = $1 AND g.type = $2
          AND g.status NOT IN ('achieved', 'abandoned', 'archived')
        GROUP BY g.id, g.${estCol}
        ORDER BY g.id DESC`, [userId, type, sourceType, date]
    );
    for (const g of rows) {
      const est = Number(g.est_min) || defEst;
      const scheduled = Number(g.scheduled_minutes) || 0;
      const active = Number(g.active_block_count) || 0;
      const remaining = Math.max(0, est - scheduled);
      items.push({
        uid: uidBase + Number(g.id), id: Number(g.id), sourceType,
        group, groupName: GROUP_NAME[group], title: g.title,
        estimatedMinutes: est, remainingMinutes: remaining, activeBlockCount: active,
        dueDate: null, date,
        note: g.description || '',
      });
    }
  }

  const bigs = await c.all(
    `SELECT bg.id, bg.title, bg.description,
            COALESCE(SUM(sb.duration_min), 0)::integer AS scheduled_minutes,
            COUNT(sb.id)::integer AS active_block_count
       FROM big_goals bg
       LEFT JOIN schedule_blocks sb
         ON sb.user_id = bg.owner_id AND sb.source_type = 'big'
        AND sb.source_id = bg.id AND sb.deleted_at IS NULL AND sb.block_date = $2
      WHERE bg.owner_id = $1 AND bg.status != 'archived'
      GROUP BY bg.id
      ORDER BY bg.id DESC`, [userId, date]
  );
  for (const bg of bigs) {
    const scheduled = Number(bg.scheduled_minutes) || 0;
    const active = Number(bg.active_block_count) || 0;
    const remaining = Math.max(0, 60 - scheduled);
    items.push({
      uid: 3000000 + Number(bg.id), id: Number(bg.id), sourceType: 'big',
      group: 'mainline', groupName: GROUP_NAME.mainline, title: bg.title,
      estimatedMinutes: 60, remainingMinutes: remaining, activeBlockCount: active,
      dueDate: null, date,
      note: bg.description || '',
    });
  }

  return items;
}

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
    blockSelect + ' WHERE b.user_id = ? AND b.id = ? AND b.deleted_at IS NULL', [req.user.id, id]
  );
  if (!block) throw scheduleError(404, '时间块不存在');
  // revision 统一支持 query 与 body（DELETE 走 query，PATCH/unschedule 走 body），
  // 提供且不匹配即并发冲突，防止覆盖他人已保存的改动。
  const raw = req.body?.revision !== undefined ? req.body.revision : req.query.revision;
  const revision = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  if (!Number.isInteger(revision) || revision < 0 || revision !== block.revision) {
    throw scheduleError(409, '该日程已被更新，请刷新后重试');
  }
  return block;
}

async function ownedSource(c, userId, type, value, ignoreId = 0, durationMin = 0) {
  const id = value === null || value === undefined || value === '' ? null : Number(value);
  if (id !== null && (!Number.isInteger(id) || id < 1 || id > 2147483647)) throw scheduleError(400, '关联编号无效');
  if (type === 'todo') {
    const todo = await c.get(
      'SELECT id, estimated_minutes FROM todos WHERE id = ? AND user_id = ? AND deleted_at IS NULL AND done = 0', [id, userId]
    );
    if (!todo) throw scheduleError(400, '关联的待办不存在、已完成或不属于你');
    // 多段安排：首段任意合法时长；已有分段时，仅当剩余可排时长足够才允许再派发
    const { scheduledMinutes, activeBlockCount } = await todoScheduleStats(c, userId, id, ignoreId);
    const remaining = remainingMinutesOf(todo, scheduledMinutes);
    if (activeBlockCount >= 1 && (remaining < 15 || durationMin > remaining)) {
      throw scheduleError(409, '该待办已排满或剩余时长不足，不能重复派发');
    }
  } else if (id !== null && (type === 'daily' || type === 'mini')) {
    const goal = await c.get('SELECT id FROM goals WHERE id = ? AND owner_id = ?', [id, userId]);
    if (!goal) throw scheduleError(400, '关联的目标不存在或不属于你');
  } else if (id !== null && type === 'big') {
    const big = await c.get("SELECT id FROM big_goals WHERE id = ? AND owner_id = ? AND status != 'archived'", [id, userId]);
    if (!big) throw scheduleError(400, '关联的大目标不存在、已归档或不属于你');
  }
  return id;
}

// 按真实日期分钟查重，也覆盖旧导入保留的跨午夜/多日块；排除 ignoreId 自身。
async function findScheduleConflict(c, userId, date, start, duration, ignoreId = 0) {
  const rows = await c.all(
    `SELECT block_date, start_min, duration_min, title FROM schedule_blocks WHERE user_id = ? AND deleted_at IS NULL
       AND id <> ?`,
    [userId, ignoreId]
  );
  const from = localMinute(date, start);
  for (const row of rows) {
    const other = localMinute(row.block_date, row.start_min);
    if (from < other + row.duration_min && other < from + duration) return row;
  }
  return null;
}

async function conflictsWithSchedule(c, userId, date, start, duration, ignoreId = 0) {
  return Boolean(await findScheduleConflict(c, userId, date, start, duration, ignoreId));
}

// 排入时未显式传 note：从来源自动继承原始描述（零表变更，纯读取）。
// todo → todos.note；daily/mini → goals.description；big → big_goals.description；
// 目标来源仅做「继承快照」，绝不回写原目标描述。
async function inheritSourceNote(c, userId, sourceType, sourceId) {
  if (sourceId == null) return '';
  if (sourceType === 'todo') {
    const t = await c.get('SELECT note FROM todos WHERE id = ? AND user_id = ?', [sourceId, userId]);
    return t && t.note != null ? String(t.note) : '';
  }
  if (sourceType === 'daily' || sourceType === 'mini') {
    const g = await c.get('SELECT description FROM goals WHERE id = ? AND owner_id = ?', [sourceId, userId]);
    return g && g.description != null ? String(g.description) : '';
  }
  if (sourceType === 'big') {
    const bg = await c.get('SELECT description FROM big_goals WHERE id = ? AND owner_id = ?', [sourceId, userId]);
    return bg && bg.description != null ? String(bg.description) : '';
  }
  return '';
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
      const { blocks, pool } = await tx(db, async (c) => ({
        blocks: await c.all(
          blockSelect + ` WHERE b.user_id = ? AND b.deleted_at IS NULL AND b.block_date >= ? AND b.block_date <= ?
           ORDER BY b.block_date, b.start_min, b.id`, [req.user.id, from, to]
        ),
        // 同一快照读取四类推回手牌和时间轴，避免并发移动时在两处同时显示。
        pool: await buildPool(c, req.user.id, from),
      }), { readOnly: true });
      res.json({ from, to, blocks: blocks.map(blockRow), pool });
    } catch (e) { next(e); }
  });

  // 独立手牌池接口
  r.get('/schedule/pool', mw.requireUser, async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    try {
      // Legacy Web and Android interpret every pool id as a todo id.
      res.json({ pool: (await buildPool(db, req.user.id, todayStr())).filter((item) => item.sourceType === 'todo') });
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

    const sourceId = await ownedSource(c, req.user.id, sourceType, b.source_id, 0, durationMin);
    if (sourceType === 'todo') {
      const todo = await c.get('SELECT activity_id, title FROM todos WHERE id = ? AND user_id = ?', [sourceId, req.user.id]);
      if (todo.activity_id && title !== todo.title) throw scheduleError(400, '请沿用学院活动标题');
    }
    // 描述继承：未显式传 note 时从来源读取；显式传（含空串）则以请求体为准
    const note = b.note === undefined
      ? await inheritSourceNote(c, req.user.id, sourceType, sourceId)
      : String(b.note).trim().slice(0, 1000);
    if (await conflictsWithSchedule(c, req.user.id, b.block_date, startMin, durationMin)) {
      throw scheduleError(409, '与已有排程冲突，请换一个时段');
    }

    const remind = b.remind ? 1 : 0;
    const info = await c.run(
      `INSERT INTO schedule_blocks (user_id, block_date, start_min, duration_min, source_type, source_id, title, note, remind, done, deleted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?) RETURNING id`,
      [req.user.id, b.block_date, startMin, durationMin, sourceType, sourceId, title, note, remind, nowIso(), nowIso()]
    );
    const row = await c.get(blockSelect + ' WHERE b.id = ?', [Number(info.id)]);
    if (sourceType === 'todo') {
      await c.run(
        `UPDATE todos SET schedule_deferred_until = NULL, updated_at = ?
           WHERE user_id = ? AND id = ? AND schedule_deferred_until IS NOT NULL`, [nowIso(), req.user.id, sourceId]
      );
    }
    return { block: blockRow(await c.get(blockSelect + ' WHERE b.id = ?', [row.id])) };
  }));

  // 更新时间块（拖拽移动日期/时段、拉伸改时长、编辑备注/提醒、切换完成态）
  r.patch('/schedule/blocks/:id', mw.requireUser, scheduleMutation(db, async (req, c) => {
    const block = await ownedBlock(c, req);
    const mutationTime = nowIso();
    const b = req.body || {};
      const nextType = b.source_type ?? block.source_type;
      const nextId = b.source_id === undefined ? block.source_id : Number(b.source_id);
      const changesSource = nextType !== block.source_type || Number(nextId) !== Number(block.source_id);
      if (block.activity_id && (changesSource || (b.title !== undefined && String(b.title).trim() !== block.todo_title))) {
        throw scheduleError(400, '学院活动标题和来源不可修改，可调整时段');
      }
      if (changesSource && nextType === 'todo') {
        const todo = await c.get('SELECT activity_id FROM todos WHERE id=? AND user_id=? AND deleted_at IS NULL', [nextId, req.user.id]);
        if (!todo || todo.activity_id) throw scheduleError(400, '请从手牌池安排该待办');
      }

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
    // 移动/拉伸后兜底校验不跨天（结束必须晚于开始且不越 24:00 边界）
    const newStart = b.start_min !== undefined ? Number(b.start_min) : block.start_min;
    const newDur = b.duration_min !== undefined ? Number(b.duration_min) : block.duration_min;
    const newDate = b.block_date ?? block.block_date;
    const moved = newDate !== block.block_date || newStart !== block.start_min || newDur !== block.duration_min;
    if (newStart + newDur > 1440) {
      throw scheduleError(400, '结束时间超出当天 24:00');
    }
    if (moved) {
      const conflict = await findScheduleConflict(c, req.user.id, newDate, newStart, newDur, block.id);
      if (conflict) {
        throw scheduleError(409,
          `与「${conflict.title}」（${conflict.block_date} ${minToHHMM(conflict.start_min)}–${minToHHMM(conflict.start_min + conflict.duration_min)}）冲突，请换一个时段`);
      }
    }
    // 多段待办：存在其它活跃分段时，改时长需保证 other_scheduled + 新时长 ≤ estimated_minutes；
    // 单段时保持允许用户自由调整时长。
    const finalType = b.source_type !== undefined ? b.source_type : block.source_type;
    const finalSourceId = b.source_id !== undefined ? b.source_id : block.source_id;
    if (finalType === 'todo' && finalSourceId != null && b.duration_min !== undefined) {
      const stats = await todoScheduleStats(c, req.user.id, Number(finalSourceId), block.id);
      const todo = await c.get('SELECT estimated_minutes FROM todos WHERE id = ? AND user_id = ?', [Number(finalSourceId), req.user.id]);
      const estimated = Number((todo && todo.estimated_minutes != null) ? todo.estimated_minutes : 30);
      if (stats.activeBlockCount >= 1 && stats.scheduledMinutes + newDur > estimated) {
        throw scheduleError(400, `剩余可排时长不足，最多还能排 ${Math.max(0, estimated - stats.scheduledMinutes)} 分钟`);
      }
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
      if (typeof b.done !== 'boolean') throw scheduleError(400, 'done 必须为布尔值');
      const nextDone = b.done ? 1 : 0;
      if (Number(block.done) === 1 && nextDone === 0) {
        const receipt = await c.get(
          `SELECT id FROM harvest_actions WHERE user_id = ? AND undone_at IS NULL
             AND (block_id = ? OR after_state->'segments' @> ?::jsonb
                  OR before_state->'segments' @> ?::jsonb
                  OR after_state->'block' @> ?::jsonb OR before_state->'block' @> ?::jsonb) LIMIT 1`,
          [req.user.id, block.id, JSON.stringify([{ id: block.id }]), JSON.stringify([{ id: block.id }]),
            JSON.stringify({ id: block.id }), JSON.stringify({ id: block.id })]);
        if (block.source_type !== 'custom' || block.source_id !== null ||
            Object.keys(b).some((key) => !['done', 'revision'].includes(key)) ||
            !block.legacy_completed_at || block.legacy_completed_at !== block.updated_at ||
            block.legacy_completed_revision !== block.revision || receipt) {
          throw scheduleError(409, '已完成的时间块不可直接取消完成，请使用当次撤销回执');
        }
      }
      // Repeated done:true never grants provenance to an unknown/protected completion.
      if (Number(block.done) === 0 && nextDone === 1 && block.source_type === 'custom' && block.source_id === null &&
          Object.keys(b).every((key) => ['done', 'revision'].includes(key))) {
        sets.push('legacy_completed_at = ?', 'legacy_completed_revision = ?'); params.push(mutationTime, block.revision + 1);
      } else sets.push('legacy_completed_at = NULL', 'legacy_completed_revision = NULL');
      sets.push('done = ?'); params.push(nextDone);
    }
    if (b.source_type !== undefined || b.source_id !== undefined) {
      const type = b.source_type === undefined ? block.source_type : b.source_type;
      if (!SOURCE_TYPES.includes(type)) throw scheduleError(400, 'source_type 非法');
      const sourceId = await ownedSource(c, req.user.id, type, b.source_id === undefined ? block.source_id : b.source_id, block.id, newDur);
      sets.push('source_type = ?', 'source_id = ?'); params.push(type, sourceId);
    }

    if (!sets.length) throw scheduleError(400, '没有可更新的字段');
    sets.push('updated_at = ?', 'revision = revision + 1'); params.push(mutationTime);
    params.push(req.user.id, block.id);
    const row = await c.get(`UPDATE schedule_blocks SET ${sets.join(', ')} WHERE user_id = ? AND id = ? RETURNING *`, params);
    // 时间或提醒开关变化时，取消该 block 旧的未取消提醒，保证刷新提醒列表立即按新时间生效
    if (moved || b.remind !== undefined) {
      await c.run(
        `UPDATE schedule_reminders SET cancelled_at = ?, cancellation_reason = 'schedule', revision = revision + 1
          WHERE user_id = ? AND source_type = 'block' AND source_id = ? AND cancelled_at IS NULL`, [nowIso(), req.user.id, block.id]
      );
    }
    if (row.source_type === 'todo' && (moved || row.source_id !== block.source_id)) {
      await c.run(
        `UPDATE todos SET schedule_deferred_until = NULL, updated_at = ?
           WHERE user_id = ? AND id = ? AND schedule_deferred_until IS NOT NULL`, [nowIso(), req.user.id, row.source_id]
      );
    }
    // 待办反向同步（核心体验闭环）：todo 来源块改描述时，同事务内回写原待办 note，
    // 用户拖回手牌后描述绝不丢失。目标来源（daily/mini/big）绝不回写原目标 description。
    if (b.note !== undefined && row.source_type === 'todo' && row.source_id != null) {
      await c.run(
        `UPDATE todos SET note = ?, updated_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
        [String(b.note).trim().slice(0, 1000), nowIso(), row.source_id, req.user.id]
      );
    }
    return { block: blockRow(await c.get(blockSelect + ' WHERE b.id = ?', [row.id])) };
  }));

  // 软删除 / 移回手牌栏
  r.delete('/schedule/blocks/:id', mw.requireUser, scheduleMutation(db, async (req, c) => {
    const block = await ownedBlock(c, req);
    const now = nowIso();
    await c.run('UPDATE schedule_blocks SET deleted_at = ?, updated_at = ?, revision = revision + 1 WHERE user_id = ? AND id = ?',
      [now, now, req.user.id, block.id]);
    // 同一事务内取消该 block 关联的未取消提醒
    await c.run(
      `UPDATE schedule_reminders SET cancelled_at = ?, cancellation_reason = 'schedule', revision = revision + 1
        WHERE user_id = ? AND source_type = 'block' AND source_id = ? AND cancelled_at IS NULL`, [now, req.user.id, block.id]
    );
    return { ok: true };
  }));

  // 原子「移回手牌 / 取消排程」：软删除仅此一条 schedule_blocks，绝不删除 todos/goals；
  // 来源硬保护：仅 source_type === custom（手动独立块/课表）禁止退回手牌，走「删除日程」；
  // todo/daily/mini/big 一律允许本人拖回手牌（存量旧块也不因 fixed=true 被拦截）。
  // big 只软删除本条时间块，大目标路线、子目标、规则、积分与验收记录一概不动。
  r.post('/schedule/blocks/:id/unschedule', mw.requireUser, scheduleMutation(db, async (req, c) => {
    const block = await ownedBlock(c, req);
    if (block.source_type === 'custom') {
      throw scheduleError(400, '独立日程不可移回手牌，请使用删除日程');
    }
    if (!['todo', 'daily', 'mini', 'big'].includes(block.source_type)) {
      throw scheduleError(400, '该来源不可移回手牌，请使用删除日程');
    }
    const now = nowIso();
    // e937：移回手牌等同收成语义的退回——写 returned_at，让收成列表把它列为
    // 「退回来源」并提供「排到 HH:mm」快捷重排；撤销令牌链路比对 deleted_at/returned_at/revision。
    const row = await c.get(
      `UPDATE schedule_blocks SET deleted_at = ?, returned_at = ?, updated_at = ?, revision = revision + 1
        WHERE user_id = ? AND id = ? RETURNING *`, [now, now, now, req.user.id, block.id]
    );
    // 同一事务内取消该 block 关联的未取消提醒
    await c.run(
      `UPDATE schedule_reminders SET cancelled_at = ?, cancellation_reason = 'schedule', revision = revision + 1
        WHERE user_id = ? AND source_type = 'block' AND source_id = ? AND cancelled_at IS NULL`, [now, req.user.id, block.id]
    );
    // 仅移除这一段，不反转来源完成态。与日程列表使用同一套入池规则，按类型和 ID 区分同号来源。
    const pool = await buildPool(c, req.user.id, row.block_date);
    const card = pool.find((p) => p.sourceType === row.source_type && p.id === row.source_id);
    let sourceDone = false;
    let remainingMinutes = row.source_type === 'todo' ? card?.remainingMinutes ?? null : null;
    let activeBlockCount = row.source_type === 'todo' ? card?.activeBlockCount ?? null : null;
    if (!card && row.source_type === 'todo' && row.source_id != null) {
      const stats = await todoScheduleStats(c, req.user.id, row.source_id);
      const todo = await c.get('SELECT done, estimated_minutes FROM todos WHERE id = ? AND user_id = ?', [row.source_id, req.user.id]);
      sourceDone = !!Number(todo?.done);
      remainingMinutes = remainingMinutesOf(todo, stats.scheduledMinutes);
      activeBlockCount = stats.activeBlockCount;
    }
    return {
      ok: true,
      block: blockRow({ ...row, activity_id: block.activity_id, todo_title: block.todo_title }),
      source_type: row.source_type,
      source_id: row.source_id,
      source_done: sourceDone,
      returned_to_pool: !!card,
      return_group: card?.group ?? null,
      return_group_name: card?.groupName ?? null,
      remaining_minutes: remainingMinutes,
      active_block_count: activeBlockCount,
    };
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
      const row = await c.get(blockSelect + ' WHERE b.id = ?', [Number(info.id)]);
      created.push(blockRow(row));
    }
    log.log('schedule_import_daily', `${req.user.nickname} 导入 ${blockDate} 日常目标 ${created.length} 块`);
    return { imported: created.length, blocks: created, skippedConflicts };
  }));

  return r;
};
// 今日收成复用同一份手牌池口径（仍实际在池的来源才算待排）。
module.exports.buildPool = buildPool;
