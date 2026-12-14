const { createHash, randomUUID } = require('node:crypto');
const { addDaysStr, isoToDateStr, nowIso } = require('./tz');
const { scheduleError } = require('./schedule-lock');

const MINUTE = 60000;
const MAX_SELECTION = 20;
const PREVIEW_MINUTES = 15;
const OPTION_LABELS = { tonight: '排到今晚', spread: '分到明后天', defer: '暂缓到明天' };

function localMinute(date, minute = 0) {
  return Date.parse(date + 'T00:00:00+08:00') / MINUTE + minute;
}

function todoDeadline(todo) {
  return todo.due_date || (todo.date_tag === 'today' && isoToDateStr(todo.created_at)) || null;
}

function blockSlot(row) {
  return { date: row.block_date, start: row.start_min, minutes: row.duration_min };
}

function interval(slot) {
  const start = localMinute(slot.date, slot.start);
  return { start, end: start + slot.minutes };
}

function overlaps(a, b) {
  return a.start < b.end && b.start < a.end;
}

function fingerprint(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function rowFingerprint(row) {
  // JSONB sorts object keys. Only ordered, meaningful fields are used in receipts.
  return fingerprint(row ? Object.keys(row).sort().map((key) => [key, row[key]]) : null);
}

async function loadContext(c, userId, now, ids = null) {
  const today = isoToDateStr(now);
  const todos = await c.all(
    `SELECT * FROM todos WHERE user_id = ? AND deleted_at IS NULL AND done = 0
       AND (?::integer[] IS NULL OR id = ANY(?::integer[])) ORDER BY id`,
    [userId, ids, ids]
  );
  const blocks = await c.all(
    `SELECT * FROM schedule_blocks WHERE user_id = ? AND deleted_at IS NULL
       AND (block_date BETWEEN ? AND ? OR (source_type = 'todo' AND source_id = ANY(?::integer[])))
       ORDER BY id`,
    [userId, addDaysStr(today, -1), addDaysStr(today, 2), todos.map((todo) => todo.id)]
  );
  return { today, currentMinute: Date.parse(now) / MINUTE, todos, blocks };
}

function candidates(context) {
  const byTodo = new Map();
  for (const block of context.blocks) {
    if (block.source_type !== 'todo') continue;
    const rows = byTodo.get(block.source_id) || [];
    rows.push(block);
    byTodo.set(block.source_id, rows);
  }
  return context.todos.map((todo) => {
    const rows = byTodo.get(todo.id) || [];
    const block = rows[0];
    const dueDate = todoDeadline(todo);
    const reason = rows.length > 1 ? '这条待办有多个时间块，请先在日程表处理'
      : block?.done ? '日程块已完成'
        : block?.fixed ? '已有固定安排'
          : todo.schedule_deferred_until > context.today ? `已暂缓至 ${todo.schedule_deferred_until}` : '';
    return {
      id: todo.id, title: todo.title, minutes: block?.duration_min || Math.max(15, todo.estimated_minutes),
      dueDate, blockId: block?.id ?? null, from: block ? blockSlot(block) : null,
      reason, fixed: !!block?.fixed, adjustable: rows.length === 1 && !block.done,
      blockRevision: block?.revision ?? null,
      overdue: Boolean(dueDate && dueDate < context.today)
        || Boolean(block && interval(blockSlot(block)).end <= context.currentMinute),
    };
  }).sort((a, b) => Number(b.overdue) - Number(a.overdue) ||
    (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || a.id - b.id);
}

function firstSlot(date, start, end, minutes, busy) {
  const boundary = localMinute(date, end);
  let cursor = localMinute(date, start);
  for (const range of busy) {
    if (range.end <= cursor) continue;
    if (cursor + minutes <= range.start) break;
    cursor = range.end;
    if (cursor + minutes > boundary) return null;
  }
  return cursor + minutes <= boundary ? { date, start: cursor - localMinute(date), minutes } : null;
}

function placementOption(key, context, items, windows) {
  // If an item cannot move, keep its original interval occupied and recalculate.
  const pending = [...items];
  const unplaced = [];
  while (pending.length) {
    const moving = new Set(pending.map((item) => item.blockId));
    const busy = context.blocks.filter((block) => !moving.has(block.id))
      .map(blockSlot).map(interval).sort((a, b) => a.start - b.start);
    const allocated = new Map();
    const changes = [];
    let failed;
    for (const item of pending) {
      const order = [...windows].sort((a, b) => {
        // Fill a window that meets the deadline first, then balance the selected workload.
        const late = (w) => Number(Boolean(item.dueDate && w.date > item.dueDate));
        return late(a) - late(b) || (allocated.get(a.date) || 0) - (allocated.get(b.date) || 0);
      });
      let to;
      for (const { date, start, end } of order) {
        to = firstSlot(date, start, end, item.minutes, busy);
        if (to) break;
      }
      if (!to) {
        failed = item;
        break;
      }
      busy.push(interval(to));
      busy.sort((a, b) => a.start - b.start);
      allocated.set(to.date, (allocated.get(to.date) || 0) + to.minutes);
      if (!item.from || item.from.date !== to.date || item.from.start !== to.start) {
        changes.push({ ...item, to, afterDeadline: Boolean(item.dueDate && to.date > item.dueDate) });
      }
    }
    if (!failed) return { key, label: OPTION_LABELS[key], changes, unplaced };
    unplaced.push({
      id: failed.id, title: failed.title, from: failed.from, reason: `没有连续 ${failed.minutes} 分钟空档，保留原安排`,
    });
    pending.splice(pending.indexOf(failed), 1);
  }
  return { key, label: OPTION_LABELS[key], changes: [], unplaced };
}

function buildOptions(context, items) {
  const tomorrow = addDaysStr(context.today, 1);
  const tonightStart = Math.max(18 * 60, Math.ceil(context.currentMinute) - localMinute(context.today));
  return [
    placementOption('tonight', context, items, [{ date: context.today, start: tonightStart, end: 1440 }]),
    placementOption('spread', context, items, [tomorrow, addDaysStr(tomorrow, 1)]
      .map((date) => ({ date, start: 7 * 60, end: 1440 }))),
    {
      key: 'defer', label: OPTION_LABELS.defer, unplaced: [],
      changes: items.map((item) => ({ ...item, deferredUntil: tomorrow, to: null })),
    },
  ];
}

function publicReceipt(row) {
  return row ? { id: row.id, option: row.selected_option, status: row.undone_at ? 'undone' : 'applied' } : null;
}

async function getPlanner(c, userId) {
  const context = await loadContext(c, userId, nowIso());
  const latest = await c.get(
    `SELECT id, selected_option, undone_at FROM schedule_proposals
       WHERE user_id = ? AND applied_at IS NOT NULL AND undone_at IS NULL
       ORDER BY applied_at DESC, id DESC LIMIT 1`, [userId]
  );
  const blocks = context.blocks
    .filter((block) => !block.done && block.block_date >= context.today && block.block_date <= addDaysStr(context.today, 2))
    .map((block) => ({
      id: block.id, title: block.title, slot: blockSlot(block), remind: !!Number(block.remind), revision: block.revision,
    }))
    .sort((a, b) => a.slot.date.localeCompare(b.slot.date) || a.slot.start - b.slot.start || a.id - b.id);
  return {
    items: candidates(context), blocks, latest: publicReceipt(latest), today: context.today, maxSelection: MAX_SELECTION,
  };
}

async function preview(c, userId, ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_SELECTION ||
      ids.some((id) => !Number.isInteger(id) || id < 1 || id > 2147483647) || new Set(ids).size !== ids.length) {
    throw scheduleError(400, `请选择 1–${MAX_SELECTION} 条自己的待办`);
  }
  const now = nowIso();
  const context = await loadContext(c, userId, now, ids);
  const items = candidates(context);
  if (items.length !== ids.length || items.some((item) => item.reason)) {
    throw scheduleError(409, '部分待办已发生变化，请刷新后重新选择');
  }
  const id = randomUUID();
  const expiresAt = new Date(Date.parse(now) + PREVIEW_MINUTES * MINUTE).toISOString();
  const options = buildOptions(context, items);
  await c.run(
    `INSERT INTO schedule_proposals (id, user_id, snapshot, options, expires_at)
       VALUES (?, ?, ?, ?::jsonb, ?)`,
    [id, userId, fingerprint([context.today, context.todos, context.blocks]), JSON.stringify({ ids, options }), expiresAt]
  );
  return { id, expiresAt, options };
}

async function loadProposal(c, userId, id) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw scheduleError(404, '排程方案不存在');
  const row = await c.get('SELECT * FROM schedule_proposals WHERE user_id = ? AND id = ?', [userId, id]);
  if (!row) throw scheduleError(404, '排程方案不存在');
  return row;
}

