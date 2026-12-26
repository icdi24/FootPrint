// 旧端没有会话标识。只有本版本注册且能证明仍在首次配对的账号可以兼容。
// settings 随全库备份恢复。不给存量账号补标，不根据序号水位、时间先后或缺失的历史推断。
const prefix = 'chat_first_pair_v1:';
const key = id => prefix + id;

async function registerChatAccount(c, userId, createdAt) {
  await c.run(
    `INSERT INTO settings(key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = 'closed'`,
    [key(userId), '0:0:' + createdAt]
  );
}

// 在双方成员、建组事件写入的同一事务中消耗注册标记。混跑旧版留下的其它组记录也会禁止兼容。
async function bindFirstChatPair(c, pairId) {
  await c.run(
    `UPDATE settings s SET value = CASE
       WHEN s.value = '0:0:' || u.created_at
         AND NOT EXISTS (
           SELECT 1 FROM pair_events WHERE user_id = u.id AND pair_id > 0 AND pair_id <> m.pair_id
             AND action IN ('pair_approve', 'pair_join', 'create_pair', 'accept', 'unbind', 'seed', 'former_member')
         )
         AND NOT EXISTS (SELECT 1 FROM pair_messages WHERE sender_id = u.id AND pair_id <> m.pair_id)
       THEN concat(m.pair_id, ':', other.user_id, ':', u.created_at)
       ELSE 'closed' END
     FROM pair_members m JOIN users u ON u.id = m.user_id
       JOIN pair_members other ON other.pair_id = m.pair_id AND other.user_id <> m.user_id
     WHERE m.pair_id = ? AND s.key = ? || u.id::text`, [pairId, prefix]
  );
}

async function closeChatCompatibility(c, ids) {
  await c.run("UPDATE settings SET value = 'closed' WHERE key = ANY(?::text[])", [ids.map(key)]);
}

async function legacyChatUsers(c, ids, pairId) {
  const rows = await c.all(
    `SELECT u.id, u.created_at, s.value FROM users u JOIN settings s ON s.key = ? || u.id::text
     WHERE u.id = ANY(?::int[])`, [prefix, ids]
  );
  const allowed = new Set();
  for (const { id, created_at, value } of rows) {
    const other = ids.find(candidate => candidate !== id) ?? 0;
    if (value === `${pairId}:${other}:${created_at}`) allowed.add(id);
  }
  return allowed;
}

module.exports = { registerChatAccount, bindFirstChatPair, closeChatCompatibility, legacyChatUsers };
