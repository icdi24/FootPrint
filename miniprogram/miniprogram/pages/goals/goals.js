const api = require('../../utils/api');
const auth = require('../../utils/auth');

const FREQ_LABEL = { daily: '每日', weekly: '每周', weekdays: '指定星期' };
const STATUS_LABEL = { draft: '草稿', active: '进行中', reviewing: '待验收', achieved: '已达成', abandoned: '已放弃' };

Page({
  data: {
    loading: true,
    goals: [],
    daily: [],
    stage: [],
    // 新建表单
    showForm: false,
    formType: 'daily', // daily | stage
    form: {},
    freqOptions: ['daily', 'weekly', 'weekdays'],
    freqLabel: FREQ_LABEL,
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
      const res = await api.get('/api/goals');
      const decorated = (res.goals || []).map((g) => ({
        ...g,
        statusLabel: STATUS_LABEL[g.status] || g.status,
      }));
      const daily = decorated.filter((g) => g.type !== 'stage');
      const stage = decorated.filter((g) => g.type === 'stage');
      this.setData({
        loading: false,
        goals: res.goals || [],
        daily,
        stage,
      });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  openForm(e) {
    const type = e.currentTarget.dataset.type || 'daily';
    this.setData({
      showForm: true,
      formType: type,
      error: '',
      form: {
        title: '', description: '', emoji: '🎯',
        freq_mode: 'daily', freq_n: 1, weekdays: '1,3,5',
        duration_min: 30, difficulty: 3,
        window_start: '', window_end: '',
        start_date: '', end_date: '',
        est_total_min: 600, accept_criteria: '',
      },
    });
  },

  closeForm() { this.setData({ showForm: false }); },
  noop() {},

  onField(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ ['form.' + field]: e.detail.value, error: '' });
  },

  onFreq(e) {
    this.setData({ 'form.freq_mode': e.currentTarget.dataset.v });
  },

  async save() {
    if (this.data.saving) return;
    const f = this.data.form;
    if (!f.title || !f.title.trim()) return this.setData({ error: '请填名称' });
    this.setData({ saving: true, error: '' });
    const body = {
      type: this.data.formType,
      title: f.title.trim(),
      description: f.description || '',
      emoji: f.emoji || '🎯',
      difficulty: Number(f.difficulty) || 3,
    };
    if (this.data.formType === 'stage') {
      body.est_total_min = Number(f.est_total_min) || 600;
      body.accept_criteria = f.accept_criteria || '';
    } else {
      body.freq_mode = f.freq_mode || 'daily';
      body.freq_n = Number(f.freq_n) || 1;
      body.weekdays = f.freq_mode === 'weekdays' ? (f.weekdays || '1,3,5') : '';
      body.duration_min = Number(f.duration_min) || 30;
      if (f.window_start && f.window_end) {
        body.window_start = f.window_start;
        body.window_end = f.window_end;
      }
      if (f.start_date) body.start_date = f.start_date;
      if (f.end_date) body.end_date = f.end_date;
    }
    try {
      await api.post('/api/goals', body);
      this.setData({ showForm: false });
      wx.showToast({ title: '已创建', icon: 'success' });
      this.load();
    } catch (e) {
      this.setData({ error: e.message || '创建失败' });
    } finally {
      this.setData({ saving: false });
    }
  },

  goDetail(e) {
    wx.navigateTo({ url: `/pages/goal-detail/goal-detail?id=${e.currentTarget.dataset.id}` });
  },
});
