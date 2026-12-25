const api = require('./api');
const auth = require('./auth');
const TAP_MS = 280;
// 完成回执与“撤销上一步”只放当前会话内存：换 token 即清空，不写本地存储。
let session = null;
let receipts = {};
let lastUndo = null;
let opSeq = 0;
function reset() { receipts = {}; lastUndo = null; opSeq = 0; }
function current() {
  const t = auth.getToken();
  if (session !== t) { session = t; reset(); }
  return receipts;
}
function isCurrent(token, seq) {
  return token === session && token === auth.getToken() && seq === opSeq;
}
function clearReceipt(receipt) {
  if (lastUndo === receipt) lastUndo = null;
  for (const key of Object.keys(receipts)) if (receipts[key] === receipt) delete receipts[key];
}
function today(now = Date.now()) { return new Date(now + 8 * 3600000).toISOString().slice(0, 10); }
function time(min) { return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0'); }
function formatShanghaiTime(iso) {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return String(iso);
  return new Date(ms + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
}
function findNextSlot(date, minutes, blocks = [], nowMs = Date.now()) {
  const dur = Math.max(15, Number(minutes) || 0);
  if (!date || dur < 15) return null;
  const todayStr = today(nowMs);
  if (date < todayStr) return null;
  const shanghai = new Date(nowMs + 8 * 3600000);
  const nowMin = shanghai.getUTCHours() * 60 + shanghai.getUTCMinutes();
  let cursor = date === todayStr ? Math.max(7 * 60, Math.ceil(nowMin / 15) * 15) : 7 * 60;
  const busy = (blocks || [])
    .filter(b => !b.date || b.date === date || b.blockDate === date)
    .map(b => [Number(b.startMin), Number(b.startMin) + Number(b.durationMin)]);
  while (cursor + dur <= 1440) {
    if (!busy.some(([s, e]) => cursor < e && s < cursor + dur)) return cursor;
    cursor += 15;
  }
  return null;
}
async function complete(block, mode = 'segment') {
  const token = auth.getToken();
  current();
  const seq = ++opSeq;
  const r = await api.post('/api/schedule/harvest/complete', { blockId: block.id, revision: block.revision, mode });
  if (!isCurrent(token, seq)) return r;
  if (r && r.undoToken) {
    receipts[block.id] = r.undoToken;
    lastUndo = r.undoToken;
  }
  return r;
}
async function returnBlock(block) {
  const token = auth.getToken();
  current();
  const seq = ++opSeq;
  const r = await api.post('/api/schedule/harvest/return', { blockId: block.id, revision: block.revision });
  if (!isCurrent(token, seq)) return r;
  if (r && r.undoToken) lastUndo = r.undoToken;
  return r;
}
async function undoByReceipt(receipt, token, seq) {
  try {
    await api.post('/api/schedule/harvest/undo', { token: receipt });
  } catch (e) {
    if (e && e.status === 409 && isCurrent(token, seq)) clearReceipt(receipt);
    throw e;
  }
  if (isCurrent(token, seq)) clearReceipt(receipt);
}
async function undo(block) {
  const token = auth.getToken();
  current();
  const id = Number(block.id);
  const receipt = receipts[id];
  if (!receipt) throw new Error('本次会话没有该完成回执，无法撤销');
  const seq = ++opSeq;
  await undoByReceipt(receipt, token, seq);
}
async function undoLast() {
  const token = auth.getToken();
  current();
  const receipt = lastUndo;
  if (!receipt) throw new Error('本次会话没有可撤销的上一步');
  const seq = ++opSeq;
  await undoByReceipt(receipt, token, seq);
}
module.exports = {
  TAP_MS, today, time, formatShanghaiTime, findNextSlot,
  complete, returnBlock, undo, undoLast,
  canUndo: id => { current(); return !!receipts[id]; },
  canUndoLast: () => { current(); return !!lastUndo; },
  lastUndoToken: () => { current(); return lastUndo; },
};