async function confirm(c, userId, id, key) {
  const row = await loadProposal(c, userId, id);
  if (row.applied_at) {
    if (row.selected_option !== key || row.undone_at) throw scheduleError(409, '这份方案已经处理，请重新生成预览');
    return publicReceipt(row);
  }
  const option = row.options.options.find((entry) => entry.key === key);
  if (!option?.changes.length) throw scheduleError(400, '请选择有变更的方案');
  const now = nowIso();
  if (Date.parse(row.expires_at) <= Date.parse(now)) throw scheduleError(409, '预览已过期，请重新生成');
  const context = await loadContext(c, userId, now, row.options.ids);
  if (fingerprint([context.today, context.todos, context.blocks]) !== row.snapshot ||
      option.changes.some((item) => item.to && interval(item.to).start < context.currentMinute)) {
    throw scheduleError(409, '日程或可用时间已变化，请重新生成预览');
  }
  const receipt = [];
  for (const item of option.changes) {
    const todo = context.todos.find((entry) => entry.id === item.id);
    const before = context.blocks.find((entry) => entry.id === item.blockId) || null;
    let block = before;
    if (item.to && before) {
      block = await c.get(
        `UPDATE schedule_blocks SET block_date = ?, start_min = ?, updated_at = ?, revision = revision + 1
           WHERE user_id = ? AND id = ? RETURNING *`, [item.to.date, item.to.start, now, userId, before.id]
      );
    } else if (item.to) {
      block = await c.get(
        `INSERT INTO schedule_blocks (user_id, block_date, start_min, duration_min, source_type, source_id, title,
                                      fixed, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'todo', ?, ?, FALSE, ?, ?) RETURNING *`,
        [userId, item.to.date, item.to.start, item.to.minutes, todo.id, todo.title, now, now]
      );
    } else if (before) {
      block = await c.get(
        `UPDATE schedule_blocks SET deleted_at = ?, updated_at = ?, revision = revision + 1
           WHERE user_id = ? AND id = ? RETURNING *`, [now, now, userId, before.id]
      );
    }
    const afterTodo = await c.get(
      'UPDATE todos SET schedule_deferred_until = ?, updated_at = ? WHERE user_id = ? AND id = ? RETURNING *',
      [item.deferredUntil || null, now, userId, todo.id]
    );
    receipt.push({
      todoId: todo.id, deferredUntil: todo.schedule_deferred_until, todoHash: rowFingerprint(afterTodo),
      blockId: block?.id, blockHash: rowFingerprint(block), from: before ? blockSlot(before) : null,
    });
  }
  await c.run(
    'UPDATE schedule_proposals SET selected_option = ?, receipt = ?::jsonb, applied_at = ? WHERE id = ?',
    [key, JSON.stringify(receipt), now, row.id]
  );
  return publicReceipt({ id: row.id, selected_option: key });
}

