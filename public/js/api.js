// API 封装：同源 Cookie 会话，JSON 请求。
const api = {
  generation: 0,
  historyGeneration: 0,
  pending: new Set(),
  uploadOperations: new WeakMap(),
  invalidateSession(broadcast = true) {
    this.generation += 1;
    this.uploadOperations = new WeakMap();
    for (const controller of this.pending) controller.abort();
    this.pending.clear();
    if (broadcast) try { localStorage.setItem('footprint.auth-change', crypto.randomUUID()); } catch (_) { /* 页面内隔离仍生效 */ }
    window.dispatchEvent(new CustomEvent('footprint:auth-change', { detail: { remote: !broadcast } }));
  },
  clearHistoryViews(broadcast = true) {
    this.historyGeneration += 1;
    if (broadcast) try { localStorage.setItem('footprint.history-cleared', crypto.randomUUID()); } catch (_) { /* 页面内隔离仍生效 */ }
    window.dispatchEvent(new Event('footprint:history-cleared'));
  },
  async req(method, url, body) {
    if (/^\/api\/(?:login|register|demo-login|logout|me\/logout-all)$/.test(url)) this.invalidateSession();
    const generation = this.generation;
    const historyGeneration = this.historyGeneration;
    const controller = new AbortController();
    this.pending.add(controller);
    const opt = { method, headers: {}, credentials: FP.cred, signal: controller.signal };
    if (body !== undefined) {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(FP.url(url), opt);
    } catch (e) {
      this.pending.delete(controller);
      if (generation !== this.generation) throw Object.assign(new Error('登录状态已变化'), { code: 'session_changed' });
      throw new Error('网络不通，检查服务是否在跑');
    }
    let data = null;
    try {
      data = await res.json();
    } catch (e) { /* 非 JSON */ }
    this.pending.delete(controller);
    if (generation !== this.generation) throw Object.assign(new Error('登录状态已变化'), { code: 'session_changed' });
    if (url.startsWith('/api/zoowy/') && historyGeneration !== this.historyGeneration) throw Object.assign(new Error('聊天已清空'), { code: 'history_cleared' });
    if (!res.ok) {
      const err = new Error((data && data.error) || `请求失败（${res.status}）`);
      err.status = res.status;
      err.code = data?.code;
      throw err;
    }
    return data;
  },
  get(url) { return this.req('GET', url); },
  post(url, body) { return this.req('POST', url, body); },
  put(url, body) { return this.req('PUT', url, body); },
  patch(url, body) { return this.req('PATCH', url, body); },
  delete(url) { return this.req('DELETE', url); },

  /* ── 待办 CRUD（Tab2 自由委托栏，红线：纯完成态，不写积分）── */
  todos(includeDone = false) {
    return this.get(`/api/todos${includeDone ? '?include_done=1' : ''}`);
  },
  createTodo(payload) { return this.post('/api/todos', payload); },
  updateTodo(id, patch) { return this.patch(`/api/todos/${id}`, patch); },
  removeTodo(id) { return this.delete(`/api/todos/${id}`); },

  /* ── 日程时间块（Tab1 拖拽日程表；本身不计积分，打卡走 goals 既有链路）── */
  scheduleGetRange(from, to) {
    const q = from ? `?from=${from}&to=${to || from}` : '';
    return this.get(`/api/schedule${q}`);
  },
  scheduleGetPool() { return this.get('/api/schedule/pool'); },
  createBlock(payload) { return this.post('/api/schedule/blocks', payload); },
  updateBlock(id, patch) { return this.patch(`/api/schedule/blocks/${id}`, patch); },
  deleteBlock(id, revision) { return this.delete(`/api/schedule/blocks/${id}?revision=${encodeURIComponent(revision)}`); },
  unscheduleBlock(id, revision) { return this.post(`/api/schedule/blocks/${id}/unschedule`, { revision }); },
  harvestSegment(blockId, revision) { return this.post('/api/schedule/harvest/complete', { blockId, revision, mode: 'segment' }); },
  undoHarvest(token) { return this.post('/api/schedule/harvest/undo', { token }); },
  importDaily(date) { return this.post('/api/schedule/import-daily', date ? { date } : {}); },
  async upload(file, kind, signal) {
    const generation = this.generation;
    kind = kind || 'evidence';
    let operations = this.uploadOperations.get(file);
    if (!operations) this.uploadOperations.set(file, operations = new Map());
    const key = operations.get(kind) || Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');
    operations.set(kind, key);
    const controller = new AbortController();
    this.pending.add(controller);
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
    let ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
    if (['jpeg'].includes(ext)) ext = 'jpg';
    if (!['jpg', 'png', 'webp', 'gif'].includes(ext)) ext = 'jpg';
    let res, data;
    try {
      res = await fetch(FP.url(`/api/uploads?ext=${ext}&kind=${encodeURIComponent(kind)}`), {
        method: 'PUT',
        headers: { 'Idempotency-Key': key, 'Content-Type': 'application/octet-stream' },
        signal: controller.signal,
        body: file,
        credentials: FP.cred,
      });
      data = await res.json().catch(() => ({}));
    } catch (error) {
      if (controller.signal.aborted) throw error;
      throw new Error('网络不通，检查服务是否在跑');
    } finally {
      signal?.removeEventListener('abort', abort);
      this.pending.delete(controller);
    }
    if (generation !== this.generation) throw new Error('登录状态已变化');
    if (!res.ok) throw new Error(data.error || '上传失败');
    if (!Number.isSafeInteger(data?.id) || data.id <= 0) throw new Error('上传回执不完整，请重试');
    operations.delete(kind);
    return data;
  },
};
window.addEventListener('storage', (event) => {
  if (event.key === 'footprint.auth-change') api.invalidateSession(false);
  if (event.key === 'footprint.history-cleared') api.clearHistoryViews(false);
});
