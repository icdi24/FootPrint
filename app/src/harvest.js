// 今日收成：时段结束判定、完成/退回/撤销的语义与事务都在这里。
// 只改 schedule_blocks 的完成/退回态与 todo 完成态，不碰积分、打卡、验收与主线进度。
const { nowIso, todayStr, addDaysStr } = require('./tz');
const { localMinute } = require('./schedule-planner');
const { scheduleError } = require('./schedule-lock');
const { buildPool } = require('./routes/schedule');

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
    `UPDATE schedule_reminders SET cancelled_at = ?, cancellation_reason = 'harvest', revision = revision + 1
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
  let activityId = null;
  let title = row.title;
  let remainingMinutes = 0;
  if (row.source_type === 'todo' && row.source_id != null) {
    const todo = await c.get('SELECT id, done, due_date, estimated_minutes, activity_id, title FROM todos WHERE id = ? AND user_id = ?', [row.source_id, userId]);
    activityId = todo?.activity_id ?? null;
    if (activityId) title = todo.title;
    const stats = await c.get(
      `SELECT COALESCE(SUM(duration_min),0)::integer AS scheduled, COUNT(*)::integer AS cnt
         FROM schedule_blocks WHERE user_id = ? AND source_type = 'todo' AND source_id = ? AND deleted_at IS NULL`,
      [userId, row.source_id]
    );
    sourceDone = !!(todo && Number(todo.done));
    const est = Number(todo && todo.estimated_minutes) || 30;
    remainingMinutes = Math.max(0, est - Number(stats.scheduled));
    wholeAllowed = !sourceDone && Number(stats.cnt) === 1 && Number(stats.scheduled) >= est;
    action = wholeAllowed ? '完成待办' : '完成本段';
    sourceOverdue = !!(todo && todo.due_date && todo.due_date < date);
  } else if (row.source_type === 'daily' || row.source_type === 'mini') {
    const goal = await c.get('SELECT end_date, duration_min, est_total_min FROM goals WHERE id = ? AND owner_id = ?', [row.source_id, userId]);
    sourceOverdue = !!(goal && goal.end_date && goal.end_date < date);
    const est = Number(goal && (row.source_type === 'mini' ? goal.est_total_min : goal.duration_min)) || (row.source_type === 'mini' ? 60 : 30);
    const sched = await c.get(
      `SELECT COALESCE(SUM(duration_min),0)::integer AS scheduled FROM schedule_blocks
        WHERE user_id = ? AND source_type = ? AND source_id = ? AND deleted_at IS NULL AND block_date = ?`,
      [userId, row.source_type, row.source_id, date]
    );
    remainingMinutes = Math.max(0, est - Number(sched.scheduled));
    action = '完成本次';
  } else if (row.source_type === 'big') {
    // 大目标本身没有 planned_date；逾期取计划链里子目标已过的计划日。
    const plan = await c.get(
      `SELECT planned_date FROM goals
        WHERE big_goal_id = ? AND owner_id = ? AND planned_date IS NOT NULL
        ORDER BY planned_date LIMIT 1`, [row.source_id, userId]
    );
    sourceOverdue = !!(plan && plan.planned_date < date);
    const sched = await c.get(
      `SELECT COALESCE(SUM(duration_min),0)::integer AS scheduled FROM schedule_blocks
        WHERE user_id = ? AND source_type = 'big' AND source_id = ? AND deleted_at IS NULL AND block_date = ?`,
      [userId, row.source_id, date]
    );
    remainingMinutes = Math.max(0, 60 - Number(sched.scheduled));
    action = '完成本次';
  }
  return {
    id: Number(row.id), date: row.block_date, startMin: Number(row.start_min),
    durationMin: Number(row.duration_min), endMin: Number(row.start_min) + Number(row.duration_min),
    time: `${fmt(row.start_min)}–${fmt(Number(row.start_min) + Number(row.duration_min))}`,
    sourceType: row.source_type, sourceId: row.source_id != null ? Number(row.source_id) : null,
    title, activityId, note: row.note || '', done: !!Number(row.done),
    revision: Number(row.revision) || 0, remind: !!Number(row.remind),
    tone: tone.color, label: activityId ? '学院活动' : tone.label,
    ...(activityId ? { hint: '日程完成不计分，仍需在「学院活动」提交打卡。' } : {}),
    pastEnd, sourceOverdue, sourceDone, action, wholeAllowed, remainingMinutes,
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
  // 退回历史是全集；面板「退回后仍待排」只列仍真实在本人手牌池里的来源，按来源去重。
  const pool = await buildPool(c, userId, date);
  const poolKeys = new Set(pool.map((p) => `${p.sourceType}:${p.id}`));
  const seen = new Set();
  const returnedInPool = [];
  for (const item of returnedItems) {
    if (item.sourceId == null) continue;
    const key = `${item.sourceType}:${item.sourceId}`;
    if (!poolKeys.has(key) || seen.has(key)) continue;
    seen.add(key);
    const activeRow = await c.get(
      `SELECT id FROM schedule_blocks
        WHERE user_id = ? AND source_type = ? AND source_id = ? AND deleted_at IS NULL LIMIT 1`,
      [userId, item.sourceType, item.sourceId]
    );
    returnedInPool.push({ ...item, rescheduled: !!activeRow });
  }
  // 退回历史仍是全集；只剔除已作为「仍待排」卡片展示的那一条，旧的同源记录保留可查。
  const shownIds = new Set(returnedInPool.map((x) => x.id));
  const returnedHistory = [];
  for (const item of returnedItems) {
    if (shownIds.has(item.id)) continue;
    let historyState = 'returned';
    if (item.sourceId != null) {
      let state = null;
      if (item.sourceType === 'todo') {
        const todo = await c.get('SELECT done FROM todos WHERE id = ? AND user_id = ?', [item.sourceId, userId]);
        if (todo && Number(todo.done)) state = 'completed';
      } else if (['daily', 'mini'].includes(item.sourceType)) {
        const goal = await c.get('SELECT status FROM goals WHERE id = ? AND owner_id = ?', [item.sourceId, userId]);
        if (goal) {
          if (goal.status === 'achieved') state = 'completed';
          else if (goal.status === 'abandoned') state = 'abandoned';
          else if (goal.status === 'archived') state = 'archived';
        }
      } else if (item.sourceType === 'big') {
        const big = await c.get('SELECT status FROM big_goals WHERE id = ? AND owner_id = ?', [item.sourceId, userId]);
        if (big) {
          if (big.status === 'done') state = 'completed';
          else if (big.status === 'abandoned') state = 'abandoned';
          else if (big.status === 'archived') state = 'archived';
        }
      }
      if (state) historyState = state;
      else {
        const activeRow = await c.get(
          `SELECT id FROM schedule_blocks
            WHERE user_id = ? AND source_type = ? AND source_id = ? AND deleted_at IS NULL LIMIT 1`,
          [userId, item.sourceType, item.sourceId]
        );
        if (activeRow) historyState = 'rescheduled';
      }
    }
    returnedHistory.push({ ...item, historyState });
  }
  const onDate = items.filter((x) => x.date === date);
  const pending = onDate.filter((x) => !x.done && x.pastEnd);
  const doneItems = onDate.filter((x) => x.done);
  const others = onDate.filter((x) => !x.done && !x.pastEnd);
  const yesterdayPending = items.filter((x) => x.date === yesterday && !x.done && x.pastEnd);
  return {
    date, isToday: date === todayStr(), yesterday,
    stats: { done: doneItems.length, total: onDate.length, pending: pending.length, yesterdayPending: yesterdayPending.length },
    pending, others, done: doneItems, yesterdayPending,
    returned: returnedItems, returnedInPool, returnedHistory,
  };
}

async function owned(c, userId, blockId, revision) {
  const id = Number(blockId);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw scheduleError(404, '时间块不存在');
  const row = await c.get(
    'SELECT * FROM schedule_blocks WHERE user_id = ? AND id = ? AND deleted_at IS NULL', [userId, id]
  );
  if (!row) throw scheduleError(404, '时间块不存在');
  if (!Number.isInteger(revision) || revision < 0 || revision !== Number(row.revision)) {
    throw scheduleError(409, '该日程已被更新，请刷新后重试');
  }
  return row;
}

async function complete(c, userId, payload) {
  const b = payload || {};
  const block = await owned(c, userId, b.blockId, b.revision);
  // e937：已完成段不得再次完成（防重复提交与状态机反转；撤销走令牌链路）。
  if (Number(block.done)) throw scheduleError(409, '该时段已完成');
  const mode = b.mode === 'whole' ? 'whole' : 'segment';
  const now = nowIso();
  const before = { block: snap(block), segments: [snap(block)], todo: null, cancelled: [] };
  let todoSnapshot = null;
  let rows = [block];
  if (mode === 'whole' && block.source_type === 'todo' && block.source_id != null) {
    const todo = await c.get('SELECT * FROM todos WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [block.source_id, userId]);
    if (!todo || Number(todo.done)) throw scheduleError(409, '源待办已变化，请刷新后重试');
    // 明确完成整项：同步源待办与它自己的全部分段，不碰其他任务。
    rows = await c.all(
      `SELECT * FROM schedule_blocks WHERE user_id = ? AND source_type = 'todo' AND source_id = ? AND deleted_at IS NULL ORDER BY id`,
      [userId, block.source_id]
    );
    if (!rows.length) throw scheduleError(409, '没有可完成的时段，请刷新后重试');
    before.segments = rows.map(snap);
    todoSnapshot = { id: Number(todo.id), done: Number(todo.done) || 0, done_at: todo.done_at || null, revision: Number(todo.revision) || 0 };
    before.todo = todoSnapshot;
  }
  const reminders = [];
  for (const row of rows) reminders.push(...await activeReminders(c, userId, row.id));
  before.cancelled = reminders.map((r) => ({ id: Number(r.id), cancelledAt: null }));
  const afterSegments = [];
  let updated = null;
  for (const row of rows) {
    const u = await c.get(
      'UPDATE schedule_blocks SET done = 1, legacy_completed_at = NULL, legacy_completed_revision = NULL, updated_at = ?, revision = revision + 1 WHERE user_id = ? AND id = ? RETURNING *',
      [now, userId, row.id]
    );
    afterSegments.push(snap(u));
    if (Number(row.id) === Number(block.id)) updated = u;
    await cancelReminders(c, userId, row.id, now);
  }
  if (todoSnapshot) {
    await c.run('UPDATE todos SET done = 1, done_at = ?, updated_at = ? WHERE user_id = ? AND id = ?',
      [now, now, userId, todoSnapshot.id]);
  }
  const after = {
    block: snap(updated), segments: afterSegments,
    todo: todoSnapshot ? { ...todoSnapshot, done: 1, done_at: now } : null,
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
  // Preserve pre-existing siblings; later arrangements must not be mistaken for them.
  before.siblings = (await c.all(
    `SELECT id, revision FROM schedule_blocks WHERE user_id = ? AND source_type = ?
       AND source_id IS NOT DISTINCT FROM ? AND deleted_at IS NULL AND id <> ?`,
    [userId, block.source_type, block.source_id, block.id])).map((row) => ({ id: Number(row.id), revision: Number(row.revision) }));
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
  const afterSegments = after.segments || [after.block];
  const beforeSegments = before.segments || [before.block];
  for (let i = 0; i < afterSegments.length; i++) {
    const cur = await c.get('SELECT * FROM schedule_blocks WHERE user_id = ? AND id = ?', [userId, afterSegments[i].id]);
    if (!cur || snap(cur).done !== afterSegments[i].done ||
        snap(cur).deleted_at !== afterSegments[i].deleted_at ||
        snap(cur).returned_at !== afterSegments[i].returned_at ||
        snap(cur).revision !== afterSegments[i].revision) {
      throw scheduleError(409, '日程已被修改，无法安全撤销');
    }
  }
  const current = await c.get('SELECT * FROM schedule_blocks WHERE user_id = ? AND id = ?', [userId, blockId]);
  if (current && after.block.deleted_at) {
    const active = await c.all(
      `SELECT * FROM schedule_blocks WHERE user_id = ? AND deleted_at IS NULL AND id <> ?`, [userId, blockId]);
    const start = localMinute(current.block_date, current.start_min);
    const end = start + current.duration_min;
    const overlap = active.some((row) => {
      const other = localMinute(row.block_date, row.start_min);
      return start < other + row.duration_min && other < end;
    });
    if (overlap) throw scheduleError(409, '原时段已有新安排，无法安全撤销');

    const known = new Map((before.siblings || []).map((row) => [row.id, row.revision]));
    const dup = active.some((row) => row.source_type === current.source_type &&
      current.source_id !== null && row.source_id === current.source_id &&
      known.get(Number(row.id)) !== Number(row.revision));
    if (dup) throw scheduleError(409, '该来源已有新安排，无法安全撤销');
    if (current.source_type === 'todo') {
      const todo = await c.get('SELECT * FROM todos WHERE user_id = ? AND id = ?', [userId, current.source_id]);
      const siblings = active.filter((row) => row.source_type === 'todo' && row.source_id === current.source_id);
      const minutes = siblings.reduce((sum, row) => sum + row.duration_min, 0);
      if (!todo || todo.deleted_at || todo.done || (siblings.length &&
          minutes + current.duration_min > Number(todo.estimated_minutes ?? 30))) {
        throw scheduleError(409, '待办状态或剩余时长已变化，无法安全撤销');
      }
    }
  }
  const now = nowIso();
  let restored = null;
  for (let i = 0; i < afterSegments.length; i++) {
    const seg = beforeSegments[i];
    const u = await c.get(
      `UPDATE schedule_blocks SET done = ?, deleted_at = ?, returned_at = ?, legacy_completed_at = NULL, legacy_completed_revision = NULL, updated_at = ?, revision = revision + 1
        WHERE user_id = ? AND id = ? RETURNING *`,
      [seg.done || 0, seg.deleted_at || null, seg.returned_at || null, now, userId, seg.id]
    );
    if (Number(seg.id) === blockId) restored = u;
  }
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
      `UPDATE schedule_reminders SET cancelled_at = NULL, cancellation_reason = NULL, revision = revision + 1
        WHERE user_id = ? AND id = ? AND source_type = 'block' AND cancelled_at = ?`,
      [userId, entry.id, entry.cancelledAt]
    );
  }
  await c.run('UPDATE harvest_actions SET undone_at = ? WHERE user_id = ? AND id = ?', [now, userId, token]);
  return { data: await list(c, userId, restored.block_date || todayStr()) };
}

module.exports = { list, complete, returnBlock, undo };
