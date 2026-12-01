const api = require('../../utils/api');
const auth = require('../../utils/auth');

Page({
  data: {
    user: null,
    loading: true,
    balance: 0,
    monthPoints: 0,
    currentStreak: 0,
    pending: [],      // 今日待办（未打卡）
    doneToday: [],    // 今日已打卡
    partnerToday: null,
    checking: {},     // goalId -> true，防止重复提交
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
      const res = await api.get('/api/home');
      const todos = res.todos || [];
      const pending = [];
      const doneToday = [];
      for (const t of todos) {
        if (t.dueToday && !t.checked) pending.push(t);
        else if (t.checked) doneToday.push(t);
      }
      this.setData({
        user: res.me,
        loading: false,
        balance: res.balance,
        monthPoints: res.monthPoints,
        currentStreak: res.currentStreak,
        pending,
        doneToday,
        partnerToday: res.partnerToday,
      });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  // 卡片上的「完成」：预填时长直接打卡（≤1 次点击，对应原则 P1）
  async quickCheckin(e) {
    const goalId = e.currentTarget.dataset.id;
    if (this.data.checking[goalId]) return;
    const t = this.data.pending.find((x) => x.goal.id === goalId);
    if (!t) return;
    this.setData({ ['checking.' + goalId]: true });
    try {
      const res = await api.post(`/api/goals/${goalId}/checkin`, {
        duration_min: t.goal.duration_min,
      });
      const bonus = (res.bonuses || []).reduce((s, b) => s + b.points, 0);
      wx.showToast({
        title: bonus > 0 ? `+${res.points} 分 · 里程碑 +${bonus}` : `+${res.points} 分`,
        icon: 'none',
      });
      this.load();
    } catch (err) {
      wx.showToast({ title: err.message || '打卡失败', icon: 'none' });
    } finally {
      this.setData({ ['checking.' + goalId]: false });
    }
  },

  goCheckin(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/checkin/checkin?goalId=${id}` });
  },

  goPartner() {
    wx.navigateTo({ url: '/pages/partner/partner' });
  },
});
