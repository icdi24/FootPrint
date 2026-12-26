const api = require('./api');
const auth = require('./auth');
const sch = require('./schedule');

const RED_STATUS = { applied: '已申请', confirmed: '已确认', pending: '待兑现', done: '已完成', expired: '已过期', cancelled: '已取消' };
const CANCEL_WINDOW_MS = 2 * 3600000;

function canCancelRedemption(r, nowMs = Date.now()) {
  if (!r || r.status !== 'confirmed') return false;
  const applied = Date.parse(r.applied_at);
  if (!Number.isFinite(applied)) return false;
  return (nowMs - applied) <= CANCEL_WINDOW_MS;
}

function emptyList() {
  return { items: [], redemptions: [], balance: null, balanceYuan: null, swipeId: null, swipeOffset: 0 };
}

// A card with the same ID can be mounted again after switching away and back.
function currentCard(page, e) {
  const { view, loading, loadError, listVersion, items } = page.data;
  const { id, version } = e?.currentTarget?.dataset || {};
  if (page.closed || view !== 'mine' || loading || loadError) return;
  if (version != null && Number(version) !== listVersion) return;
  return items.find(item => Number(item.id) === Number(id));
}

function matchesSwipe(page, e) {
  const swipe = page.swipe;
  if (!swipe) return false;
  if (e?.currentTarget && currentCard(page, e)?.id !== swipe.id) return false;
  const touch = e?.changedTouches?.[0] || e?.touches?.[0];
  return touch?.identifier == null || swipe.identifier == null || touch.identifier === swipe.identifier;
}

