const auth = require('../../utils/auth');
const HIDDEN_KEY = 'lcb_lizi_hidden', POSITION_KEY = 'lcb_lizi_position';
const DEFAULT_MAX_HEIGHT = 'calc(100vh - 16px)';
const windowInfo = () => wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
const clamp = (value, max) => Math.max(0, Math.min(value, Math.max(0, max)));
Component({
  data: { hidden: false, guestGate: false, chatOpen: false, x: null, y: null, panelBottom: 0, panelMaxHeight: DEFAULT_MAX_HEIGHT, keyboardOpen: false },
  lifetimes: {
    attached() { this.restore(); },
    detached() {
      this.cancel();
      this.setData({ guestGate: false, chatOpen: false, panelBottom: 0, panelMaxHeight: DEFAULT_MAX_HEIGHT, keyboardOpen: false });
      this.emitOverlay();
    }
  },
  pageLifetimes: {
    show() { this.restore(); },
    hide() {
      this.cancel();
      this.setData({ guestGate: false, chatOpen: false, panelBottom: 0, panelMaxHeight: DEFAULT_MAX_HEIGHT, keyboardOpen: false });
      this.emitOverlay();
    }
  },
  methods: {
    emitOverlay() {
      const chatOpen = !!this.data.chatOpen;
      const guestGate = !!this.data.guestGate;
      const keyboardOpen = !!this.data.keyboardOpen;
      const open = chatOpen || guestGate;
      const key = `${open ? 1 : 0}|${chatOpen ? 1 : 0}|${guestGate ? 1 : 0}|${keyboardOpen ? 1 : 0}`;
      if (key === this._lastOverlayKey) return;
      this._lastOverlayKey = key;
      if (typeof this.triggerEvent === 'function') {
        this.triggerEvent('overlaychange', { open, chatOpen, guestGate, keyboardOpen });
      }
    },
    closeChat() {
      this.setData({ chatOpen: false, panelBottom: 0, panelMaxHeight: DEFAULT_MAX_HEIGHT, keyboardOpen: false });
      this.emitOverlay();
    },
    onChatKeyboard(e) {
      const d = (e && e.detail) || {};
      this.setData({
        panelBottom: Math.max(0, Number(d.panelBottom || d.keyboardInset) || 0),
        panelMaxHeight: d.panelMaxHeight || DEFAULT_MAX_HEIGHT,
        keyboardOpen: !!d.keyboardOpen,
      });
      this.emitOverlay();
    },
    restore() {
      const p = wx.getStorageSync(POSITION_KEY), info = windowInfo();
      const valid = p && Number.isFinite(p.x) && Number.isFinite(p.y);
      this.setData({ hidden: wx.getStorageSync(HIDDEN_KEY) === true,
        x: valid ? clamp(p.x * info.windowWidth, info.windowWidth - 58) : null,
        y: valid ? clamp(p.y * info.windowHeight, info.windowHeight - 85) : null });
    },
    hide() { this.cancel(); wx.setStorageSync(HIDDEN_KEY, true); this.setData({ hidden: true }); },
    recall() { wx.setStorageSync(HIDDEN_KEY, false); this.setData({ hidden: false }); },
    closeGate() { this.setData({ guestGate: false }); this.emitOverlay(); },
    login(e) { this.closeGate(); wx.navigateTo({ url: '/pages/login/login?mode=' + (e.currentTarget.dataset.mode || 'login') }); },
    open() {
      if (Date.now() < (this.suppressUntil || 0)) return;
      if (!auth.getToken()) { this.setData({ guestGate: true }); this.emitOverlay(); return; }
      this.setData({ chatOpen: true });
      this.emitOverlay();
    },
    start(e) {
      const t = e.touches[0]; if (!t) return;
      const info = windowInfo();
      this.drag = { x: t.clientX, y: t.clientY, moved: false,
        left: this.data.x === null ? info.windowWidth - 44 : this.data.x,
        top: this.data.y === null ? info.windowHeight * .42 : this.data.y };
    },
    move(e) {
      const t = e.touches[0], drag = this.drag; if (!t || !drag) return;
      const dx = t.clientX - drag.x, dy = t.clientY - drag.y;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
      drag.moved = true;
      const info = windowInfo();
      this.setData({ x: clamp(drag.left + dx, info.windowWidth - 58),
        y: clamp(drag.top + dy, info.windowHeight - 85) });
    },
    end() {
      if (this.drag && this.drag.moved) {
        this.suppressUntil = Date.now() + 350;
        const info = windowInfo();
        if (this.data.x + 58 >= info.windowWidth - 40) {
          wx.removeStorageSync(POSITION_KEY);
          this.setData({ x: null, y: null });
        } else wx.setStorageSync(POSITION_KEY, { x: this.data.x / info.windowWidth, y: this.data.y / info.windowHeight });
      }
      this.drag = null;
    },
    cancel() { if(this.drag?.moved)this.suppressUntil=Date.now()+350;this.drag=null;this.restore(); }
  }
});
