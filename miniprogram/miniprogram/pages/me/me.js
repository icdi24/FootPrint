const api = require('../../utils/api');
const auth = require('../../utils/auth');

const LEDGER = {
  checkin: '打卡', streak_bonus: '连续奖励', stage_credit: '阶段目标',
  redeem_lock: '兑换锁分', redeem_charge: '兑换实扣', redeem_refund: '兑换退分',
  checkin_revoke: '打卡冲销', penalty: '惩罚', adjust: '手动修正',
};

Page({
  data: {
    user: null,
    stats: null,
    ledger: [],
    loading: true,
    // 改昵称
    showRename: false,
    newName: '',
    busy: false,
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
      const [me, stats, ledger] = await Promise.all([
        api.get('/api/me'),
        api.get('/api/stats'),
        api.get('/api/ledger?limit=30'),
      ]);
      this.setData({
        loading: false,
        user: me.user,
        stats: stats.stats,
        ledger: (ledger.ledger || []).map((x) => ({ ...x, typeLabel: LEDGER[x.type] || x.type })),
      });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  goPartner() { wx.navigateTo({ url: '/pages/partner/partner' }); },
  goNotices() { wx.navigateTo({ url: '/pages/notices/notices' }); },

  openRename() {
    this.setData({ showRename: true, newName: this.data.user ? this.data.user.username : '' });
  },
  closeRename() { this.setData({ showRename: false }); },
  noop() {},
  onName(e) { this.setData({ newName: e.detail.value }); },

  async rename() {
    const name = this.data.newName.trim();
    if (!name) return wx.showToast({ title: '昵称不能为空', icon: 'none' });
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      await api.patch('/api/me', { username: name });
      this.setData({ showRename: false });
      wx.showToast({ title: '已改', icon: 'success' });
      this.load();
    } catch (e) {
      wx.showToast({ title: e.message || '改名失败', icon: 'none' });
    } finally {
      this.setData({ busy: false });
    }
  },

  logout() {
    wx.showModal({
      title: '退出登录',
      content: '确定退出当前账号？',
      success: async (m) => {
        if (!m.confirm) return;
        try { await api.post('/api/logout', {}); } catch (e) { /* 本地也要清 */ }
        auth.clear();
        getApp().setUser(null);
        wx.reLaunch({ url: '/pages/login/login' });
      },
    });
  },
});
