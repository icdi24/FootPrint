const { tx } = require('../db');
const { ensureSession } = require('./session');
const { abortTurn } = require('./turn-cancel');

const { readDeletionJournal, withDeletionJournal } = require('../deletion-journal');

async function applyHistoryDeletion(c, entry) {
  require('../write-guard').assertWriteAllowed();
  const user = await c.get('SELECT created_at FROM users WHERE id=?', [entry.userId]);
  if (!user || user.created_at !== entry.userCreatedAt) return;
  await c.get('SELECT pg_advisory_xact_lock(7392, ?)', [entry.userId]);
  await c.get('SELECT pg_advisory_xact_lock(7394, ?)', [entry.userId]);
  const session = await c.get('SELECT generation FROM zoowy_sessions WHERE id=? AND user_id=? FOR UPDATE', [entry.sessionId, entry.userId]);
  if (!session || session.generation >= entry.generation) return;
  await c.run('DELETE FROM zoowy_messages WHERE user_id=? AND session_id=? AND id<=?', [entry.userId, entry.sessionId, entry.throughMessageId]);
  await c.run('DELETE FROM zoowy_compactions WHERE user_id=? AND session_id=?', [entry.userId, entry.sessionId]);
  await c.run("UPDATE zoowy_offers SET payload='{}',result=NULL WHERE user_id=? AND session_id=? AND created_at<=?", [entry.userId, entry.sessionId, entry.clearedAt]);
  await c.run(`UPDATE zoowy_turns SET input='{}',result=NULL,report='{}',cleared=TRUE,
    state=CASE WHEN state IN ('running','cancelling') THEN 'cancelled' ELSE state END,finished_at=COALESCE(finished_at,NOW())
    WHERE user_id=? AND started_at<=?`, [entry.userId, entry.clearedAt]);
  await c.run("DELETE FROM planning_drafts WHERE owner_id=? AND status!='applied'", [entry.userId]);
  await c.run('UPDATE zoowy_sessions SET generation=?,updated_at=? WHERE id=? AND user_id=?',
    [entry.generation, entry.clearedAt, entry.sessionId, entry.userId]);
}

async function reapplyHistoryDeletions(db, dataDir) {
  return withDeletionJournal(dataDir, async (journal) => {
    await tx(db, async (c) => {
      for (const entry of journal.entries) { journal.assertCurrent(); await applyHistoryDeletion(c, entry); }
      journal.assertCurrent();
    }, { timeoutMs: 30000 });
  });
}

async function clearHistory(db, userId, dataDir) {
  return withDeletionJournal(dataDir, async (journal) => {
  const session = await ensureSession(db, userId);
  const result = await tx(db, async (c) => {
    await c.get('SELECT pg_advisory_xact_lock(7392, ?)', [userId]);
    await c.get('SELECT pg_advisory_xact_lock(7394, ?)', [userId]);
    const current = await c.get('SELECT generation FROM zoowy_sessions WHERE id=? AND user_id=? FOR UPDATE', [session.id, userId]);
    const user = await c.get('SELECT created_at FROM users WHERE id=?', [userId]);
    if (journal.entries.some(entry => entry.userId === userId && entry.userCreatedAt === user.created_at
      && entry.sessionId === session.id && entry.generation > current.generation)) {
      throw new Error('Unresolved privacy journal intent; reconcile before clearing history again');
    }
    const edge = await c.get('SELECT COALESCE(MAX(id),0) AS id FROM zoowy_messages WHERE user_id=? AND session_id=?', [userId, session.id]);
    const active = await c.all("SELECT request_id FROM zoowy_turns WHERE user_id=? AND state IN ('running','cancelling')", [userId]);
    const entry = { userId, sessionId: session.id, generation: current.generation + 1,
      throughMessageId: Number(edge.id), userCreatedAt: user.created_at, clearedAt: new Date().toISOString() };
    // Durable intent survives restoring an older DB. It contains no chat text.
    journal.append(entry);
    await applyHistoryDeletion(c, entry);
    return { cleared: true, generation: entry.generation, active };
  }, { timeoutMs: 30000 });
  for (const item of result.active) abortTurn(userId, item.request_id);
  return { cleared: true, generation: result.generation };
  });
}

module.exports = { readDeletionJournal, applyHistoryDeletion, reapplyHistoryDeletions, clearHistory };
