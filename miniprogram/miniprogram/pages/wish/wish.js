const api = require('../../utils/api');
const auth = require('../../utils/auth');

const RED_STATUS = { applied: '已申请', confirmed: '已确认', pending: '待兑现', done: '已完成', expired: '已过期', cancelled: '已取消' };

Page({
  data: {
    loading: true,
    balance: 0,
    items: [],
    redemptions: [],
    redStatus: RED_STATUS,
    // 新建
    showForm: false,
    form: {},
    saving: false,
    error: '',
  },

  onShow() {
    if (!auth.getToken()) {
      wx.reLaunch({ url: '/pages/login/login' });
      return;
    }
    this.load();
  },

  async load() {
    try {
      const res = await api.get('/api/wish');
      this.setData({
        loading: false,
        balance: res.balance,
        items: res.items || [],
        redemptions: (res.redemptions || []).map((r) => ({ ...r, statusLabel: RED_STATUS[r.status] || r.status })),
      });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  openForm() {
    this.setData({
      showForm: true, error: '',
      form: { title: '', emoji: '🎁', price_cny: '', points_cost: '', description: '', cooldown_days: 0 },
    });
  },
  closeForm() { this.setData({ showForm: false }); },
  noop() {},

  onField(e) {
    this.setData({ ['form.' + e.currentTarget.dataset.field]: e.detail.value, error: '' });
  },

  async save() {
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
      await api.post('/api/wish', body);
      this.setData({ showForm: false });
      wx.showToast({ title: '已上架', icon: 'success' });
      this.load();
    } catch (e) {
      this.setData({ error: e.message || '创建失败' });
    } finally {
      this.setData({ saving: false });
    }
  },

  redeem(e) {
    const id = e.currentTarget.dataset.id;
    const item = this.data.items.find((x) => x.id === id);
    if (!item) return;
    wx.showModal({
      title: `兑换「${item.title}」`,
      content: `花费 ${item.points_cost} 积分（余额 ${this.data.balance}）？`,
      success: async (m) => {
        if (!m.confirm) return;
        try {
          const res = await api.post(`/api/wish/${id}/redeem`, {});
          wx.showToast({ title: '已兑换', icon: 'success' });
          this.load();
        } catch (err) {
          wx.showToast({ title: err.message || '兑换失败', icon: 'none' });
        }
      },
    });
  },

  cancelRed(e) {
    const id = e.currentTarget.dataset.id;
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
