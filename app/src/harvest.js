// 今日收成：时段结束判定、完成/退回/撤销的语义与事务都在这里。
// 只改 schedule_blocks 的完成/退回态与 todo 完成态，不碰积分、打卡、验收与主线进度。
const { nowIso, todayStr, addDaysStr } = require('./tz');
const { localMinute } = require('./schedule-planner');
const { scheduleError } = require('./schedule-lock');

const MINUTE = 60000;
const TONE = {
  todo: { color: '#864121', label: '自由委托' },
  daily: { color: '#26664c', label: '每日修行' },
  mini: { color: '#8b451f', label: '阶段悬赏' },
  big: { color: '#68417e', label: '长期主线' },
  custom: { color: '#526172', label: '独立日程' },
};

function fmt(min) {
  const v = Math.max(0, Math.min(1440, Math.round(min)));
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
}

function validDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    new Date(s + 'T00:00:00Z').toJSON()?.slice(0, 10) === s;
}

function endedAt(row, now) {
  return localMinute(row.block_date, row.start_min + row.duration_min) <= Date.parse(now) / MINUTE;
}

function snap(row) {
  if (!row) return null;
  return {
    id: row.id, done: Number(row.done) || 0, deleted_at: row.deleted_at || null,
    returned_at: row.returned_at || null, revision: Number(row.revision) || 0,
  };
}

async function activeReminders(c, userId, blockId) {
  return c.all(
    `SELECT id, cancelled_at, revision FROM schedule_reminders
      WHERE user_id = ? AND source_type = 'block' AND source_id = ? AND cancelled_at IS NULL`,
    [userId, blockId]
  );
}

function cancelReminders(c, userId, blockId, now) {
  return c.run(
    `UPDATE schedule_reminders SET cancelled_at = ?, revision = revision + 1
      WHERE user_id = ? AND source_type = 'block' AND source_id = ? AND cancelled_at IS NULL`,
    [now, userId, blockId]
  );
}

async function recordAction(c, userId, blockId, action, before, after) {
  const info = await c.run(
    `INSERT INTO harvest_actions (user_id, block_id, action, before_state, after_state, created_at)
     VALUES (?, ?, ?, ?::jsonb, ?::jsonb, ?) RETURNING id`,
    [userId, blockId, action, JSON.stringify(before), JSON.stringify(after), nowIso()]
  );
  return Number(info.id);
}

async function decorate(c, userId, row, now, date) {
  const tone = TONE[row.source_type] || TONE.custom;
  const pastEnd = endedAt(row, now);
  let sourceOverdue = false;
  let action = '完成本块';
  let wholeAllowed = false;
  let sourceDone = false;
  if (row.source_type === 'todo' && row.source_id != null) {
    const todo = await c.get('SELECT id, done, due_date, estimated_minutes, deleted_at FROM todos WHERE id = ? AND user_id = ?', [row.source_id, userId]);
    const stats = await c.get(
      `SELECT COALESCE(SUM(duration_min),0)::integer AS scheduled, COUNT(*)::integer AS cnt
         FROM schedule_blocks WHERE user_id = ? AND source_type = 'todo' AND source_id = ? AND deleted_at IS NULL`,
      [userId, row.source_id]
    );
    sourceDone = !!(todo && Number(todo.done));
    const est = Number(todo && todo.estimated_minutes) || 30;
    wholeAllowed = !sourceDone && Number(stats.cnt) === 1 && Number(stats.scheduled) >= est;
    action = wholeAllowed ? '完成待办' : '完成本段';
    sourceOverdue = !!(todo && todo.due_date && todo.due_date < date);
  } else if (row.source_type === 'daily' || row.source_type === 'mini') {
    const goal = await c.get('SELECT end_date FROM goals WHERE id = ? AND owner_id = ?', [row.source_id, userId]);
    sourceOverdue = !!(goal && goal.end_date && goal.end_date < date);
    action = '完成本次';
  } else if (row.source_type === 'big') {
    const bg = await c.get('SELECT planned_date FROM big_goals WHERE id = ? AND owner_id = ?', [row.source_id, userId]);
    sourceOverdue = !!(bg && bg.planned_date && bg.planned_date < date);
    action = '完成本次';
  }
  return {
    id: Number(row.id), date: row.block_date, startMin: Number(row.start_min),
    durationMin: Number(row.duration_min), endMin: Number(row.start_min) + Number(row.duration_min),
    time: `${fmt(row.start_min)}–${fmt(Number(row.start_min) + Number(row.duration_min))}`,
    sourceType: row.source_type, sourceId: row.source_id != null ? Number(row.source_id) : null,
    title: row.title, note: row.note || '', done: !!Number(row.done),
    revision: Number(row.revision) || 0, remind: !!Number(row.remind),
    tone: tone.color, label: tone.label,
    pastEnd, sourceOverdue, sourceDone, action, wholeAllowed,
    returnedAt: row.returned_at || null,
    canReturn: ['todo', 'daily', 'mini', 'big'].includes(row.source_type),
  };
}

