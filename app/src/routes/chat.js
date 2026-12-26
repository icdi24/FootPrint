// 搭子私聊路由：消息历史、发送、标记已读。实时送达走 WebSocket（见 ../ws.js）。
const express = require('express');
const { tx } = require('../db');
const { makeMiddleware } = require('../middleware');
const { nowIso } = require('../tz');

const MAX_LEN = 2000;

// 旧服务端会忽略两项。仅有搭档 ID 无法识别同人重配，不能据此放行重配后的旧请求。
function expectedId(input, key) {
  if (!Object.hasOwn(input, key)) return undefined;
  const value = input[key];
  if (typeof value !== 'number' && !(typeof value === 'string' && /^[1-9]\d*$/.test(value))) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

async function conversation(c, userId) {
  // 一次定位双方，按固定顺序锁成员行，直到消息和未读数处理完。解绑 DELETE 同样需要这些行。
  const members = await c.all(
    `SELECT m.pair_id, u.id, u.nickname, u.avatar
     FROM pair_members m JOIN users u ON u.id = m.user_id
     WHERE m.pair_id = (SELECT pair_id FROM pair_members WHERE user_id = ?)
     ORDER BY m.user_id FOR UPDATE OF m`, [userId]
  );
  // 等锁期间成员可能已被删，单人残留不能当作可访问的会话。
  if (members.length !== 2 || !members.some(m => m.id === userId)) return null;
  const { pair_id, id, nickname, avatar } = members.find(m => m.id !== userId);
  return { pairId: pair_id, partner: { id, nickname, avatar } };
}

async function unreadFrom(c, pairId, senderId) {
  const row = await c.get(
    'SELECT COUNT(*)::int AS c FROM pair_messages WHERE pair_id = ? AND sender_id = ? AND read_at IS NULL',
    [pairId, senderId]
  );
  return row.c;
}

// 仅用 migrate-multi 回填或 fp_set_pair_id 触发器实际取值的归属列。
// 例如 verifications 的组号来自提交人，不能用 reviewer_id 反推成员；不解析解绑详情或昵称。
const ownership = {
  owner_id: ['goals', 'wish_items', 'big_goals', 'plan_versions', 'planning_drafts'],
  submitter_id: ['verifications'],
  changed_by: ['wish_history'],
  user_id: ['check_ins', 'point_ledger', 'redemptions', 'uploads', 'usage_daily', 'user_profiles',
    'profile_versions', 'diaries', 'zoowy_sessions', 'zoowy_messages', 'ai_calls', 'user_settings',
    'profile_changes', 'zoowy_compactions', 'zoowy_turns', 'zoowy_offers', 'todos', 'schedule_blocks'],
};
const historicalPairs = Object.entries(ownership).flatMap(([column, tables]) =>
  tables.map(table => `SELECT pair_id FROM ${table} WHERE ${column} = u.id`)
).join(' UNION ALL ');

async function usersWithPriorPair(c, ids, pairId) {
  // 旧版被动解绑可能没有成员事件。只认本人在其它真实组的业务快照，完全无记录时无法追溯。
  const rows = await c.all(
    `SELECT u.id FROM unnest(?::int[]) AS u(id)
     WHERE EXISTS (
       SELECT 1 FROM pair_events WHERE user_id = u.id AND pair_id > 0 AND pair_id <> ?
         AND action IN ('pair_approve', 'pair_join', 'create_pair', 'accept', 'unbind', 'seed', 'former_member')
     ) OR EXISTS (
       SELECT 1 FROM pair_messages WHERE sender_id = u.id AND pair_id <> ?
     ) OR EXISTS (
       SELECT 1 FROM (${historicalPairs}) AS history
       JOIN pairs p ON p.id = history.pair_id WHERE p.id > 0 AND p.id <> ?
     )`, [ids, pairId, pairId, pairId]
  );
  return new Set(rows.map(row => row.id));
}

const changed = { status: 409, body: { code: 'CHAT_PAIR_CHANGED', error: '配对已变更，请刷新页面或升级客户端后重新打开会话' } };

module.exports = function chatRoutes(db) {
  const r = express.Router();
  const mw = makeMiddleware(db);
  const { notifyUser } = require('../ws');

  const toMsg = (m) => ({
    id: m.id,
    senderId: m.sender_id,
    content: m.content,
    createdAt: m.created_at,
    readAt: m.read_at || null,
  });

  function withConversation(action, { snapshot = false, send = false } = {}) {
    return async (req, res, next) => {
      try {
        const input = snapshot ? {} : req.method === 'GET' ? req.query : req.body || {};
        const pair = expectedId(input, 'expectedPairId');
        const partner = expectedId(input, 'expectedPartnerId');
        if (pair === null || partner === null) return res.status(400).json({ error: '会话标识必须为正整数' });

        const result = await tx(db, async c => {
          const chat = await conversation(c, req.user.id);
          if ((pair !== undefined && pair !== chat?.pairId) ||
              (partner !== undefined && partner !== chat?.partner.id)) return changed;
          if (snapshot || (!send && pair !== undefined)) return action(c, chat, req);
          const ids = send && chat ? [req.user.id, chat.partner.id] : [req.user.id];
          const previous = await usersWithPriorPair(c, ids, chat?.pairId ?? 0);
          if (pair === undefined && previous.has(req.user.id)) return changed;
          return action(c, chat, req, previous);
        });
        // tx 成功提交后才推送。始终沿用这次事务确定的收件人，不重新解析配对或重发。
        if (result.delivery) {
          const { pairId, recipient, unread, previous } = result.delivery;
          // 旧窗口不会核对 pairId。按接收账号分别切换事件类型，包含发件人的其它窗口。
          const event = id => ({
            type: previous.has(id) ? 'pair_message' : 'message', pairId, message: result.body.message,
          });
          notifyUser(recipient, { ...event(recipient), unread });
          notifyUser(req.user.id, event(req.user.id));
        }
        res.status(result.status || 200).json(result.body);
      } catch (e) { next(e); }
    };
  }

  r.get('/chat', mw.requireUser, withConversation(async (c, chat) => {
    if (!chat) return { body: { pairId: null, partner: null, unread: 0, messages: [] } };
    const unread = await unreadFrom(c, chat.pairId, chat.partner.id);
    const rows = await c.all('SELECT * FROM pair_messages WHERE pair_id = ? ORDER BY id DESC LIMIT ?', [chat.pairId, 40]);
    return { body: { ...chat, unread, messages: rows.reverse().map(toMsg) } };
  }, { snapshot: true }));

  r.get('/chat/messages', mw.requireUser, withConversation(async (c, chat, req) => {
    if (!chat) return { body: { messages: [] } };
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 40));
    const before = Number(req.query.before) || 0;
    const rows = await c.all(
      'SELECT * FROM pair_messages WHERE pair_id = ? AND id < ? ORDER BY id DESC LIMIT ?',
      [chat.pairId, before, limit]
    );
    return { body: { messages: rows.reverse().map(toMsg) } };
  }));

  r.post('/chat/messages', mw.requireUser, withConversation(async (c, chat, req, previous) => {
    if (!chat) return { status: 400, body: { error: '还没有搭档' } };
    const content = String(req.body?.content || '').trim();
    if (!content) return { status: 400, body: { error: '消息不能为空' } };
    if (content.length > MAX_LEN) return { status: 400, body: { error: `消息最多 ${MAX_LEN} 字` } };

    const row = await c.get(
      'INSERT INTO pair_messages (pair_id, sender_id, content, created_at) VALUES (?, ?, ?, ?) RETURNING *',
      [chat.pairId, req.user.id, content, nowIso()]
    );
    const unread = await unreadFrom(c, chat.pairId, req.user.id);
    return {
      body: { message: toMsg(row) },
      delivery: { pairId: chat.pairId, recipient: chat.partner.id, unread, previous },
    };
  }, { send: true }));

  r.post('/chat/read', mw.requireUser, withConversation(async (c, chat, req) => {
    if (chat) {
      const upTo = Number(req.body?.upToId) || 0;
      const params = [nowIso(), chat.pairId, chat.partner.id];
      if (upTo > 0) params.push(upTo);
      await c.run(
        'UPDATE pair_messages SET read_at = ? WHERE pair_id = ? AND sender_id = ? AND read_at IS NULL' +
          (upTo > 0 ? ' AND id <= ?' : ''), params
      );
    }
    return { body: { ok: true } };
  }));

  return r;
};
