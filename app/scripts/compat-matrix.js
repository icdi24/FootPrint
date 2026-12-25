// Comprehensive non-halting 18-page miniprogram API contract probe
// Compares isolated 7eef8ee (prod version) vs isolated ac65e15 (parity version) on synthetic DBs.
const fs = require('node:fs');
const path = require('node:path');

const TARGETS = [
  { name: '7eef8ee (prod)', base: 'http://127.0.0.1:34579' },
  { name: 'ac65e15 (parity)', base: 'http://127.0.0.1:34580' },
];

async function req(base, method, url, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(base + url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  let isJson = false;
  try {
    data = JSON.parse(text);
    isJson = true;
  } catch (_) {
    data = text.slice(0, 140).replace(/\s+/g, ' ');
  }
  return { status: res.status, ok: res.ok, isJson, data };
}

function todayShanghai() {
  return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
}

async function probeOne(target) {
  const results = [];
  const rec = (area, name, pass, detail) => {
    results.push({ area, name, pass: !!pass, detail });
  };
  const b = target.base;
  const uid = 'm' + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 5);
  const date = todayShanghai();

  // 1. Health & Auth
  let r = await req(b, 'GET', '/healthz');
  rec('base', 'GET /healthz', r.status === 200 && r.data && r.data.ok === true, `HTTP ${r.status}`);

  r = await req(b, 'POST', '/api/register', { body: { username: 'u1_' + uid, password: 'SynthPass123!' } });
  rec('login', 'POST /api/register (userA)', r.status === 200 && r.data && r.data.token, `HTTP ${r.status} ${r.status !== 200 ? JSON.stringify(r.data) : ''}`);
  const tokA = r.data && r.data.token;

  r = await req(b, 'POST', '/api/register', { body: { username: 'u2_' + uid, password: 'SynthPass456!' } });
  rec('login', 'POST /api/register (userB)', r.status === 200 && r.data && r.data.token, `HTTP ${r.status} ${r.status !== 200 ? JSON.stringify(r.data) : ''}`);
  const tokB = r.data && r.data.token;

  const meA = await req(b, 'GET', '/api/me', { token: tokA });
  const userA = (meA.data && (meA.data.user || meA.data.me)) || { id: 0 };
  const meB = await req(b, 'GET', '/api/me', { token: tokB });
  const userB = (meB.data && (meB.data.user || meB.data.me)) || { id: 0 };
  rec('me', 'GET /api/me (Bearer)', meA.status === 200 && userA.id > 0, `HTTP ${meA.status} uid=${userA.id}`);

  // 2. Goals, Checkin, Revoke, Stage Verification (home/goals/goal-detail/checkin/stage/notices)
  r = await req(b, 'POST', '/api/goals', { token: tokA, body: { type: 'daily', title: 'Daily Test', emoji: '📚', duration_min: 30, difficulty: 2, freq_mode: 'daily' } });
  const dailyId = r.data && r.data.goal && r.data.goal.id;
  rec('goals', 'POST /api/goals (daily)', r.status === 200 && !!dailyId, `HTTP ${r.status}`);
  if (r.data && r.data.goal && r.data.goal.status === 'draft') {
    await req(b, 'POST', `/api/goals/${dailyId}/start`, { token: tokA, body: {} });
  }

  r = await req(b, 'POST', '/api/points/preview', { token: tokA, body: { goal_id: dailyId, duration_min: 30 } });
  rec('checkin', 'POST /api/points/preview', r.status === 200 && typeof (r.data && r.data.points) === 'number', `HTTP ${r.status}`);

  r = await req(b, 'POST', `/api/goals/${dailyId}/checkin`, { token: tokA, body: { duration_min: 30 } });
  const checkinId = r.data && r.data.checkin && r.data.checkin.id;
  rec('checkin', 'POST /api/goals/:id/checkin', r.status === 200 && !!checkinId, `HTTP ${r.status}`);

  r = await req(b, 'POST', `/api/checkins/${checkinId}/revoke`, { token: tokA, body: {} });
  rec('home', 'POST /api/checkins/:id/revoke', r.status === 200 && r.data && r.data.ok === true, `HTTP ${r.status}`);

  // Re-checkin so userA has points for wish
  await req(b, 'POST', `/api/goals/${dailyId}/checkin`, { token: tokA, body: { duration_min: 30 } });

  r = await req(b, 'GET', '/api/home', { token: tokA });
  rec('home', 'GET /api/home', r.status === 200 && Array.isArray(r.data && r.data.todos), `HTTP ${r.status}`);

  // 3. Pair & Partner & Chat & Notices & Stage Verification
  r = await req(b, 'GET', '/api/pair/status', { token: tokA });
  const oldCode = r.data && r.data.myCode && r.data.myCode.code;
  rec('partner', 'GET /api/pair/status', r.status === 200 && !!oldCode, `HTTP ${r.status}`);

  r = await req(b, 'POST', `/api/pair/invite/${encodeURIComponent(oldCode)}/revoke`, { token: tokA, body: {} });
  const newCode = r.data && r.data.code;
  rec('partner', 'POST /api/pair/invite/:code/revoke', r.status === 200 && !!newCode && newCode !== oldCode, `HTTP ${r.status}`);

  r = await req(b, 'POST', '/api/pair/join', { token: tokB, body: { code: newCode } });
  rec('partner', 'POST /api/pair/join', r.status === 200, `HTTP ${r.status}`);

  r = await req(b, 'GET', '/api/pair/status', { token: tokA });
  const reqId = r.data && r.data.pendingRequest && r.data.pendingRequest.id;
  r = await req(b, 'POST', `/api/pair/request/${reqId}/approve`, { token: tokA, body: {} });
  rec('partner', 'POST /api/pair/request/:id/approve', r.status === 200, `HTTP ${r.status}`);

  r = await req(b, 'GET', '/api/partner', { token: tokA });
  rec('partner', 'GET /api/partner (paired)', r.status === 200, `HTTP ${r.status}`);

  // Stage goal submit & partner verify
  r = await req(b, 'POST', '/api/goals', { token: tokA, body: { type: 'stage', title: 'Stage Test', emoji: '🎯', est_total_min: 60, difficulty: 2, accept_criteria: 'done' } });
  const stageId = r.data && r.data.goal && r.data.goal.id;
  if (r.data && r.data.goal && r.data.goal.status === 'draft') {
    await req(b, 'POST', `/api/goals/${stageId}/start`, { token: tokA, body: {} });
  }
  r = await req(b, 'POST', `/api/goals/${stageId}/submit`, { token: tokA, body: { self_statement: 'finished' } });
  rec('stage', 'POST /api/goals/:id/submit', r.status === 200, `HTTP ${r.status}`);
  r = await req(b, 'GET', '/api/verifications/pending', { token: tokB });
  const vid = r.data && r.data.verifications && r.data.verifications[0] && r.data.verifications[0].id;
  rec('stage', 'GET /api/verifications/pending', r.status === 200 && !!vid, `HTTP ${r.status}`);
  r = await req(b, 'POST', `/api/verifications/${vid}/approve`, { token: tokB, body: {} });
  rec('stage', 'POST /api/verifications/:id/approve', r.status === 200, `HTTP ${r.status}`);

  // Chat
  r = await req(b, 'GET', '/api/chat', { token: tokA });
  rec('chat', 'GET /api/chat', r.status === 200 && r.data && r.data.partner && r.data.partner.id === userB.id, `HTTP ${r.status}`);
  r = await req(b, 'POST', '/api/chat/messages', { token: tokA, body: { content: 'hi partner' } });
  const msgId = r.data && r.data.message && r.data.message.id;
  rec('chat', 'POST /api/chat/messages', r.status === 200 && !!msgId, `HTTP ${r.status}`);
  r = await req(b, 'POST', '/api/chat/read', { token: tokB, body: { upToId: msgId } });
  rec('chat', 'POST /api/chat/read', r.status === 200, `HTTP ${r.status}`);

  // 4. Wish (mine + partner readonly + edit + delete + redeem + cancel/done)
  r = await req(b, 'POST', '/api/wish', { token: tokA, body: { title: 'Wish 1', emoji: '🎁', price_cny: 1, description: 'desc' } });
  const wishId = r.data && r.data.item && r.data.item.id;
  rec('wish', 'POST /api/wish', r.status === 200 && !!wishId, `HTTP ${r.status}`);
  r = await req(b, 'PUT', `/api/wish/${wishId}`, { token: tokA, body: { title: 'Wish 1 Edited', emoji: '🎁', price_cny: 1, description: 'desc2' } });
  rec('wish', 'PUT /api/wish/:id', r.status === 200 && r.data && r.data.item && r.data.item.title === 'Wish 1 Edited', `HTTP ${r.status}`);
  r = await req(b, 'GET', `/api/wish?user=${userA.id}`, { token: tokB });
  rec('wish', 'GET /api/wish?user=<partner> (readonly, no balance)', r.status === 200 && r.data && r.data.readonly === true && !('balance' in r.data), `HTTP ${r.status}`);
  r = await req(b, 'POST', `/api/wish/${wishId}/redeem`, { token: tokA, body: {} });
  const redId = r.data && r.data.redemption && r.data.redemption.id;
  rec('wish', 'POST /api/wish/:id/redeem', r.status === 200 && !!redId, `HTTP ${r.status}`);
  r = await req(b, 'POST', `/api/redemptions/${redId}/cancel`, { token: tokA, body: {} });
  rec('wish', 'POST /api/redemptions/:id/cancel', r.status === 200, `HTTP ${r.status}`);
  r = await req(b, 'DELETE', `/api/wish/${wishId}`, { token: tokA });
  rec('wish', 'DELETE /api/wish/:id', r.status === 200, `HTTP ${r.status}`);

  // 5. Groups
  r = await req(b, 'POST', '/api/groups', { token: tokA, body: { name: 'Grp ' + uid, isPublic: false } });
  const grpId = r.data && r.data.id;
  rec('groups', 'POST /api/groups', (r.status === 200 || r.status === 201) && !!grpId, `HTTP ${r.status}`);
  r = await req(b, 'GET', '/api/groups/mine', { token: tokA });
  rec('groups', 'GET /api/groups/mine (myRole)', r.status === 200 && r.data && r.data.groups && r.data.groups[0] && r.data.groups[0].myRole === 'owner', `HTTP ${r.status}`);
  r = await req(b, 'GET', `/api/groups/${grpId}`, { token: tokA });
  rec('groups', 'GET /api/groups/:id', r.status === 200 && r.data && r.data.id === grpId, `HTTP ${r.status}`);
  r = await req(b, 'POST', `/api/groups/${grpId}/goals`, { token: tokA, body: { title: 'G1', metricType: 'count', targetValue: 2 } });
  const ggId = r.data && r.data.id;
  rec('groups', 'POST /api/groups/:id/goals', (r.status === 200 || r.status === 201) && !!ggId, `HTTP ${r.status}`);
  r = await req(b, 'POST', `/api/groups/${grpId}/goals/${ggId}/contribute`, { token: tokA, body: { amount: 1 } });
  rec('groups', 'POST /api/groups/:id/goals/:gid/contribute', r.status === 200, `HTTP ${r.status}`);

  // 6. Todos & BigGoals (tasks page)
  r = await req(b, 'POST', '/api/biggoals', { token: tokA, body: { title: 'Big 1', description: 'd' } });
  const bigId = r.data && r.data.bigGoal && r.data.bigGoal.id;
  rec('tasks', 'POST /api/biggoals', r.status === 200 && !!bigId, `HTTP ${r.status}`);
  r = await req(b, 'POST', '/api/todos', { token: tokA, body: { title: 'Todo 1', note: 'n', estimated_minutes: 30, big_goal_id: bigId, date_tag: 'anytime' } });
  const todoId = r.data && r.data.todo && r.data.todo.id;
  rec('tasks', 'POST /api/todos', r.status === 200 && !!todoId, `HTTP ${r.status}`);
  r = await req(b, 'GET', '/api/todos?include_done=1', { token: tokA });
  rec('tasks', 'GET /api/todos?include_done=1', r.status === 200 && Array.isArray(r.data && r.data.todos), `HTTP ${r.status}`);

  // 7. Schedule + Pool schema + Revision/409 + Unschedule (CRITICAL FOCUS)
  r = await req(b, 'GET', `/api/schedule?from=${date}&to=${date}`, { token: tokA });
  const pool0 = r.data && r.data.pool && r.data.pool[0];
  const hasPoolV2Fields = !!(pool0 && 'uid' in pool0 && 'sourceType' in pool0 && 'remainingMinutes' in pool0 && 'groupName' in pool0);
  rec('schedule', 'GET /api/schedule (basic 200)', r.status === 200 && Array.isArray(r.data && r.data.blocks), `HTTP ${r.status}`);
  rec('schedule', 'GET /api/schedule pool schema (uid/sourceType/remainingMinutes/groupName)', hasPoolV2Fields, pool0 ? `keys=${Object.keys(pool0).join(',')}` : 'empty pool');

  r = await req(b, 'POST', '/api/schedule/blocks', { token: tokA, body: { title: 'Blk Todo', block_date: date, start_min: 600, duration_min: 15, source_type: 'todo', source_id: todoId } });
  const blkA = r.data && r.data.block;
  rec('schedule', 'POST /api/schedule/blocks (todo)', r.status === 200 && !!blkA, `HTTP ${r.status}`);
  rec('schedule', 'block includes revision field (optimistic lock)', !!(blkA && typeof blkA.revision === 'number'), `revision=${blkA ? blkA.revision : 'N/A'}`);

  // Overlap test (409?)
  r = await req(b, 'POST', '/api/schedule/blocks', { token: tokA, body: { title: 'Blk Overlap', block_date: date, start_min: 600, duration_min: 15, source_type: 'custom' } });
  rec('schedule-409', 'POST /api/schedule/blocks overlap behavior', r.status === 409, `HTTP ${r.status} ${JSON.stringify(r.data).slice(0,80)}`);

  // Harvest endpoints (CRITICAL FOCUS)
  r = await req(b, 'GET', `/api/schedule/harvest?date=${date}`, { token: tokA });
  rec('harvest', 'GET /api/schedule/harvest', r.status === 200 && r.isJson && 'pending' in r.data, `HTTP ${r.status} isJson=${r.isJson}`);

  r = await req(b, 'POST', '/api/schedule/harvest/complete', { token: tokA, body: { blockId: blkA && blkA.id, revision: blkA && blkA.revision, mode: 'segment' } });
  const undoToken = r.data && r.data.undoToken;
  rec('harvest', 'POST /api/schedule/harvest/complete', r.status === 200 && !!undoToken, `HTTP ${r.status} isJson=${r.isJson}`);

  // F1: Legacy PATCH done=false must return 409 on parity backend
  if (blkA) {
    // If harvest/complete failed (7eef8ee), first mark done=true via legacy PATCH to test PATCH done=false behavior too
    if (!undoToken) {
      await req(b, 'PATCH', `/api/schedule/blocks/${blkA.id}`, { token: tokA, body: { done: true } });
    }
    r = await req(b, 'PATCH', `/api/schedule/blocks/${blkA.id}`, { token: tokA, body: { done: false } });
    rec('schedule-409', 'F1 PATCH /api/schedule/blocks/:id {done:false} -> 409', r.status === 409, `HTTP ${r.status} ${JSON.stringify(r.data).slice(0,80)}`);

    // Stale revision 409 test
    r = await req(b, 'PATCH', `/api/schedule/blocks/${blkA.id}`, { token: tokA, body: { title: 'Stale Rev', revision: 99999 } });
    rec('schedule-409', 'PATCH /api/schedule/blocks/:id stale revision -> 409', r.status === 409, `HTTP ${r.status}`);
  }

  r = await req(b, 'POST', '/api/schedule/harvest/undo', { token: tokA, body: { token: undoToken || 'dummy' } });
  rec('harvest', 'POST /api/schedule/harvest/undo', r.status === 200, `HTTP ${r.status} isJson=${r.isJson}`);

  r = await req(b, 'POST', '/api/schedule/harvest/return', { token: tokA, body: { blockId: blkA && blkA.id, revision: (blkA && blkA.revision) ? blkA.revision + 2 : 1 } });
  rec('harvest', 'POST /api/schedule/harvest/return', r.status === 200 || r.status === 409, `HTTP ${r.status} isJson=${r.isJson}`);

  // Unschedule endpoint
  r = await req(b, 'POST', '/api/schedule/blocks', { token: tokA, body: { title: 'Blk Unsch', block_date: date, start_min: 780, duration_min: 15, source_type: 'todo', source_id: todoId } });
  const blkU = r.data && r.data.block;
  r = await req(b, 'POST', `/api/schedule/blocks/${blkU && blkU.id}/unschedule`, { token: tokA, body: { revision: blkU && blkU.revision } });
  rec('missing-routes', 'POST /api/schedule/blocks/:id/unschedule', r.status === 200, `HTTP ${r.status} isJson=${r.isJson}`);

  // Reminders endpoints
  r = await req(b, 'GET', '/api/schedule/reminders', { token: tokA });
  rec('missing-routes', 'GET /api/schedule/reminders', r.status === 200 && r.isJson, `HTTP ${r.status} isJson=${r.isJson}`);
  r = await req(b, 'PUT', '/api/schedule/reminders', { token: tokA, body: { enabled: true } });
  rec('missing-routes', 'PUT /api/schedule/reminders', r.status === 200 && r.isJson, `HTTP ${r.status} isJson=${r.isJson}`);
  r = await req(b, 'PATCH', '/api/schedule/reminders/1', { token: tokA, body: { action: 'cancel', revision: 1 } });
  rec('missing-routes', 'PATCH /api/schedule/reminders/:id (mounted !=404 HTML)', !(r.status === 404 && !r.isJson), `HTTP ${r.status} isJson=${r.isJson}`);

  // 8. Journey, Stats, Ledger, Campus, Logout
  r = await req(b, 'GET', '/api/me/journey', { token: tokA });
  rec('journey', 'GET /api/me/journey (days/today schema)', r.status === 200 && Array.isArray(r.data && r.data.days) && 'today' in r.data, `HTTP ${r.status}`);
  r = await req(b, 'GET', '/api/stats', { token: tokA });
  rec('me', 'GET /api/stats', r.status === 200 && r.data && r.data.stats, `HTTP ${r.status}`);
  r = await req(b, 'GET', '/api/ledger?limit=30', { token: tokA });
  rec('me', 'GET /api/ledger', r.status === 200 && Array.isArray(r.data && r.data.ledger), `HTTP ${r.status}`);
  r = await req(b, 'GET', '/api/campus/gifts', { token: tokA });
  rec('campus', 'GET /api/campus/gifts (redeemEnabled=false)', r.status === 200 && r.data && r.data.redeemEnabled === false, `HTTP ${r.status}`);
  r = await req(b, 'POST', '/api/logout', { token: tokA, body: {} });
  rec('me', 'POST /api/logout', r.status === 200, `HTTP ${r.status}`);

  return results;
}

module.exports = probeOne;
