const api = require('../../utils/api');

Page({
  data: {
    loading: true,
    status: null,       // /api/pair/status
    partnerData: null,  // /api/partner
    joinCode: '',
    busy: false,
  },

  onShow() { this.load(); },

  async load() {
    try {
      const [status, partnerData] = await Promise.all([
        api.get('/api/pair/status'),
        api.get('/api/partner'),
      ]);
      this.setData({ loading: false, status, partnerData });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  onJoinCode(e) { this.setData({ joinCode: e.detail.value }); },

  copyCode() {
    if (!this.data.status || !this.data.status.myCode) return;
    wx.setClipboardData({ data: this.data.status.myCode.code });
  },

  async refreshCode() {
    try {
      const res = await api.post('/api/pair/invite', {});
      this.setData({ 'status.myCode': res });
      wx.showToast({ title: '已换新码', icon: 'none' });
    } catch (e) {
      wx.showToast({ title: e.message || '操作失败', icon: 'none' });
    }
  },

  async join() {
    const code = this.data.joinCode.trim();
    if (!code) return wx.showToast({ title: '请填邀请码', icon: 'none' });
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      await api.post('/api/pair/join', { code });
      wx.showToast({ title: '已申请，等对方同意', icon: 'success' });
      this.setData({ joinCode: '' });
      this.load();
    } catch (e) {
      wx.showToast({ title: e.message || '申请失败', icon: 'none' });
    } finally {
      this.setData({ busy: false });
    }
  },

  async approve(e) {
    try {
      await api.post(`/api/pair/request/${e.currentTarget.dataset.id}/approve`, {});
      wx.showToast({ title: '配对成功', icon: 'success' });
      this.load();
    } catch (err) { wx.showToast({ title: err.message || '操作失败', icon: 'none' }); }
  },

  async reject(e) {
    try {
      await api.post(`/api/pair/request/${e.currentTarget.dataset.id}/reject`, {});
      this.load();
    } catch (err) { wx.showToast({ title: err.message || '操作失败', icon: 'none' }); }
  },

  async cancelRequest(e) {
    try {
      await api.del(`/api/pair/request/${e.currentTarget.dataset.id}`);
      this.load();
    } catch (err) { wx.showToast({ title: err.message || '操作失败', icon: 'none' }); }
  },

  async unbind() {
    const ok = await new Promise((r) => wx.showModal({
      title: '解除配对',
      content: '双方会一起退出，在途验收与兑换会作废/退分。确定？',
      success: (m) => r(m.confirm),
      fail: () => r(false),
    }));
    if (!ok) return;
    try {
      await api.post('/api/pair/unbind', {});
      wx.showToast({ title: '已解除', icon: 'none' });
      this.load();
    } catch (e) {
      wx.showToast({ title: e.message || '操作失败', icon: 'none' });
    }
  },
});
