const api = require('../../utils/api');
const auth = require('../../utils/auth');

Page({
  data: { user: null, loading: true },
  onShow() {
    if (!auth.getToken()) {
      wx.reLaunch({ url: '/pages/login/login' });
      return;
    }
    this.load();
  },
  async load() {
    try {
      const me = await api.get('/api/me');
      this.setData({ user: me.user, loading: false });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },
});