module.exports = ({ embedded = false } = {}) => ({
  data: {
    ...emptyList(),
    listVersion: 0,
    loading: true,
    loadError: false,
    view: 'mine',
    redStatus: RED_STATUS,
    showForm: false,
    redeemModal: null,
    form: {},
    saving: false,
    error: '',
  },

  onShow() {
    this.closed = false;
    if (!auth.getToken()) {
      this.seq = (this.seq || 0) + 1;
      this.swipe = null;
      this.setData({ ...emptyList(), listVersion: this.seq, loading: false, loadError: false, showForm: false, redeemModal: null });
      if (!embedded && !this.redirecting) {
        this.redirecting = true;
        wx.reLaunch({ url: '/pages/login/login', complete: () => { this.redirecting = false; } });
      }
      return;
    }
    return this.load();
  },
  onUnload() { this.closed = true; this.seq = (this.seq || 0) + 1; this.swipe = null; },

  async load(view = this.data.view) {
    const token = auth.getToken(), seq = (this.seq = (this.seq || 0) + 1);
    if (!token) return this.onShow();
    const current = () => !this.closed && seq === this.seq && token === auth.getToken() && view === this.data.view;
    // Loading unmounts the cards. Release the host dock before either request can stall.
    this.swipe = null;
    this.suppressClickUntil = 0;
    this.setData({ ...emptyList(), view, listVersion: seq, loading: true, loadError: false, redeemModal: null });
    try {
      let res;
      if (view === 'partner') {
        const pair = await api.get('/api/pair/status');
        if (!current()) return;
        res = pair.partner ? await api.get('/api/wish?user=' + pair.partner.id) : { items: [], readonly: true };
      } else res = await api.get('/api/wish');
      if (!current()) return;
      const nowMs = Date.now();
      this.setData({
        loading: false,
        balance: view === 'mine' ? res.balance : null,
        items: (res.items || []).filter(x => !x.status || x.status === 'active').map(x => ({
          ...x,
          lack: Math.max(0, Number(x.points_cost) - Number(res.balance || 0)),
          pixelIcon: !x.emoji || x.emoji === '🎁' ? '/assets/badge-purse.png' : '',
        })),
        balanceYuan: view === 'mine' ? Number(res.balance || 0) / 10 : null,
        redemptions: (res.redemptions || []).map((r) => ({
          ...r,
          statusLabel: RED_STATUS[r.status] || r.status,
          canCancel: view === 'mine' && canCancelRedemption(r, nowMs),
          appliedAtText: typeof sch.formatShanghaiTime === 'function' ? sch.formatShanghaiTime(r.applied_at) : r.applied_at,
        })),
      });
    } catch {
      if (!current()) return;
      this.setData({ loading: false, loadError: true });
    }
  },
  switchView(e) {
    this.setData({ showForm: false, error: '' });
    return this.load(e.currentTarget.dataset.view);
  },
  retryLoad() {
    if (!this.closed && this.data.loadError && !this.data.loading) return this.load();
  },

  swipeStart(e) {
    const item = currentCard(this, e), t = e.touches?.[0];
    if (!item || !t) return;
    this.swipe = {
      id: item.id, identifier: t.identifier, x: t.clientX, y: t.clientY,
      start: this.data.swipeId === item.id ? this.data.swipeOffset : 0,
    };
  },
  swipeMove(e) {
    const d = this.swipe, t = e.changedTouches?.[0] || e.touches?.[0];
    if (!t || !matchesSwipe(this, e)) return;
    const dx = t.clientX - d.x, dy = t.clientY - d.y;
    if (!d.horizontal) {
      if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
      if (Math.abs(dx) <= Math.abs(dy)) { this.swipe = null; return; }
      d.horizontal = true;
    }
    this.setData({ swipeId: d.id, swipeOffset: Math.max(-148, Math.min(0, d.start + dx)) });
  },
  swipeEnd(e) {
    if (!matchesSwipe(this, e)) return;
    if (this.swipe.horizontal) {
      this.suppressClickUntil = Date.now() + 80;
      const open = this.data.swipeOffset < -148 * 0.32;
      this.setData({ swipeId: open ? this.swipe.id : null, swipeOffset: open ? -148 : 0 });
    }
    this.swipe = null;
  },
  swipeCancel(e) {
    if (!matchesSwipe(this, e)) return;
    this.suppressClickUntil = Date.now() + 80;
    this.setData({ swipeId: this.swipe.start ? this.swipe.id : null, swipeOffset: this.swipe.start });
    this.swipe = null;
  },
  cardTap(e) {
    if (!currentCard(this, e) || Date.now() < (this.suppressClickUntil || 0)) return;
    if (this.data.swipeId) { this.setData({ swipeId: null, swipeOffset: 0 }); return; }
    this.editWish(e);
  },
  openForm() {
    if (this.data.view !== 'mine') return;
    this.setData({
      showForm: true, error: '',
      form: { id: null, title: '', emoji: '🎁', price_cny: '', points_cost: '', description: '', cooldown_days: 0 },
    });
  },
  editWish(e) {
    const item = currentCard(this, e);
    if (!item) return;
    this.setData({
      showForm: true, error: '',
      form: {
        id: item.id,
        title: item.title || '',
        emoji: item.emoji || '🎁',
        price_cny: String(item.price_cny ?? ''),
        points_cost: String(item.points_cost ?? ''),
        description: item.description || '',
        cooldown_days: item.cooldown_days || 0,
      },
    });
  },
  closeForm() { this.setData({ showForm: false }); },
  noop() {},

  onField(e) {
    this.setData({ ['form.' + e.currentTarget.dataset.field]: e.detail.value, error: '' });
  },

  async save() {
    if (this.data.view !== 'mine') return;
    if (this.data.saving) return;
    const f = this.data.form;
    if (!f.title || !f.title.trim()) return this.setData({ error: '请填名称' });
    if (!f.price_cny || Number(f.price_cny) <= 0) return this.setData({ error: '请填参考价（元）' });
    this.setData({ saving: true, error: '' });
    const body = {
      title: f.title.trim(),
      emoji: f.emoji || '🎁',
      price_cny: Number(f.price_cny),
      description: f.description || '',
      cooldown_days: Number(f.cooldown_days) || 0,
    };
    if (f.points_cost !== '' && f.points_cost != null) body.points_cost = Number(f.points_cost);
    try {
      if (f.id) {
        await api.put(`/api/wish/${f.id}`, body);
        this.setData({ showForm: false });
        wx.showToast({ title: '已保存', icon: 'success' });
      } else {
        await api.post('/api/wish', body);
        this.setData({ showForm: false });
        wx.showToast({ title: '已上架', icon: 'success' });
      }
      await this.load();
    } catch (e) {
      this.setData({ error: e.message || (f.id ? '保存失败' : '创建失败') });
    } finally {
      this.setData({ saving: false });
    }
  },

  deleteWish(e) {
    const item = currentCard(this, e);
    if (!item) return;
    const id = item.id, version = this.data.listVersion, token = auth.getToken();
    wx.showModal({
      title: `删除「${item.title}」`,
      content: '确认删除这个愿望？已有的兑换记录会保留。',
      success: async (m) => {
        if (!m.confirm || !token || token !== auth.getToken() || this.closed ||
            this.data.listVersion !== version || this.data.view !== 'mine') return;
        try {
          await api.del(`/api/wish/${id}`);
          this.setData({ showForm: false });
          wx.showToast({ title: '已删除', icon: 'success' });
          await this.load();
        } catch (err) {
          this.setData({ error: err.message || '删除失败' });
          wx.showToast({ title: err.message || '删除失败', icon: 'none' });
        }
      },
    });
  },

  deleteEditing() {
    if (!this.data.form || !this.data.form.id) return;
    this.deleteWish({ currentTarget: { dataset: { id: this.data.form.id } } });
  },

  redeem(e) {
    const item = currentCard(this, e);
    if (!item || !item.redeemable) return;
    const bal = Number(this.data.balance || 0);
    this.setData({
      redeemModal: {
        ...item,
        balanceBefore: bal,
        balanceAfter: Math.max(0, bal - Number(item.points_cost || 0)),
      },
    });
  },

  closeRedeem() { if (!this.data.saving) this.setData({ redeemModal: null }); },

  async confirmRedeem() {
    if (this.data.view !== 'mine' || this.data.saving || !this.data.redeemModal) return;
    const item = this.data.redeemModal;
    const token = auth.getToken();
    this.setData({ saving: true });
    try {
      await api.post(`/api/wish/${item.id}/redeem`, {});
      if (this.closed || token !== auth.getToken()) return;
      this.setData({ redeemModal: null });
      wx.showToast({ title: '已兑换', icon: 'success' });
      await this.load();
    } catch (err) {
      if (!this.closed && token === auth.getToken()) {
        wx.showToast({ title: err.message || '兑换失败', icon: 'none' });
      }
    } finally {
      if (!this.closed && token === auth.getToken()) this.setData({ saving: false });
    }
  },

  cancelRed(e) {
    if (this.data.view !== 'mine') return;
    const id = Number(e.currentTarget.dataset.id);
    const red = this.data.redemptions.find((x) => Number(x.id) === id);
    if (red && !canCancelRedemption(red)) {
      wx.showToast({ title: '超过 2 小时，不能撤回', icon: 'none' });
      return;
    }
    wx.showModal({
      title: '撤回兑换',
      content: '确认撤回并退分？',
      success: async (m) => {
        if (!m.confirm) return;
        try {
          await api.post(`/api/redemptions/${id}/cancel`, {});
          wx.showToast({ title: '已撤回', icon: 'success' });
          this.load();
        } catch (err) {
          wx.showToast({ title: err.message || '撤回失败', icon: 'none' });
        }
      },
    });
  },

  doneRed(e) {
    if (this.data.view !== 'mine') return;
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '标记已收到',
      content: '确认这件愿望已经兑现？',
      success: async (m) => {
        if (!m.confirm) return;
        try {
          await api.post(`/api/redemptions/${id}/done`, {});
          wx.showToast({ title: '已标记', icon: 'success' });
          this.load();
        } catch (err) {
          wx.showToast({ title: err.message || '操作失败', icon: 'none' });
        }
      },
    });
  },
});
