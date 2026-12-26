const api = require('../../utils/api');
const auth = require('../../utils/auth');
const ui = require('../../utils/page');
const sch = require('../../utils/schedule');
const kbViewport = require('../../utils/keyboard-viewport');

const GROUP_GAP_MS = 5 * 60000;

function decorateMessages(list, partnerId) {
  let prevMs = 0;
  return (list || []).map((m, idx) => {
    const ms = Date.parse(m.createdAt || m.created_at || '') || 0;
    const showTime = idx === 0 || (ms && prevMs && Math.abs(ms - prevMs) > GROUP_GAP_MS);
    if (ms) prevMs = ms;
    const timeText = typeof sch.formatShanghaiTime === 'function'
      ? sch.formatShanghaiTime(m.createdAt || m.created_at)
      : (m.createdAt || m.created_at || '');
    return {
      ...m,
      mine: partnerId != null ? Number(m.senderId) !== Number(partnerId) : !!m.mine,
      showTime,
      timeText,
      state: m.state || 'sent',
      domId: 'msg-' + (m.id || m.localId),
    };
  });
}

const validId = id => Number.isSafeInteger(id) && id > 0;

function mergeMessages(list, partnerId) {
  const saved = new Map();
  const local = [];
  for (const m of list) {
    if (m.id) saved.set(m.id, m);
    else local.push(m);
  }
  return decorateMessages([...saved.values()].sort((a, b) => a.id - b.id).concat(local), partnerId);
}