async function list(c, userId, dateInput) {
  const date = validDate(dateInput) ? dateInput : todayStr();
  const yesterday = addDaysStr(date, -1);
  const now = nowIso();
  const active = await c.all(
    `SELECT * FROM schedule_blocks
      WHERE user_id = ? AND deleted_at IS NULL AND block_date BETWEEN ? AND ?
      ORDER BY block_date, start_min, id`, [userId, yesterday, date]
  );
  const returned = await c.all(
    `SELECT * FROM schedule_blocks
      WHERE user_id = ? AND deleted_at IS NOT NULL AND returned_at IS NOT NULL AND block_date = ?
      ORDER BY returned_at DESC, id DESC`, [userId, date]
  );
  const items = [];
  for (const row of active) items.push(await decorate(c, userId, row, now, date));
  const returnedItems = [];
  for (const row of returned) returnedItems.push(await decorate(c, userId, row, now, date));
  const onDate = items.filter((x) => x.date === date);
  const pending = onDate.filter((x) => !x.done && x.pastEnd);
  const doneItems = onDate.filter((x) => x.done);
  const others = onDate.filter((x) => !x.done && !x.pastEnd);
  const yesterdayPending = items.filter((x) => x.date === yesterday && !x.done && x.pastEnd);
  return {
    date, isToday: date === todayStr(), yesterday,
    stats: { done: doneItems.length, total: onDate.length, pending: pending.length, yesterdayPending: yesterdayPending.length },
    pending, others, done: doneItems, yesterdayPending, returned: returnedItems,
  };
}

async function owned(c, userId, blockId, revision) {
  const id = Number(blockId);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw scheduleError(404, '时间块不存在');
  const row = await c.get(
    'SELECT * FROM schedule_blocks WHERE user_id = ? AND id = ? AND deleted_at IS NULL', [userId, id]
  );
  if (!row) throw scheduleError(404, '时间块不存在');
  if (revision !== undefined && revision !== null && revision !== '' && Number(revision) !== Number(row.revision)) {
    throw scheduleError(409, '该日程已被更新，请刷新后重试');
  }
  return row;
}

