const { localMinute, todoDeadline } = require('./schedule-planner');
const { nowIso, isoToDateStr } = require('./tz');
const { withScheduleLock, scheduleError } = require('./schedule-lock');

const MINUTE = 60000;
const SNOOZE_MINUTES = [15, 60, 1440];

async function enabledFor(c, userId) {
  return Boolean((await c.get('SELECT enabled FROM schedule_reminder_settings WHERE user_id = ?', [userId]))?.enabled);
}

function occurrenceKey({ source_type, source_id, due_at, overdue_at }) {
  return [source_type, source_id, new Date(due_at).toISOString(), new Date(overdue_at).toISOString()].join('/');
}

async function dueOccurrences(c, userId, now) {
  const date = isoToDateStr(now);
  const todos = await c.all(
    `SELECT * FROM todos WHERE user_id = ? AND deleted_at IS NULL AND done = 0
       AND (date_tag = 'today' OR due_date IS NOT NULL)
       AND (schedule_deferred_until IS NULL OR schedule_deferred_until <= ?)`, [userId, date]
  );
  const blocks = await c.all(
    `SELECT sb.* FROM schedule_blocks sb WHERE sb.user_id = ? AND sb.deleted_at IS NULL
       AND sb.remind = 1 AND sb.done = 0 AND sb.block_date <= ?
       AND (sb.source_type <> 'todo' OR EXISTS (
         SELECT 1 FROM todos t WHERE t.id = sb.source_id AND t.user_id = sb.user_id
         AND t.deleted_at IS NULL AND t.done = 0
         AND (t.schedule_deferred_until IS NULL OR t.schedule_deferred_until <= ?)
       ))`, [userId, date, date]
  );
  const occurrences = new Map();
  function add(type, item, start, durationMinutes) {
    if (!Number.isFinite(start) || start > Date.parse(now)) return;
    const entry = {
      source_type: type, source_id: item.id, title: item.title,
      due_at: new Date(start).toISOString(), overdue_at: new Date(start + durationMinutes * MINUTE).toISOString(),
    };
    occurrences.set(occurrenceKey(entry), entry);
  }
  for (const todo of todos) add('todo', todo, localMinute(todoDeadline(todo)) * MINUTE, 1440);
  for (const block of blocks) {
    add('block', block, localMinute(block.block_date, block.start_min) * MINUTE, block.duration_min);
  }
  return occurrences;
}

async function materialize(c, userId, occurrences) {
  if (!occurrences.size) return;
  await c.run(
    `INSERT INTO schedule_reminders (user_id, source_type, source_id, due_at, overdue_at)
       SELECT ?, source_type, source_id, due_at, overdue_at FROM jsonb_to_recordset(?::jsonb)
         AS o(source_type TEXT, source_id INTEGER, due_at TIMESTAMPTZ, overdue_at TIMESTAMPTZ)
       ON CONFLICT (user_id, source_type, source_id, due_at, overdue_at) DO UPDATE
         SET cancelled_at = NULL, cancellation_reason = NULL, revision = schedule_reminders.revision + 1
         WHERE schedule_reminders.cancelled_at IS NOT NULL AND schedule_reminders.cancellation_reason = 'schedule' `,
    [userId, JSON.stringify([...occurrences.values()])]
  );
}

async function getReminders(c, userId) {
  if (!await enabledFor(c, userId)) return { enabled: false, reminders: [], snoozed: [] };
  const now = nowIso();
  const occurrences = await dueOccurrences(c, userId, now);
  // First visit can recover due occurrences even if the background sweep has not finished.
  await materialize(c, userId, occurrences);
  const rows = await c.all(
    `SELECT * FROM schedule_reminders WHERE user_id = ? AND cancelled_at IS NULL AND due_at <= ?
       ORDER BY due_at DESC, id DESC`, [userId, now]
  );
  const instant = new Date(now);
  const active = rows.filter((row) => occurrences.has(occurrenceKey(row))).map((row) => ({
    id: row.id, revision: row.revision, title: occurrences.get(occurrenceKey(row)).title,
    source: row.source_type, dueAt: row.due_at, overdue: row.overdue_at <= instant,
    snoozedUntil: row.snoozed_until > instant ? row.snoozed_until : null,
  }));
  return {
    enabled: true,
    reminders: active.filter((item) => !item.snoozedUntil),
    snoozed: active.filter((item) => item.snoozedUntil),
  };
}

async function setReminders(c, userId, enabled) {
  if (typeof enabled !== 'boolean') throw scheduleError(400, '提醒开关格式有误');
  await c.run(
    `INSERT INTO schedule_reminder_settings (user_id, enabled) VALUES (?, ?)
       ON CONFLICT (user_id) DO UPDATE SET enabled = EXCLUDED.enabled`, [userId, enabled]
  );
  return getReminders(c, userId);
}

async function updateReminder(c, userId, id, { action, minutes, revision } = {}) {
  if (!Number.isInteger(id) || id < 1 || id > 2147483647 ||
      !Number.isInteger(revision) || revision < 0 || revision > 2147483647 ||
      (action !== 'cancel' && !(action === 'snooze' && SNOOZE_MINUTES.includes(minutes)))) {
    throw scheduleError(400, '提醒操作无效');
  }
  const now = nowIso();
  const row = await c.get(
    'SELECT * FROM schedule_reminders WHERE user_id = ? AND id = ? AND cancelled_at IS NULL', [userId, id]
  );
  if (!row) throw scheduleError(404, '提醒已取消或不存在');
  if (row.revision !== revision || !await enabledFor(c, userId) ||
      !(await dueOccurrences(c, userId, now)).has(occurrenceKey(row))) {
    throw scheduleError(409, '提醒已变化，请刷新');
  }
  if (action === 'cancel') {
    await c.run("UPDATE schedule_reminders SET cancelled_at = ?, cancellation_reason = 'user', revision = revision + 1 WHERE id = ?", [now, id]);
  } else {
    const until = new Date(Date.parse(now) + minutes * MINUTE).toISOString();
    await c.run('UPDATE schedule_reminders SET snoozed_until = ?, revision = revision + 1 WHERE id = ?', [until, id]);
  }
  return getReminders(c, userId);
}

function startScheduleReminders(db, log) {
  let running = false;
  async function sweep() {
    if (running) return;
    running = true;
    try {
      const users = await db.all('SELECT user_id FROM schedule_reminder_settings WHERE enabled = TRUE ORDER BY user_id');
      for (const { user_id: userId } of users) {
        if (require('./lifecycle').lifecycle.state !== 'RUNNING') break;
        try {
          await withScheduleLock(db, userId, async (c) => {
            if (await enabledFor(c, userId)) await materialize(c, userId, await dueOccurrences(c, userId, nowIso()));
          });
        } catch (error) {
          log.log('schedule_reminder_error', `user ${userId}: ${error.code || error.name}`);
        }
      }
    } catch (error) {
      log.log('schedule_reminder_error', error.code || error.name);
    } finally {
      running = false;
    }
  }
  return require('./lifecycle').lifecycle.schedule('reminders', sweep, MINUTE);
}

module.exports = { getReminders, setReminders, updateReminder, startScheduleReminders };