async function undo(c, userId, id) {
  const row = await loadProposal(c, userId, id);
  if (!row.applied_at) throw scheduleError(409, '这份方案尚未应用');
  if (row.undone_at) return publicReceipt(row);
  const changed = scheduleError(409, '待办或时间块已被修改，无法安全撤销');
  const ids = row.receipt.map((item) => item.blockId).filter(Boolean);
  const fallsBack = row.receipt.filter((item) => item.from);
  const restoredDates = fallsBack.map((item) => item.from.date).sort();
  const unaffected = restoredDates.length ? await c.all(
    `SELECT block_date, start_min, duration_min FROM schedule_blocks WHERE user_id = ? AND deleted_at IS NULL
       AND block_date BETWEEN ? AND ? AND NOT (id = ANY(?::integer[]))`,
    [userId, addDaysStr(restoredDates[0], -1), addDaysStr(restoredDates.at(-1), 1), ids]
  ) : [];
  for (const item of row.receipt) {
    const todo = await c.get('SELECT * FROM todos WHERE user_id = ? AND id = ?', [userId, item.todoId]);
    if (rowFingerprint(todo) !== item.todoHash) throw changed;
    if (item.blockId) {
      const block = await c.get('SELECT * FROM schedule_blocks WHERE user_id = ? AND id = ?', [userId, item.blockId]);
      if (rowFingerprint(block) !== item.blockHash) throw changed;
    }
    if (item.from && unaffected.some((block) => overlaps(interval(item.from), interval(blockSlot(block))))) {
      throw scheduleError(409, '原时段已有其它安排，无法安全撤销');
    }
    const duplicate = await c.get(
      `SELECT id FROM schedule_blocks WHERE user_id = ? AND source_type = 'todo' AND source_id = ?
         AND deleted_at IS NULL AND NOT (id = ANY(?::integer[])) LIMIT 1`, [userId, item.todoId, ids]
    );
    if (duplicate) throw changed;
  }
  const now = nowIso();
  for (const item of row.receipt) {
    if (item.from) {
      await c.run(
        `UPDATE schedule_blocks SET block_date = ?, start_min = ?, deleted_at = NULL, updated_at = ?, revision = revision + 1
           WHERE user_id = ? AND id = ?`, [item.from.date, item.from.start, now, userId, item.blockId]
      );
    } else if (item.blockId) {
      await c.run(
        'UPDATE schedule_blocks SET deleted_at = ?, updated_at = ?, revision = revision + 1 WHERE user_id = ? AND id = ?',
        [now, now, userId, item.blockId]
      );
    }
    await c.run(
      'UPDATE todos SET schedule_deferred_until = ?, updated_at = ? WHERE user_id = ? AND id = ?',
      [item.deferredUntil, now, userId, item.todoId]
    );
  }
  await c.run('UPDATE schedule_proposals SET undone_at = ? WHERE id = ?', [now, row.id]);
  return publicReceipt({ ...row, undone_at: now });
}

module.exports = { getPlanner, preview, confirm, undo, localMinute, todoDeadline };
