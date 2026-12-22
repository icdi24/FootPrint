// 自由委托 / 待办 CRUD（Tab2 公告板「自由委托」栏）。
// 红线（AGENTS.md §7-1）：普通待办绝不写 point_ledger，不提供任何手工加分入口。
// 完成态只是 done 标记，不产生积分、不触发对方验收。软删除（deleted_at）。
const express = require('express');
const { nowIso } = require('../tz');
const { makeMiddleware } = require('../middleware');
const log = require('../log');

const DATE_TAGS = ['anytime', 'today', 'date'];

function isValidDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s + 'T00:00:00Z').getTime());
}

function todoRow(r) {
  return {
    id: Number(r.id),
    userId: Number(r.user_id),
    activityId: r.activity_id ?? null,
    title: r.title,
    note: r.note || '',
    dateTag: r.date_tag,
    dueDate: r.due_date || null,
    estimatedMinutes: Number(r.estimated_minutes),
    bigGoalId: r.big_goal_id != null ? Number(r.big_goal_id) : null,
    done: !!Number(r.done),
    doneAt: r.done_at || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

module.exports = function todosRoutes(db) {
  const r = express.Router();
  const mw = makeMiddleware(db);

  // 列出当前用户未软删的待办；?include_done=1 同时返回已完成的
  r.get('/todos', mw.requireUser, async (req, res, next) => {
    try {
      const includeDone = String(req.query.include_done || '') === '1';
      const rows = await db.all(
        `SELECT * FROM todos WHERE user_id = ? AND deleted_at IS NULL ${includeDone ? '' : 'AND done = 0'}
         ORDER BY done ASC, id DESC`,
        [req.user.id]
      );
      res.json({ todos: rows.map(todoRow) });
    } catch (e) { next(e); }
  });

  // 新建待办
  r.post('/todos', mw.requireUser, async (req, res, next) => {
    try {
      const b = req.body || {};
      const title = String(b.title || '').trim();
      if (!title || title.length > 60) return res.status(400).json({ error: '名称需为 1–60 字' });
      const note = String(b.note || '').trim().slice(0, 1000);
      const dateTag = DATE_TAGS.includes(b.date_tag) ? b.date_tag : 'anytime';
      let dueDate = null;
      if (dateTag === 'date') {
        if (!isValidDate(b.due_date)) return res.status(400).json({ error: '指定日期时 due_date 需为 YYYY-MM-DD' });
        dueDate = b.due_date;
      }
      const est = Number(b.estimated_minutes);
      const estimatedMinutes = Number.isInteger(est) && est >= 1 && est <= 1440 ? est : 30;
      let bigGoalId = null;
      if (b.big_goal_id != null && b.big_goal_id !== '') {
        const bg = await db.get('SELECT id FROM big_goals WHERE id = ? AND owner_id = ?', [Number(b.big_goal_id), req.user.id]);
        if (!bg) return res.status(400).json({ error: 'big_goal_id 不存在或不属于你' });
        bigGoalId = bg.id;
      }
      const info = await db.run(
        `INSERT INTO todos (user_id, title, note, date_tag, due_date, estimated_minutes, big_goal_id, done, done_at, deleted_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?) RETURNING id`,
        [req.user.id, title, note, dateTag, dueDate, estimatedMinutes, bigGoalId, nowIso(), nowIso()]
      );
      const row = await db.get('SELECT * FROM todos WHERE id = ?', [Number(info.id)]);
      log.log('todo_create', `${req.user.nickname} 新建待办「${title}」`);
      res.json({ todo: todoRow(row) });
    } catch (e) { next(e); }
  });

  // 更新待办（标题/日期标签/预计时长/完成态等），严格校验 user_id 归属
  r.patch('/todos/:id', mw.requireUser, async (req, res, next) => {
    try {
      const id = Number(req.params.id) || 0;
      const todo = await db.get('SELECT * FROM todos WHERE id = ? AND deleted_at IS NULL', [id]);
      if (!todo) return res.status(404).json({ error: '待办不存在' });
      if (todo.user_id !== req.user.id) return res.status(403).json({ error: '只能操作自己的待办' });

      const b = req.body || {};
      const sets = [];
      const params = [];

      if (b.title !== undefined) {
        const title = String(b.title).trim();
        if (todo.activity_id && title !== todo.title) return res.status(400).json({ error: '学院活动标题不可修改' });
        if (!title || title.length > 60) return res.status(400).json({ error: '名称需为 1–60 字' });
        sets.push('title = ?'); params.push(title);
      }
      if (b.note !== undefined) {
        sets.push('note = ?'); params.push(String(b.note).trim().slice(0, 1000));
      }
      // date_tag 与 due_date 互相牵制，两个字段必须合并成一次 SET，否则 PG 会报
      // 「multiple assignments to same column」。先算最终值，再统一入列。
      let nextDateTag;
      if (b.date_tag !== undefined) {
        if (!DATE_TAGS.includes(b.date_tag)) return res.status(400).json({ error: 'date_tag 需为 anytime/today/date' });
        nextDateTag = b.date_tag;
      }
      let nextDueDate;
      if (b.due_date !== undefined) {
        if (b.due_date === null || b.due_date === '') {
          nextDueDate = null;
        } else {
          if (!isValidDate(b.due_date)) return res.status(400).json({ error: 'due_date 需为 YYYY-MM-DD' });
          nextDueDate = b.due_date;
          // 有具体日期时把 date_tag 兜底成 date
          nextDateTag = 'date';
        }
      }
      if (nextDateTag !== undefined) {
        sets.push('date_tag = ?'); params.push(nextDateTag);
        // 切到非 date 且本次没显式给 due_date 时清掉 due_date
        if (nextDateTag !== 'date' && nextDueDate === undefined) {
          sets.push('due_date = ?'); params.push(null);
        }
      }
      if (nextDueDate !== undefined) {
        sets.push('due_date = ?'); params.push(nextDueDate);
      }
      if (b.estimated_minutes !== undefined) {
        const est = Number(b.estimated_minutes);
        if (!Number.isInteger(est) || est < 1 || est > 1440) return res.status(400).json({ error: '预计时长需为 1–1440 分钟' });
        sets.push('estimated_minutes = ?'); params.push(est);
      }
      if (b.big_goal_id !== undefined) {
        if (b.big_goal_id === null || b.big_goal_id === '') {
          sets.push('big_goal_id = ?'); params.push(null);
        } else {
          const bg = await db.get('SELECT id FROM big_goals WHERE id = ? AND owner_id = ?', [Number(b.big_goal_id), req.user.id]);
          if (!bg) return res.status(400).json({ error: 'big_goal_id 不存在或不属于你' });
          sets.push('big_goal_id = ?'); params.push(bg.id);
        }
      }
      if (b.done !== undefined) {
        const done = b.done ? 1 : 0;
        sets.push('done = ?'); params.push(done);
        sets.push('done_at = ?'); params.push(done ? nowIso() : null);
      }

      if (!sets.length) return res.status(400).json({ error: '没有可更新的字段' });
      sets.push('updated_at = ?'); params.push(nowIso());
      params.push(id);
      await db.run(`UPDATE todos SET ${sets.join(', ')} WHERE id = ?`, params);
      const row = await db.get('SELECT * FROM todos WHERE id = ?', [id]);
      res.json({ todo: todoRow(row) });
    } catch (e) { next(e); }
  });

  // 软删除
  r.delete('/todos/:id', mw.requireUser, async (req, res, next) => {
    try {
      const id = Number(req.params.id) || 0;
      const todo = await db.get('SELECT * FROM todos WHERE id = ? AND deleted_at IS NULL', [id]);
      if (!todo) return res.status(404).json({ error: '待办不存在' });
      if (todo.user_id !== req.user.id) return res.status(403).json({ error: '只能操作自己的待办' });
      await db.run('UPDATE todos SET deleted_at = ?, updated_at = ? WHERE id = ?', [nowIso(), nowIso(), id]);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  return r;
};
