const api = require('../../utils/api');

// 通知页：HTTP 轮询聚合（首版不做 WebSocket 实时）。
// 数据源：待我验收 + 配对申请 + 首页待办红点。
Page({
  data: {
    loading: true,
    verifications: [],   // 待我验收
    pairRequest: null,   // 配对申请（待我处理）
    pendingCount: 0,     // 今日待打卡数
  },

  onShow() { this.load(); },

  async load() {
    try {
      const [pending, status, home] = await Promise.all([
        api.get('/api/verifications/pending'),
        api.get('/api/pair/status'),
        api.get('/api/home'),
      ]);
      this.setData({
        loading: false,
        verifications: pending.verifications || [],
        pairRequest: (status && !status.paired && status.pendingRequest) ? status.pendingRequest : null,
        pendingCount: home.pendingCount || 0,
      });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  goStage() {
    wx.navigateTo({ url: '/pages/stage/stage' });
  },

  goPartner() {
    wx.navigateTo({ url: '/pages/partner/partner' });
  },

  goHome() {
    wx.switchTab({ url: '/pages/home/home' });
  },
});
