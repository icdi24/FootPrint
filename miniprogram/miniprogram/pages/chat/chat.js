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

  onShow() {
    this.closed = false;
    this.bindViewport();
    if (ui.signedIn()) this.load();
  },

  onHide() {
    this.unbindViewport();
  },

  onUnload() {
    this.closed = true;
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

  async load() {
    const token = auth.getToken();
    const seq = (this.seq = (this.seq || 0) + 1);
    const current = () => !this.closed && seq === this.seq && token === auth.getToken();
    this.setData({ loading: true, error: '' });
    try {
      const r = await api.get('/api/chat');
      if (!current()) return;
      const partner = r.partner || null;
      const messages = decorateMessages(r.messages || [], partner?.id);
      const last = messages[messages.length - 1];
      this.setData({
        partner,
        messages,
        hasMore: (r.messages || []).length >= 20,
        anchor: last ? last.domId : '',
      });
      if (last && last.id) {
        api.post('/api/chat/read', { upToId: last.id }).catch(() => {});
      }
    } catch (e) {
      if (current()) this.setData({ error: e.message || '加载失败' });
    } finally {
      if (current()) this.setData({ loading: false });
    }
  },

  input(e) {
    this.setData({ text: e.detail.value });
  },

  async send() {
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
    const localId = e.currentTarget.dataset.localId;
    const item = this.data.messages.find((m) => m.localId === localId);
    if (!item || this.data.busy) return;
    const updated = this.data.messages.map((m) => (m.localId === localId ? { ...m, state: 'sending' } : m));
    this.setData({ busy: true, error: '', messages: updated });
    await this.deliver(localId, item.content);
  },

  async deliver(localId, content) {
    const token = auth.getToken();
    try {
      const r = await api.post('/api/chat/messages', { content });
      if (this.closed || token !== auth.getToken()) return;
      const saved = r.message || { id: Date.now(), content, createdAt: new Date().toISOString() };
      const replaced = this.data.messages.map((m) => (m.localId === localId ? { ...saved, mine: true, state: 'sent' } : m));
      const decorated = decorateMessages(replaced, this.data.partner?.id);
      this.setData({ messages: decorated, anchor: decorated[decorated.length - 1]?.domId || '' });
    } catch (e) {
      if (this.closed || token !== auth.getToken()) return;
      const failed = this.data.messages.map((m) => (m.localId === localId ? { ...m, state: 'failed' } : m));
      this.setData({ messages: failed, error: e.message || '发送失败' });
    } finally {
      if (!this.closed && token === auth.getToken()) this.setData({ busy: false });
    }
  },

  async older() {
    const first = this.data.messages.find((m) => m.id);
    if (!first || this.data.loadingOlder) return;
    const token = auth.getToken();
    this.setData({ loadingOlder: true, error: '' });
    try {
      const r = await api.get('/api/chat/messages?before=' + first.id + '&limit=40');
      if (this.closed || token !== auth.getToken()) return;
      const ids = new Set(this.data.messages.filter((x) => x.id).map((x) => x.id));
      const incoming = (r.messages || []).filter((x) => !ids.has(x.id));
      const merged = decorateMessages([...incoming, ...this.data.messages], this.data.partner?.id);
      this.setData({ messages: merged, hasMore: incoming.length >= 40 });
    } catch (e) {
      if (!this.closed) this.setData({ error: e.message || '加载更早消息失败' });
    } finally {
      if (!this.closed) this.setData({ loadingOlder: false });
    }
  },
});
