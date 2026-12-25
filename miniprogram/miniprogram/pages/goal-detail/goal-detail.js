const api = require('../../utils/api');

const FREQ_LABEL = { daily: '每日', weekly: '每周', weekdays: '指定星期' };
const STATUS_MAP = { draft: '草稿', active: '进行中', reviewing: '待验收', achieved: '已达成', abandoned: '已放弃', archived: '已归档' };
const CHECKIN_STATUS_LABEL = { credited: '已入账', revoked: '已撤销', rejected: '已驳回' };

function shanghaiToday() {
  return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
}

function decorateCheckin(c) {
  const status = (c && c.status) || '';
  const isCredited = status === 'credited';
  const statusLabel = CHECKIN_STATUS_LABEL[status] || status;
  const pointsText = isCredited
    ? `+${c.points} 分`
    : status === 'revoked'
      ? '已撤销 · 未计分'
      : status === 'rejected'
        ? '已驳回 · 未计分'
        : `${statusLabel || '失效'} · 未计分`;
  return { ...c, status, isCredited, statusLabel, pointsText };
}

function buildCalendar(ym, checkins, today) {
  const [y, m] = ym.split('-').map(Number);
  const firstDow = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const totalDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const map = new Map();
  for (const c of checkins || []) {
    const d = c.check_date || c.date;
    if (!d) continue;
    if (!map.has(d)) map.set(d, []);
    map.get(d).push(c);
  }
  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push({ empty: true, key: 'e' + i });
  for (let d = 1; d <= totalDays; d++) {
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const list = map.get(iso) || [];
    const credited = list.some((x) => x.status === 'credited');
    const rejected = !credited && list.some((x) => x.status === 'rejected');
    const revoked = !credited && !rejected && list.some((x) => x.status === 'revoked');
    cells.push({
      key: iso,
      date: iso,
      day: d,
      credited,
      rejected,
      revoked,
      creditedCount: list.filter((x) => x.status === 'credited').length,
      count: list.length,
      isToday: iso === today,
    });
  }
  return { cells, map };
}

