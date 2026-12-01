const api = require('../../utils/api');

const FREQ_LABEL = { daily: '每日', weekly: '每周', weekdays: '指定星期' };

Page({
  data: {
    id: 0,
    loading: true,
    goal: null,
    monthCheckins: [],
    freqLabel: FREQ_LABEL,
    statusLabel: '',
    // 编辑
    showEdit: false,
    form: {},
    saving: false,
    error: '',
  },

  onLoad(options) {
    this.setData({ id: Number(options.id) || 0 });
    this.load();
  },

  onShow() { if (this.data.id) this.load(); },

  async load() {
    try {
      const res = await api.get(`/api/goals/${this.data.id}`);
      const g = res.goal;
      const statusMap = { draft: '草稿', active: '进行中', reviewing: '待验收', achieved: '已达成', abandoned: '已放弃', archived: '已归档' };
      this.setData({
        loading: false,
        goal: g,
        monthCheckins: res.monthCheckins || [],
        statusLabel: statusMap[g.status] || g.status,
      });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  async start() {
    try {
      await api.post(`/api/goals/${this.data.id}/start`);
      wx.showToast({ title: '已开始', icon: 'success' });
      this.load();
    } catch (e) { wx.showToast({ title: e.message, icon: 'none' }); }
  },

  async abandon() {
    const res = await new Promise((r) => wx.showModal({
      title: '放弃目标',
      content: '放弃后保留历史记录，30 天内不能重建同名目标。确定？',
      success: (m) => r(m.confirm),
      fail: () => r(false),
    }));
    if (!res) return;
    try {
      await api.post(`/api/goals/${this.data.id}/abandon`);
      wx.showToast({ title: '已放弃', icon: 'none' });
      this.load();
    } catch (e) { wx.showToast({ title: e.message, icon: 'none' }); }
  },

  goCheckin() {
    wx.navigateTo({ url: `/pages/checkin/checkin?goalId=${this.data.id}` });
  },

  goStage() {
    wx.navigateTo({ url: `/pages/stage/stage?goalId=${this.data.id}` });
  },

  openEdit() {
    const g = this.data.goal;
    this.setData({
      showEdit: true,
      error: '',
      form: {
        title: g.title, emoji: g.emoji, description: g.description || '',
        duration_min: g.duration_min || 30, difficulty: g.difficulty || 3,
        est_total_min: g.est_total_min || 600, accept_criteria: g.accept_criteria || '',
      },
    });
  },
  closeEdit() { this.setData({ showEdit: false }); },
  noop() {},

  onField(e) {
    this.setData({ ['form.' + e.currentTarget.dataset.field]: e.detail.value, error: '' });
  },

  async saveEdit() {
    if (this.data.saving) return;
    const f = this.data.form;
    if (!f.title || !f.title.trim()) return this.setData({ error: '请填名称' });
    this.setData({ saving: true, error: '' });
    const body = {
      title: f.title.trim(),
      emoji: f.emoji || '🎯',
      description: f.description || '',
      duration_min: Number(f.duration_min) || 30,
      difficulty: Number(f.difficulty) || 3,
    };
    if (this.data.goal.type === 'stage') {
      body.est_total_min = Number(f.est_total_min) || 600;
      body.accept_criteria = f.accept_criteria || '';
    }
    try {
      await api.put(`/api/goals/${this.data.id}`, body);
      this.setData({ showEdit: false });
      wx.showToast({ title: '已保存', icon: 'success' });
      this.load();
    } catch (e) {
      this.setData({ error: e.message || '保存失败' });
    } finally {
      this.setData({ saving: false });
    }
  },
});
