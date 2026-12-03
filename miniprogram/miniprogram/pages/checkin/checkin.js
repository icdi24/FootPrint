const api = require('../../utils/api');

Page({
  data: {
    goalId: 0,
    goal: null,
    loading: true,
    duration: 30,
    evidenceText: '',
    previewPoints: 0,
    submitting: false,
  },

  onLoad(options) {
    const goalId = Number(options.goalId) || 0;
    this.setData({ goalId });
    this.load();
  },

  async load() {
    try {
      const [home, detail] = await Promise.all([
        api.get('/api/home'),
        api.get(`/api/goals/${this.data.goalId}`),
      ]);
      const t = (home.todos || []).find((x) => x.goal.id === this.data.goalId);
      const goal = detail.goal;
      this.setData({
        goal,
        loading: false,
        duration: goal.duration_min || 30,
        previewPoints: t ? t.pointsNow : goal.perCheckinPoints || 0,
      });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  onDuration(e) {
    const duration = Number(e.detail.value) || 0;
    this.setData({ duration });
    this.refreshPreview();
  },

  onEvidence(e) {
    this.setData({ evidenceText: e.detail.value });
  },

  async refreshPreview() {
    if (!this.data.goal) return;
    try {
      const res = await api.post('/api/points/preview', {
        freq_mode: this.data.goal.freq_mode,
        freq_n: this.data.goal.freq_n,
        weekdays: this.data.goal.weekdays,
        duration_min: this.data.duration,
        difficulty: this.data.goal.difficulty,
        window_start: this.data.goal.window_start,
        window_end: this.data.goal.window_end,
        custom_points: this.data.goal.custom_points,
      });
      this.setData({ previewPoints: res.points });
    } catch (e) { /* 预览失败不打断 */ }
  },

  async submit() {
    if (this.data.submitting) return;
    if (!this.data.duration || this.data.duration < 1) {
      return wx.showToast({ title: '时长需大于 0', icon: 'none' });
    }
    this.setData({ submitting: true });
    try {
      const res = await api.post(`/api/goals/${this.data.goalId}/checkin`, {
        duration_min: this.data.duration,
        evidence_text: this.data.evidenceText,
      });
      const bonus = (res.bonuses || []).reduce((s, b) => s + b.points, 0);
      wx.showToast({ title: `+${res.points} 分`, icon: 'success' });
      setTimeout(() => wx.navigateBack(), 800);
    } catch (e) {
      wx.showToast({ title: e.message || '打卡失败', icon: 'none' });
    } finally {
      this.setData({ submitting: false });
    }
  },
});
