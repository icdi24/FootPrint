const tabbar = require('../../utils/tabbar');
const api = require('../../utils/api');
const auth = require('../../utils/auth');
const sch = require('../../utils/schedule');

const LEDGER = {
  checkin: '打卡', streak_bonus: '连续奖励', stage_credit: '阶段目标',
  redeem_lock: '兑换锁分', redeem_charge: '兑换实扣', redeem_refund: '兑换退分',
  checkin_revoke: '打卡冲销', penalty: '惩罚', adjust: '手动修正',
};

const PERSONAL_TITLES = {
  diary: 'AI 日报',
  profile: '我的画像（仅自己可见）',
  history: '画像历史与回滚',
  settings: 'AI 设置',
  status: '设个状态',
  points: '积分系数',
  backup: '数据导出与备份',
};

Page({
  data: {
    diary: null, diaryError: '', diaryLoading: false,
    myStatus: null,
    ledgerExpanded: false, ledgerVisible: [],
    overlay: null, overlayTitle: '',
    guest: false, statCards: [], passwordForm: null, error: '',
    user: null,
    stats: null,
    ledger: [],
    loading: true,
    showRename: false,
    newName: '',
    busy: false,
  },

  onShow() {
    tabbar.sync(this, 3);
    if (!auth.getToken()) {
      this.setData({
        guest: true, loading: false, showRename: false, passwordForm: null, overlay: null, busy: false,
        user: { username: '游客', avatar: '🐾' }, stats: null, ledger: [], ledgerVisible: [], diary: null, diaryError: '', myStatus: null,
      });
      this.decorateStats(null);
      return;
    }
    this.setData({ guest: false });
    this.load();
  },

  async load() {
    const token = auth.getToken();
    try {
      const [me, stats, ledger] = await Promise.all([
        api.get('/api/me'),
        api.get('/api/stats'),
        api.get('/api/ledger'),
      ]);
      if (token !== auth.getToken()) return;
      this.setData({
        loading: false,
        user: me.user,
        stats: stats.stats,
        ledger: (ledger.ledger || []).map((x) => ({
          ...x,
          typeLabel: x.typeLabel || LEDGER[x.type] || x.type,
          timeText: sch.formatShanghaiTime(x.created_at),
        })),
      });
      this.decorateStats(stats.stats);
      this.setData({ ledgerVisible: this.data.ledgerExpanded ? this.data.ledger : this.data.ledger.slice(0, 5) });
      this.loadDiary();
      this.loadStatus();
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  async loadStatus() {
    const token = auth.getToken();
    if (!token) return;
    try {
      const r = await api.get('/api/status');
      if (token === auth.getToken()) this.setData({ myStatus: r?.mine || null });
    } catch (e) {}
  },

  onPersonalUpdated() {
    this.loadDiary();
    this.loadStatus();
  },

  decorateStats(s) {
    const labels = ['本月得分', '当前余额', '最长连续', '本月完成率', '时间投入', '被质疑次数'];
    const values = s
      ? ['+' + s.monthPoints, s.balance, s.bestStreak + ' 天', s.completion === null ? '—' : s.completion + '%', ((s.timeInvestMin || 0) / 60).toFixed(1) + ' 小时', s.rejectedCount]
      : Array(6).fill('—');
    this.setData({
      statCards: labels.map((label, i) => ({
        label, value: values[i],
        icon: ['coin', 'coin', 'flame', 'target', 'clock', 'alert'][i],
        badge: ['score', 'purse', 'flame', 'bullseye', 'hourglass', 'lens'][i],
        tone: ['#e0a92e', '#a2703f', '#d4675c', '#5c9e47', '#4e90c4', '#8e63b5'][i],
      })),
    });
  },

  gate() { if (!auth.getToken()) { this.selectComponent('#lizi').open(); return true; } return false; },
  openPassword() { if (this.gate()) return; this.setData({ passwordForm: { old: '', next: '', repeat: '' }, error: '' }); },
  closePassword() { this.setData({ passwordForm: null }); },
  passwordField(e) { this.setData({ ['passwordForm.' + e.currentTarget.dataset.field]: e.detail.value }); },
  async savePassword() {
    if (this.data.busy || !this.data.passwordForm) return;
    const f = this.data.passwordForm, token = auth.getToken();
    if (f.next.length < 8 || f.next !== f.repeat) return this.setData({ error: '新密码至少8位，且两次输入一致' });
    this.setData({ busy: true, error: '' });
    try {
      await api.post('/api/me/password', { oldPassword: f.old, newPassword: f.next });
      if (token !== auth.getToken()) return;
      auth.clear();
      getApp().setUser(null);
      wx.reLaunch({ url: '/pages/login/login' });
    } catch (e) {
      if (token === auth.getToken()) this.setData({ error: e.message });
    } finally {
      if (token === auth.getToken()) this.setData({ busy: false });
    }
  },
  goPartner() { if (this.gate()) return; wx.navigateTo({ url: '/pages/partner/partner' }); },
  goNotices() { if (this.gate()) return; wx.navigateTo({ url: '/pages/notices/notices' }); },
  goJourney() { if (this.gate()) return; wx.navigateTo({ url: '/pages/journey/journey' }); },
  goReminders() { if (this.gate()) return; wx.navigateTo({ url: '/pages/reminders/reminders' }); },
  goActivities() { if (this.gate()) return; this.setData({ overlay: 'activities', overlayTitle: '学院活动' }); },
  goCampus() { if (this.gate()) return; this.setData({ overlay: 'campus', overlayTitle: '校园积分' }); },
  closeOverlay() { const panel = this.selectComponent('#business-panel'); if (panel?.data.busy) return; this.setData({ overlay: null }); },
  chat() { this.selectComponent('#lizi').open(); },

  toggleLedger() {
    const ledgerExpanded = !this.data.ledgerExpanded;
    this.setData({ ledgerExpanded, ledgerVisible: ledgerExpanded ? this.data.ledger : this.data.ledger.slice(0, 5) });
  },

  async loadDiary() {
    const token = auth.getToken();
    if (!token) return;
    this.setData({ diaryLoading: true, diaryError: '' });
    try {
      const r = await api.get('/api/diaries/today');
      if (token === auth.getToken()) {
        this.setData({ diary: r.diary ? { ...r.diary, preview: String(r.diary.content || '').slice(0, 80) } : null });
      }
    } catch (e) {
      if (token === auth.getToken()) this.setData({ diaryError: e.message });
    } finally {
      if (token === auth.getToken()) this.setData({ diaryLoading: false });
    }
  },

  openPersonal(e) {
    if (this.gate()) return;
    const kind = e.currentTarget.dataset.kind;
    const title = PERSONAL_TITLES[kind];
    if (title) this.setData({ overlay: kind, overlayTitle: title });
  },

  openRename() {
    if (this.gate()) return;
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
    if (this.gate()) return;
    wx.showModal({
      title: '退出登录',
      content: '确定退出当前账号？',
      success: async (m) => {
        if (!m.confirm) return;
        try { await api.post('/api/logout', {}); } catch (e) {}
        auth.clear();
        getApp().setUser(null);
        wx.reLaunch({ url: '/pages/login/login' });
      },
    });
  },

  logoutAll() {
    if (this.gate()) return;
    wx.showModal({
      title: '退出全部设备',
      content: '让所有已登录的手机、桌面与小程序会话立即失效，确定？',
      success: async (m) => {
        if (!m.confirm) return;
        try { await api.post('/api/me/logout-all', {}); } catch (e) {}
        auth.clear();
        getApp().setUser(null);
        wx.reLaunch({ url: '/pages/login/login' });
      },
    });
  },
});