async function complete(c, userId, payload) {
  const b = payload || {};
  const block = await owned(c, userId, b.blockId, b.revision);
  const mode = b.mode === 'whole' ? 'whole' : 'segment';
  const now = nowIso();
  const before = { block: snap(block), todo: null, cancelled: [] };
  let todoChanged = false;
  let todoSnapshot = null;
  if (mode === 'whole' && block.source_type === 'todo' && block.source_id != null) {
    const todo = await c.get('SELECT * FROM todos WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [block.source_id, userId]);
    if (!todo || Number(todo.done)) throw scheduleError(409, '源待办已变化，请刷新后重试');
    const stats = await c.get(
      `SELECT COALESCE(SUM(duration_min),0)::integer AS scheduled, COUNT(*)::integer AS cnt
         FROM schedule_blocks WHERE user_id = ? AND source_type = 'todo' AND source_id = ? AND deleted_at IS NULL`,
      [userId, block.source_id]
    );
    const est = Number(todo.estimated_minutes) || 30;
    if (Number(stats.cnt) !== 1 || Number(stats.scheduled) < est) {
      throw scheduleError(409, '这不是覆盖全部时长的单段待办，不能完成整项');
    }
    todoSnapshot = { id: Number(todo.id), done: Number(todo.done) || 0, done_at: todo.done_at || null, revision: Number(todo.revision) || 0 };
    before.todo = todoSnapshot;
  }
  const reminders = await activeReminders(c, userId, block.id);
  before.cancelled = reminders.map((r) => ({ id: Number(r.id), cancelledAt: null }));
  const updated = await c.get(
    'UPDATE schedule_blocks SET done = 1, updated_at = ?, revision = revision + 1 WHERE user_id = ? AND id = ? RETURNING *',
    [now, userId, block.id]
  );
  if (todoSnapshot) {
    await c.run('UPDATE todos SET done = 1, done_at = ?, updated_at = ? WHERE user_id = ? AND id = ?',
      [now, now, userId, todoSnapshot.id]);
    todoChanged = true;
  }
  await cancelReminders(c, userId, block.id, now);
  const after = {
    block: snap(updated), todo: todoChanged ? { ...todoSnapshot, done: 1, done_at: now } : null,
    cancelled: reminders.map((r) => ({ id: Number(r.id), cancelledAt: now })),
  };
  const token = await recordAction(c, userId, block.id, 'complete:' + mode, before, after);
  return { undoToken: token, data: await list(c, userId, updated.block_date) };
}

async function returnBlock(c, userId, payload) {
  const b = payload || {};
  const block = await owned(c, userId, b.blockId, b.revision);
  if (!['todo', 'daily', 'mini', 'big'].includes(block.source_type)) {
    throw scheduleError(400, '独立日程不可退回手牌，请改时或完成本块');
  }
  const now = nowIso();
  const before = { block: snap(block), todo: null, cancelled: [] };
  const reminders = await activeReminders(c, userId, block.id);
  before.cancelled = reminders.map((r) => ({ id: Number(r.id), cancelledAt: null }));
  const updated = await c.get(
    `UPDATE schedule_blocks SET deleted_at = ?, returned_at = ?, updated_at = ?, revision = revision + 1
      WHERE user_id = ? AND id = ? RETURNING *`, [now, now, now, userId, block.id]
  );
  await cancelReminders(c, userId, block.id, now);
  const after = {
    block: snap(updated), todo: null,
    cancelled: reminders.map((r) => ({ id: Number(r.id), cancelledAt: now })),
  };
  const token = await recordAction(c, userId, block.id, 'return', before, after);
  return { undoToken: token, data: await list(c, userId, block.block_date) };
}

async function undo(c, userId, payload) {
  const token = Number(payload && payload.token);
  if (!Number.isInteger(token) || token < 1) throw scheduleError(400, '撤销凭证无效');
  const action = await c.get('SELECT * FROM harvest_actions WHERE user_id = ? AND id = ? AND undone_at IS NULL', [userId, token]);
  if (!action) throw scheduleError(409, '撤销已失效或已使用');
  const before = action.before_state || {};
  const after = action.after_state || {};
  const blockId = Number(action.block_id);
  const current = await c.get('SELECT * FROM schedule_blocks WHERE user_id = ? AND id = ?', [userId, blockId]);
  if (!current || snap(current).done !== snap(after.block).done ||
      snap(current).deleted_at !== snap(after.block).deleted_at ||
      snap(current).returned_at !== snap(after.block).returned_at ||
      snap(current).revision !== snap(after.block).revision) {
    throw scheduleError(409, '日程已被修改，无法安全撤销');
  }
  const now = nowIso();
  const restored = await c.get(
    `UPDATE schedule_blocks SET done = ?, deleted_at = ?, returned_at = ?, updated_at = ?, revision = revision + 1
      WHERE user_id = ? AND id = ? RETURNING *`,
    [before.block.done || 0, before.block.deleted_at || null, before.block.returned_at || null, now, userId, blockId]
  );
  if (before.todo && after.todo) {
    const todo = await c.get('SELECT done, done_at FROM todos WHERE id = ? AND user_id = ?', [before.todo.id, userId]);
    if (!todo || Number(todo.done) !== Number(after.todo.done || 0) || (todo.done_at || null) !== (after.todo.done_at || null)) {
      throw scheduleError(409, '源待办已被修改，无法安全撤销');
    }
    await c.run('UPDATE todos SET done = ?, done_at = ?, updated_at = ? WHERE user_id = ? AND id = ?',
      [before.todo.done || 0, before.todo.done_at || null, now, userId, before.todo.id]);
  }
  const cancelled = after.cancelled || [];
  for (const entry of cancelled) {
    await c.run(
      `UPDATE schedule_reminders SET cancelled_at = NULL, revision = revision + 1
        WHERE user_id = ? AND id = ? AND source_type = 'block' AND cancelled_at = ?`,
      [userId, entry.id, entry.cancelledAt]
    );
  }
  await c.run('UPDATE harvest_actions SET undone_at = ? WHERE user_id = ? AND id = ?', [now, userId, token]);
  return { data: await list(c, userId, restored.block_date || todayStr()) };
}

module.exports = { list, complete, returnBlock, undo };