Page({
  data: {
    messages: [],
    partner: null,
    text: '',
    busy: false,
    loading: true,
    loadingOlder: false,
    hasMore: true,
    error: '',
    anchor: '',
    keyboardHeight: 0,
    keyboardInset: 0,
    keyboardOpen: false,
    safeBottom: 0,
    viewportStyle: '',
    composerStyle: '',
  },

  onLoad(options = {}) {
    this.owner = auth.getToken();
    this.entryPartner = Number(options.partnerId || 0);
    this.entryPair = Number(options.pairId || 0);
  },

  onShow() {
    this.hidden = false;
    if (!this.current()) return;
    this.closed = false;
    this.bindViewport();
    if (ui.signedIn()) this.load();
  },

  onHide() {
    this.hidden = true;
    this.stopSocket();
    this.unbindViewport();
  },

  onUnload() {
    this.closed = true;
    this.stopSocket();
    this.seq = (this.seq || 0) + 1;
    this.unbindViewport();
  },

  bindViewport() {
    if (this.viewportTracker || !kbViewport || typeof kbViewport.createViewportTracker !== 'function') return;
    this.viewportTracker = kbViewport.createViewportTracker((state) => {
      if (this.closed) return;
      const patch = {
        keyboardHeight: state.keyboardHeight,
        keyboardInset: state.keyboardInset,
        keyboardOpen: state.keyboardOpen,
        safeBottom: state.safeBottom,
        viewportStyle: state.viewportStyle,
        composerStyle: state.composerStyle,
      };
      if (state.keyboardOpen) patch.anchor = 'chat-bottom';
      this.setData(patch);
    });
  },

  unbindViewport() {
    if (this.viewportTracker) {
      this.viewportTracker.destroy();
      this.viewportTracker = null;
    }
  },

  onInputFocus(e) {
    const h = Number(e && e.detail && e.detail.height) || 0;
    if (this.viewportTracker) {
      if (h > 0) this.viewportTracker.setKeyboardHeight(h);
      else this.viewportTracker.refresh();
    }
    this.setData({ anchor: 'chat-bottom' });
  },

  onInputBlur() {
    if (this.viewportTracker) this.viewportTracker.setKeyboardHeight(0);
  },

  onKeyboardHeightChange(e) {
    const h = Number(e && e.detail && e.detail.height) || 0;
    if (this.viewportTracker) this.viewportTracker.setKeyboardHeight(h);
    else this.setData({ keyboardHeight: h, keyboardInset: h, keyboardOpen: h > 0, viewportStyle: h > 0 ? `padding-bottom:${h}px` : '' });
  },

  // A page never changes recipient. A conflict retires its draft and retry queue together.
  current() {
    if (this.closed || this.retired) return false;
    if (this.owner === undefined) this.owner = auth.getToken();
    if (this.owner && this.owner === auth.getToken() &&
        (!this.uid || auth.getUser?.()?.id === this.uid)) return true;
    this.retire();
    return false;
  },

  retire() {
    this.retired = true;
    this.stopSocket();
    this.session = null;
    this.setData({ partner: null, messages: [], text: '', busy: false, loading: false,
      loadingOlder: false, error: '会话已变化，请返回搭档页重新打开私聊' });
  },

  conflict(e) {
    if (e.status !== 409 && e.code !== 'CHAT_PAIR_CHANGED') return false;
    this.retire();
    return true;
  },

  validMessage(m) {
    return m && validId(m.id) && validId(m.senderId) &&
      (!this.uid || m.senderId === this.uid || m.senderId === this.session.expectedPartnerId);
  },

  async load() {
    if (!this.current() || this.hidden) return;
    this.uid = auth.getUser?.()?.id;
    if (this.uid && typeof wx.connectSocket === 'function' && !this.socket) this.connectSocket();
    const seq = (this.seq = (this.seq || 0) + 1);
    const current = () => this.current() && seq === this.seq && !this.hidden;
    this.setData({ loading: true, error: '' });
    try {
      const r = await api.get('/api/chat');
      if (!current()) return;
      const partner = r.partner;
      if (!partner && !this.session && !this.entryPartner) return;
      const id = partner?.id;
      // Only a missing field denotes a legacy server. Never downgrade a bound window.
      if (!validId(id) || (this.entryPartner && id !== this.entryPartner) ||
          (r.pairId !== undefined && (!validId(r.pairId) || (this.entryPair && r.pairId !== this.entryPair))) ||
          (this.session && (this.session.expectedPartnerId !== id || this.session.expectedPairId !== r.pairId))) {
        return this.retire();
      }
      if (!this.session) {
        this.session = { expectedPartnerId: id };
        if (r.pairId !== undefined) this.session.expectedPairId = r.pairId;
      }
      const rows = r.messages || [];
      if (!rows.every(m => this.validMessage(m))) return this.retire();
      const messages = mergeMessages([...this.data.messages, ...rows], id);
      const last = messages[messages.length - 1];
      this.setData({ partner, messages, hasMore: messages.length >= 20, anchor: last ? last.domId : '' });
      const incoming = rows.filter(m => m.senderId === id).pop();
      if (incoming) this.markRead(incoming.id);
      for (const frame of this.earlyFrames || []) this.receive(frame);
      this.earlyFrames = [];
    } catch (e) {
      if (current() && !this.conflict(e)) this.setData({ error: e.message || '加载失败' });
    } finally {
      if (current()) this.setData({ loading: false });
    }
  },

  async markRead(upToId) {
    if (!this.current() || this.hidden || !this.session) return;
    try {
      await api.post('/api/chat/read', { upToId, ...this.session });
    } catch (e) {
      if (this.current()) this.conflict(e);
    }
  },

  stopSocket() {
    const socket = this.socket;
    this.socket = null;
    this.earlyFrames = [];
    if (this.reconnect) clearTimeout(this.reconnect);
    this.reconnect = null;
    if (socket) socket.close({ fail() {} });
  },

  connectSocket() {
    if (this.reconnect || this.hidden || !this.current()) return;
    // /ws authenticates via the same session cookie. Never put credentials in the URL.
    let socket;
    try {
      socket = wx.connectSocket({
        url: api.BASE_URL.replace(/^http/, 'ws') + '/ws',
        header: { Cookie: 'fp_token=' + encodeURIComponent(this.owner) },
        complete() {},
      });
    } catch (_) { return; } // HTTP remains available when sockets are unsupported.
    if (!socket) return;
    this.socket = socket;
    const current = () => this.socket === socket && this.current() && !this.hidden;
    socket.onOpen(() => {
      if (!current()) return;
      this.backoff = 0;
      this.load(); // catch up messages between snapshot and connection
    });
    socket.onMessage(event => {
      if (!current()) return;
      let frame;
      try { frame = JSON.parse(event.data); } catch (_) { return; }
      if (!frame || !['message', 'pair_message'].includes(frame.type)) return;
      if (!this.session) {
        if (!this.earlyFrames) this.earlyFrames = [];
        this.earlyFrames.push(frame);
        return;
      }
      this.receive(frame);
    });
    const disconnected = event => {
      if (!current()) return;
      this.socket = null;
      if (event?.code === 4401) return;
      this.backoff = Math.min((this.backoff || 0) + 1, 5);
      this.reconnect = setTimeout(() => {
        this.reconnect = null;
        this.connectSocket();
      }, Math.min(1000 * 2 ** this.backoff, 30000));
    };
    socket.onClose(disconnected);
    socket.onError(disconnected);
  },

  receive(frame) {
    const m = frame.message;
    if ((frame.type === 'pair_message' && !validId(frame.pairId)) ||
        frame.pairId !== this.session.expectedPairId || !this.validMessage(m)) return;
    if (this.data.messages.some(row => row.id === m.id)) return;
    const id = this.session.expectedPartnerId;
    const messages = mergeMessages([...this.data.messages, m], id);
    this.setData({ messages, anchor: 'chat-bottom' });
    if (m.senderId === id) this.markRead(m.id);
  },

  input(e) {
    if (this.current() && this.session) this.setData({ text: e.detail.value });
  },

  async send() {
    if (!this.current() || !this.session || this.hidden || this.data.loading) return;
    const content = (this.data.text || '').trim();
    if (this.data.busy || !content || !this.data.partner) return;
    const localId = 'local_' + Date.now();
    const pending = {
      localId,
      senderId: -1,
      mine: true,
      content,
      createdAt: new Date().toISOString(),
      state: 'sending',
    };
    const next = decorateMessages([...this.data.messages, pending], this.data.partner.id);
    this.setData({
      text: '',
      busy: true,
      error: '',
      messages: next,
      anchor: next[next.length - 1].domId,
    });
    await this.deliver(localId, content);
  },

  async retry(e) {
    if (!this.current() || !this.session || this.hidden || this.data.loading) return;
    const localId = e.currentTarget.dataset.localId;
    const item = this.data.messages.find((m) => m.localId === localId);
    if (!item || item.state !== 'failed' || this.data.busy) return;
    const updated = this.data.messages.map((m) => (m.localId === localId ? { ...m, state: 'sending' } : m));
    this.setData({ busy: true, error: '', messages: updated });
    await this.deliver(localId, item.content);
  },

  async deliver(localId, content) {
    try {
      const r = await api.post('/api/chat/messages', { content, ...this.session });
      if (!this.current()) return;
      const saved = r.message;
      if (!this.validMessage(saved) || (this.uid && saved.senderId !== this.uid)) return this.retire();
      const replaced = this.data.messages.map((m) => (m.localId === localId ? { ...saved, mine: true, state: 'sent' } : m));
      const decorated = mergeMessages(replaced, this.data.partner?.id);
      this.setData({ messages: decorated, anchor: decorated[decorated.length - 1]?.domId || '' });
    } catch (e) {
      if (!this.current() || this.conflict(e)) return;
      const failed = this.data.messages.map((m) => (m.localId === localId ? { ...m, state: 'failed' } : m));
      this.setData({ messages: failed, error: e.message || '发送失败' });
    } finally {
      if (this.current()) this.setData({ busy: false });
    }
  },

  async older() {
    if (!this.current() || !this.session || this.hidden || this.data.loading) return;
    const first = this.data.messages.find((m) => m.id);
    if (!first || this.data.loadingOlder) return;
    this.setData({ loadingOlder: true, error: '' });
    try {
      const query = Object.keys(this.session).map(k => '&' + k + '=' + this.session[k]).join('');
      const r = await api.get('/api/chat/messages?before=' + first.id + '&limit=40' + query);
      if (!this.current()) return;
      const ids = new Set(this.data.messages.filter((x) => x.id).map((x) => x.id));
      const incoming = (r.messages || []).filter((x) => !ids.has(x.id));
      if (!incoming.every(m => this.validMessage(m))) return this.retire();
      const merged = mergeMessages([...incoming, ...this.data.messages], this.data.partner?.id);
      this.setData({ messages: merged, hasMore: incoming.length >= 40 });
    } catch (e) {
      if (this.current() && !this.conflict(e)) this.setData({ error: e.message || '加载更早消息失败' });
    } finally {
      if (this.current()) this.setData({ loadingOlder: false });
    }
  },
});
