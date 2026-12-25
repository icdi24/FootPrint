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
        if ((t.dueToday || (t.weekly && t.weekly.done < t.weekly.need)) && !t.checked) pending.push(t);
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
        partnerToday: res.partner ? res.partnerToday : null,
      });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  // 卡片上的「完成」：预填时长直接打卡（≤1 次点击，对应原则 P1）
  onHide(){this.cancelHold();},onUnload(){this.cancelHold();},
  startHold(e){this.cancelHold();const t=e.touches?.[0];if(!t)return;this.holdPoint=t;this.holdTimer=setTimeout(()=>{this.suppressTapUntil=Date.now()+500;this.holdTimer=null;this.quickCheckin(e);},550);},
  moveHold(e){const t=e.touches?.[0],p=this.holdPoint;if(t&&p&&Math.hypot(t.clientX-p.clientX,t.clientY-p.clientY)>8)this.cancelHold();},
  cancelHold(){clearTimeout(this.holdTimer);this.holdTimer=null;this.holdPoint=null;},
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
    if(Date.now()<(this.suppressTapUntil||0))return;
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/checkin/checkin?goalId=${id}` });
  },

  goPartner() {
    wx.switchTab({ url: '/pages/lixing/lixing' });
  },
  goSchedule() { wx.switchTab({ url: '/pages/schedule/schedule' }); },
  goOrchard() { wx.navigateTo({ url: '/pages/orchard/orchard' }); },
  async revokeCheckin(e) {
    const checked = e.currentTarget.dataset.checked;
    if (!checked || !checked.id) return;
    const ok = await new Promise(resolve => wx.showModal({ title: '撤销打卡', content: '将冲销本次积分，确定撤销？', success: r => resolve(r.confirm) }));
    if (!ok) return;
    try { await api.post(`/api/checkins/${checked.id}/revoke`, {}); wx.showToast({ title: '已撤销', icon: 'success' }); this.load(); }
    catch (err) { wx.showToast({ title: err.message || '撤销失败', icon: 'none' }); }
  },
});
