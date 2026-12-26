/* ═══════════════════════════════════════════════════════
   API 层：桌面端 Web 与后端的唯一通道
   后端：Express + PostgreSQL，接口前缀 /api
   约定：所有请求带 cookie 会话；失败抛 ApiError
   ═══════════════════════════════════════════════════════ */
(() => {
  const BASE = FP.url('/api');
  let generation = 0;
  let historyGeneration = 0;
  const pending = new Set();
  let uploadOperations = new WeakMap();
  function invalidateSession(broadcast = true) {
    generation += 1;
    uploadOperations = new WeakMap();
    for (const controller of pending) controller.abort();
    pending.clear();
    if (broadcast) try { localStorage.setItem('footprint.auth-change', crypto.randomUUID()); } catch (_) { /* 页面内隔离仍生效 */ }
    window.dispatchEvent(new CustomEvent('footprint:auth-change', { detail: { remote: !broadcast } }));
  }
  function clearHistoryViews(broadcast = true) {
    historyGeneration += 1;
    if (broadcast) try { localStorage.setItem('footprint.history-cleared', crypto.randomUUID()); } catch (_) { /* 页面内隔离仍生效 */ }
    window.dispatchEvent(new Event('footprint:history-cleared'));
  }

  class ApiError extends Error {
    constructor(status, message, payload) {
      super(message || '请求失败');
      this.name = 'ApiError';
      this.status = status;
      this.payload = payload;
    }
  }

  async function request(method, path, body, opts = {}) {
    if (/^\/(?:login|register|demo-login|logout|me\/logout-all)$/.test(path)) invalidateSession();
    const startedGeneration = generation;
    const startedHistoryGeneration = historyGeneration;
    const controller = new AbortController();
    pending.add(controller);
    const init = {
      method,
      credentials: FP.cred,
      headers: {},
      signal: controller.signal,
    };
    if (body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(BASE + path, init);
    } catch (e) {
      pending.delete(controller);
      if (startedGeneration !== generation) throw new ApiError(0, '登录状态已变化', { code: 'session_changed' });
      throw new ApiError(0, '网络不通，检查后端是否在运行', e);
    }
    let data = null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      data = await res.json().catch(() => null);
    }
    pending.delete(controller);
    if (startedGeneration !== generation) throw new ApiError(0, '登录状态已变化', { code: 'session_changed' });
    if (path.startsWith('/zoowy/') && startedHistoryGeneration !== historyGeneration) throw new ApiError(0, '聊天已清空', { code: 'history_cleared' });
    if (!res.ok) {
      const msg = (data && (data.error || data.message)) || `请求失败（${res.status}）`;
      throw new ApiError(res.status, msg, data);
    }
    return data;
  }

  const api = {
    get generation() { return generation; },
    invalidateSession,
    clearHistoryViews,
    ApiError,
    get: (p) => request('GET', p),
    post: (p, b) => request('POST', p, b === undefined ? {} : b),
    put: (p, b) => request('PUT', p, b === undefined ? {} : b),
    patch: (p, b) => request('PATCH', p, b === undefined ? {} : b),
    del: (p) => request('DELETE', p),
    async upload(file, kind = 'evidence', signal) {
      const startedGeneration = generation;
      let operations = uploadOperations.get(file);
      if (!operations) uploadOperations.set(file, operations = new Map());
      const key = operations.get(kind) || Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');
      operations.set(kind, key);
      let ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
      if (ext === 'jpeg') ext = 'jpg';
      if (!['jpg', 'png', 'webp', 'gif'].includes(ext)) ext = 'jpg';
      const controller = new AbortController();
      const abort = () => controller.abort();
      if (signal?.aborted) abort();
      else signal?.addEventListener('abort', abort, { once: true });
      pending.add(controller);
      try {
        const response = await fetch(`${BASE}/uploads?ext=${ext}&kind=${encodeURIComponent(kind)}`, {
          method: 'PUT', body: file, credentials: FP.cred, signal: controller.signal,
          headers: { 'Idempotency-Key': key, 'Content-Type': 'application/octet-stream' },
        });
        const data = await response.json();
        if (startedGeneration !== generation) throw new ApiError(0, '登录状态已变化');
        if (!response.ok) throw new ApiError(response.status, data.error || '上传失败', data);
        if (!data.id) throw new ApiError(0, '上传回执不完整，请重试');
        operations.delete(kind);
        return data;
      } finally {
        signal?.removeEventListener('abort', abort);
        pending.delete(controller);
      }
    },

    /* ── 账号 ── */
    bootstrap: () => api.get('/bootstrap'),
    me: () => api.get('/me'),
    register: (username, password, avatar) => api.post('/register', { username, password, avatar }),
    login: (username, password) => api.post('/login', { username, password }),
    demoLogin: (slot) => api.post('/demo-login', { slot }),
    logout: () => api.post('/logout'),
    updateMe: (patch) => api.patch('/me', patch),
    changePassword: (oldPassword, newPassword) => api.post('/me/password', { oldPassword, newPassword }),
    mySettings: () => api.get('/me/settings'),
    saveMySettings: (patch) => api.put('/me/settings', patch),
    profile: () => api.get('/me/profile'),
    saveProfileBlock: (block, content) => api.put(`/me/profile/${block}`, { content }),
    profileChanges: (limit) => api.get(`/me/profile/changes${limit ? `?limit=${limit}` : ''}`),
    profileVersions: () => api.get('/me/profile/versions'),

    /* ── 配对 ── */
    pairStatus: () => api.get('/pair/status'),
    pairInvite: () => api.post('/pair/invite'),
    pairJoin: (code) => api.post('/pair/join', { code }),
    pairApprove: (id) => api.post(`/pair/request/${id}/approve`),
    pairReject: (id) => api.post(`/pair/request/${id}/reject`),
    pairUnbind: () => api.post('/pair/unbind'),

    /* ── 首页 / 统计 ── */
    home: () => api.get('/home'),
    ledger: () => api.get('/ledger'),
    stats: () => api.get('/stats'),
    pointsSettings: () => api.get('/settings'),
    savePointsSettings: (points) => api.put('/settings', { points }),
    partner: () => api.get('/partner'),

    /* ── 目标 ── */
    goals: (type) => api.get(`/goals${type ? `?type=${type}` : ''}`),
    goal: (id) => api.get(`/goals/${id}`),
    createGoal: (payload) => api.post('/goals', payload),
    updateGoal: (id, payload) => api.put(`/goals/${id}`, payload),
    startGoal: (id) => api.post(`/goals/${id}/start`),
    abandonGoal: (id) => api.post(`/goals/${id}/abandon`),
    goalsWeek: (start) => api.get(`/goals/week${start ? `?start=${start}` : ''}`),
    goalsMonth: (month) => api.get(`/goals/month${month ? `?month=${month}` : ''}`),
    previewPoints: (payload) => api.post('/points/preview', payload),

    /* ── 打卡与审核 ── */
    checkin: (goalId, payload) => api.post(`/goals/${goalId}/checkin`, payload),
    revokeCheckin: (id) => api.post(`/checkins/${id}/revoke`),
    rejectCheckin: (id, reason) => api.post(`/checkins/${id}/reject`, { reason }),
    checkins: () => api.get('/checkins'),
    submitVerify: (goalId, payload) => api.post(`/goals/${goalId}/submit`, payload),
    pendingVerifications: () => api.get('/verifications/pending'),
    verificationDetail: (id) => api.get(`/verifications/${id}/detail`),
    approveVerification: (id) => api.post(`/verifications/${id}/approve`),
    rejectVerification: (id, reason) => api.post(`/verifications/${id}/reject`, { reason }),

    /* ── 愿望单 ── */
    wishes: () => api.get('/wish'),
    partnerWishes: (uid) => api.get(`/wish?user=${encodeURIComponent(uid)}`),
    createWish: (payload) => api.post('/wish', payload),
    updateWish: (id, payload) => api.put(`/wish/${id}`, payload),
    deleteWish: (id) => api.del(`/wish/${id}`),
    redeem: (id) => api.post(`/wish/${id}/redeem`),
    cancelRedemption: (id) => api.post(`/redemptions/${id}/cancel`),
    doneRedemption: (id) => api.post(`/redemptions/${id}/done`),

    /* ── 大目标 ── */
    bigGoals: () => api.get('/biggoals'),
    bigGoal: (id) => api.get(`/biggoals/${id}`),
    createBigGoal: (payload) => api.post('/biggoals', payload),
    updateBigGoal: (id, payload) => api.patch(`/biggoals/${id}`, payload),
    deleteBigGoal: (id) => api.del(`/biggoals/${id}`),
    addChainGoal: (id, payload) => api.post(`/biggoals/${id}/goals`, payload),
    updateChainGoal: (id, goalId, payload) => api.patch(`/biggoals/${id}/goals/${goalId}`, payload),
    removeChainGoal: (id, goalId) => api.del(`/biggoals/${id}/goals/${goalId}`),
    shiftBigGoal: (id, payload) => api.post(`/biggoals/${id}/shift`, payload),

    /* ── 状态 ── */
    status: () => api.get('/status'),
    setStatus: (payload) => api.put('/status', payload),
    clearStatus: () => api.del('/status'),

    /* ── 聊天 ── */
    chat: () => api.get('/chat'),
    chatMessages: (before, limit, expected) => api.get('/chat/messages?' +
      new URLSearchParams({ ...(before ? { before } : {}), limit: limit || 40, ...expected })),
    sendChat: (content, expected) => api.post('/chat/messages', { content, ...expected }),
    chatRead: (upToId, expected) => api.post('/chat/read', { upToId, ...expected }),

    /* ── 使用时长 ── */
    usageToday: () => api.get('/usage/today'),
    usagePartner: () => api.get('/usage/partner'),
    usageRange: (days) => api.get(`/usage/range?days=${days || 7}`),

    /* ── 匹配大厅 ── */
    hall: () => api.get('/hall'),
    publishHall: (note) => api.post('/hall', { note }),
    withdrawHall: () => api.del('/hall'),
    inviteHall: (toUserId) => api.post('/hall/invite', { toUserId }),
    acceptHallInvite: (id) => api.post(`/hall/invite/${id}/accept`),
    declineHallInvite: (id) => api.post(`/hall/invite/${id}/decline`),

    /* ── 备份 ── */
    backups: () => api.get('/backups'),
    createBackup: () => api.post('/backups'),

    /* ── 待办 CRUD（Tab2 自由委托栏；红线：纯完成态，不写积分）── */
    todos: (includeDone = false) => api.get(`/todos${includeDone ? '?include_done=1' : ''}`),
    createTodo: (payload) => api.post('/todos', payload),
    updateTodo: (id, patch) => api.patch(`/todos/${id}`, patch),
    removeTodo: (id) => api.del(`/todos/${id}`),

    /* ── 日程时间块（Tab1 拖拽日程表；本身不计积分，打卡走 goals 既有链路）── */
    scheduleGetRange: (from, to) => {
      const q = from ? `?from=${from}&to=${to || from}` : '';
      return api.get(`/schedule${q}`);
    },
    scheduleGetPool: () => api.get('/schedule/pool'),
    createBlock: (payload) => api.post('/schedule/blocks', payload),
    updateBlock: (id, patch) => api.patch(`/schedule/blocks/${id}`, patch),
    deleteBlock: (id, revision) => api.del(`/schedule/blocks/${id}?revision=${encodeURIComponent(revision)}`),
    unscheduleBlock: (id, revision) => api.post(`/schedule/blocks/${id}/unschedule`, { revision }),
    harvestSegment: (blockId, revision) => api.post('/schedule/harvest/complete', { blockId, revision, mode: 'segment' }),
    undoHarvest: (token) => api.post('/schedule/harvest/undo', { token }),
    importDaily: (date) => api.post('/schedule/import-daily', date ? { date } : {}),

  };

  window.FP_API = api;
  window.addEventListener('storage', (event) => {
    if (event.key === 'footprint.auth-change') invalidateSession(false);
    if (event.key === 'footprint.history-cleared') clearHistoryViews(false);
  });
})();