Page({
  data: {
    id: 0,
    loading: true,
    goal: null,
    monthCheckins: [],
    creditedCount: 0,
    checkedToday: false,
    freqLabel: FREQ_LABEL,
    statusLabel: '',
    calMonth: shanghaiToday().slice(0, 7),
    calLabel: '',
    calCells: [],
    selectedDay: shanghaiToday(),
    selectedItems: [],
    showEdit: false,
    form: {},
    saving: false,
    error: '',
    checkinModal: null,
  },

  onLoad(options) {
    this.setData({ id: Number(options.id) || 0 });
  },

  onShow() {
    this.closed = false;
    if (this.data.id) this.load();
  },

  onUnload() {
    this.closed = true;
    this.previewSeq = (this.previewSeq || 0) + 1;
    this.monthSeq = (this.monthSeq || 0) + 1;
  },

  async load() {
    try {
      const res = await api.get(`/api/goals/${this.data.id}`);
      if (this.closed) return;
      const g = res.goal;
      const today = shanghaiToday();
      const monthCheckins = (res.monthCheckins || []).map(decorateCheckin);
      const creditedCount = monthCheckins.filter((c) => c.isCredited).length;
      const checkedToday = monthCheckins.some((c) => c.isCredited && (c.check_date || c.date) === today);
      this.monthCellCache = new Map();
      this.setData({
        loading: false,
        goal: { ...g, streak: g.streak_count || 0 },
        monthCheckins,
        creditedCount,
        checkedToday,
        statusLabel: STATUS_MAP[g.status] || g.status,
      });
      const currentMonth = today.slice(0, 7);
      if (this.data.calMonth && this.data.calMonth !== currentMonth && g.type !== 'stage') {
        await this.loadCalMonth(this.data.calMonth);
      } else {
        this.paintCalendar();
      }
    } catch (e) {
      if (!this.closed) {
        this.setData({ loading: false });
        wx.showToast({ title: e.message || '加载失败', icon: 'none' });
      }
    }
  },

  async loadCalMonth(ym) {
    const seq = (this.monthSeq = (this.monthSeq || 0) + 1);
    if (!this.monthCellCache) this.monthCellCache = new Map();
    if (!this.monthCellCache.has(ym)) {
      try {
        const res = await api.get(`/api/goals/month?month=${ym}`);
        if (this.closed || seq !== this.monthSeq) return;
        const mg = (res && Array.isArray(res.goals))
          ? res.goals.find((x) => Number(x.id) === Number(this.data.id))
          : null;
        const dur = Number(this.data.goal && this.data.goal.duration_min) || 0;
        const records = ((mg && mg.cells) || [])
          .filter((c) => c.state === 'done' && c.date)
          .map((c) => decorateCheckin({
            id: `${this.data.id}:${c.date}`,
            goal_id: Number(this.data.id),
            check_date: c.date,
            status: 'credited',
            points: Number(c.points) || 0,
            duration_min: dur,
          }));
        this.monthCellCache.set(ym, records);
      } catch (e) {
        if (this.closed || seq !== this.monthSeq) return;
        this.monthCellCache.set(ym, []);
      }
    }
    this.paintCalendar();
  },

  paintCalendar() {
    const today = shanghaiToday();
    const currentMonth = today.slice(0, 7);
    const ym = this.data.calMonth || currentMonth;
    const source = ym === currentMonth
      ? this.data.monthCheckins
      : ((this.monthCellCache && this.monthCellCache.get(ym)) || []);
    const { cells, map } = buildCalendar(ym, source, today);
    const selectedDay = this.data.selectedDay || today;
    this.setData({
      calLabel: `${ym.slice(0, 4)} 年 ${Number(ym.slice(5, 7))} 月`,
      calCells: cells,
      selectedItems: map.get(selectedDay) || [],
    });
  },

  stepMonth(e) {
    const step = Number(e.currentTarget.dataset.step);
    const today = shanghaiToday();
    const currentMonth = today.slice(0, 7);
    const [y, m] = (this.data.calMonth || currentMonth).split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + step, 1));
    const calMonth = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const selectedDay = calMonth === currentMonth ? today : `${calMonth}-01`;
    this.setData({ calMonth, selectedDay });
    this.paintCalendar();
    if (calMonth !== currentMonth && this.data.goal && this.data.goal.type !== 'stage') {
      return this.loadCalMonth(calMonth);
    }
  },

  selectDay(e) {
    const date = e.currentTarget.dataset.date;
    if (!date) return;
    this.setData({ selectedDay: date });
    this.paintCalendar();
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

  // 页内打卡面板（默认优先），同时保留 goCheckin 独立路由入口
  openCheckin() {
    const g = this.data.goal;
    if (!g) return;
    if (this.data.checkedToday) {
      wx.showToast({ title: '今日已打卡', icon: 'none' });
      return;
    }
    const duration = Number(g.duration_min) || 30;
    this.setData({
      checkinModal: {
        duration,
        durationNote: '',
        evidenceText: '',
        previewPoints: g.perCheckinPoints || 0,
        submitting: false,
        error: '',
      },
    });
    this.refreshPreview(duration);
  },

  closeCheckin() {
    if (this.data.checkinModal?.submitting) return;
    this.previewSeq = (this.previewSeq || 0) + 1;
    this.setData({ checkinModal: null });
  },

  setDuration(e) {
    const m = this.data.checkinModal, g = this.data.goal;
    if (!m || !g) return;
    const raw = e.currentTarget.dataset.minutes !== undefined
      ? Number(e.currentTarget.dataset.minutes)
      : e.currentTarget.dataset.step !== undefined
        ? m.duration + Number(e.currentTarget.dataset.step)
        : Number(e.detail.value);
    const duration = Math.max(1, Math.min(1440, Number(raw) || 0));
    const base = Number(g.duration_min) || 30;
    const durationNote = duration / base > 1.5
      ? `比设定时长多了 ${duration - base} 分钟，按实际填就好`
      : duration > 0 && duration / base < 0.5
        ? '比设定时长少了一半，对方看得见哦'
        : '';
    this.setData({ 'checkinModal.duration': duration, 'checkinModal.durationNote': durationNote, 'checkinModal.error': '' });
    this.refreshPreview(duration);
  },

  onCheckinEvidence(e) { this.setData({ 'checkinModal.evidenceText': e.detail.value }); },

  async refreshPreview(duration) {
    const g = this.data.goal;
    if (!g) return;
    const seq = (this.previewSeq = (this.previewSeq || 0) + 1);
    try {
      const res = await api.post('/api/points/preview', {
        freq_mode: g.freq_mode, freq_n: g.freq_n, weekdays: g.weekdays,
        duration_min: duration, difficulty: g.difficulty,
        window_start: g.window_start, window_end: g.window_end, custom_points: g.custom_points,
      });
      if (!this.closed && seq === this.previewSeq && this.data.checkinModal) {
        this.setData({ 'checkinModal.previewPoints': res.points });
      }
    } catch (e) {}
  },

  async submitCheckin() {
    const m = this.data.checkinModal;
    if (!m || m.submitting) return;
    if (!m.duration || m.duration < 1) return this.setData({ 'checkinModal.error': '时长需大于 0' });
    this.setData({ 'checkinModal.submitting': true, 'checkinModal.error': '' });
    try {
      const res = await api.post(`/api/goals/${this.data.id}/checkin`, {
        duration_min: m.duration,
        evidence_text: (m.evidenceText || '').trim(),
      });
      if (this.closed) return;
      this.setData({ checkinModal: null });
      wx.showToast({ title: `+${res.points || 0} 分`, icon: 'success' });
      await this.load();
    } catch (e) {
      if (!this.closed) {
        this.setData({ 'checkinModal.error': e.message || '打卡失败', 'checkinModal.submitting': false });
        if (e && e.status === 409) await this.load();
      }
    }
  },

  goCheckin() {
    if (this.data.checkedToday) {
      wx.showToast({ title: '今日已打卡', icon: 'none' });
      return;
    }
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
