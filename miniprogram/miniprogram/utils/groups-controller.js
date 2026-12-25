const api = require('./api');
const auth = require('./auth');
const ui = require('./page');

const METRIC_OPTIONS = [
  { key: 'count', label: '累计次数', defaultUnit: '次' },
  { key: 'duration', label: '累计时长（分钟）', defaultUnit: '分钟' },
  { key: 'checkin_days', label: '打卡天数', defaultUnit: '天' },
];

module.exports = ({ embedded = false } = {}) => ({
  data: {
    form: null,
    goalForm: null,
    editForm: null,
    board: null,
    groups: [],
    results: [],
    detail: null,
    loading: true,
    busy: false,
    error: '',
    q: '',
    metricOptions: METRIC_OPTIONS,
  },

  onShow() {
    this.closed = false;
    if (!auth.getToken()) {
      this.seq = (this.seq || 0) + 1;
      this.pendingIds = null;
      this.groupToken = null;
      clearTimeout(this.searchTimer);
      this.setData({ loading: false, groups: [], results: [], detail: null, form: null, goalForm: null, editForm: null, board: null });
      if (!embedded && !this.redirecting) {
        this.redirecting = true;
        wx.reLaunch({ url: '/pages/login/login', complete: () => { this.redirecting = false; } });
      }
      return;
    }
    this.load();
  },

  onUnload() {
    this.closed = true;
    this.seq = (this.seq || 0) + 1;
    clearTimeout(this.searchTimer);
  },

  async load() {
    const token = auth.getToken();
    const seq = (this.seq = (this.seq || 0) + 1);
    if (!token) return this.onShow();
    if (this.groupToken !== token) {
      if (this.groupToken) this.setData({ groups: [], results: [], detail: null });
      this.groupToken = token;
      // 搜索接口不返回本人的待审申请，仅在本页、本次登录内记录已提交的组。
      this.pendingIds = new Set();
    }
    const current = () => !this.closed && seq === this.seq && token === auth.getToken();
    this.setData({ loading: true, error: '' });
    try {
      const r = await api.get('/api/groups/mine');
      if (!current()) return;
      const groups = r.groups || [];
      for (const g of groups) this.pendingIds.delete(Number(g.id));
      this.setData({ groups, results: this.searchResults(this.data.results, groups) });
      if (this.data.detail) {
        const d = await api.get('/api/groups/' + this.data.detail.id);
        if (!current()) return;
        this.setData({ detail: this.formatDetail(d) });
      }
      return true;
    } catch (e) {
      if (current()) this.setData({ error: e.message || '加载失败' });
    } finally {
      if (current()) this.setData({ loading: false });
    }
  },

  formatDetail(d) {
    if (!d) return null;
    const goals = (d.goals || []).map((g) => {
      const target = Math.max(1, Number(g.targetValue) || 1);
      const pct = Math.max(0, Math.min(100, Math.round((Number(g.progress) || 0) / target * 100)));
      return { ...g, pct };
    });
    const members = (d.members || []).map((m) => ({
      ...m,
      roleLabel: m.role === 'owner' ? '组长' : '成员',
      avatar: m.avatar || '🐾',
    }));
    return { ...d, goals, members };
  },

  async mutate(fn) {
    if (this.data.busy) return;
    this.setData({ busy: true, error: '' });
    try {
      await fn();
      if (!this.closed) await this.load();
    } catch (e) {
      if (!this.closed) this.setData({ error: e.message || '操作失败' });
    } finally {
      if (!this.closed) this.setData({ busy: false });
    }
  },

  create() {
    this.setData({ form: { name: '', emoji: '🏕️', description: '', isPublic: true }, error: '' });
  },
  field(e) {
    this.setData({ ['form.' + e.currentTarget.dataset.field]: e.detail.value });
  },
  closeForm() { if (!this.data.busy) this.setData({ form: null }); },
  noop() {},
  saveForm() {
    const f = this.data.form;
    if (!f || !f.name.trim()) return this.setData({ error: '组名不能为空' });
    return this.mutate(async () => {
      await api.post('/api/groups', { name: f.name.trim(), emoji: f.emoji || '🏕️', description: f.description, isPublic: f.isPublic });
      this.setData({ form: null });
    });
  },

  openEdit() {
    const d = this.data.detail;
    if (!d || d.myRole !== 'owner') return;
    this.setData({ editForm: { name: d.name || '', emoji: d.emoji || '🏕️', description: d.description || '', isPublic: !!d.isPublic }, error: '' });
  },
  editField(e) { this.setData({ ['editForm.' + e.currentTarget.dataset.field]: e.detail.value }); },
  closeEdit() { if (!this.data.busy) this.setData({ editForm: null }); },
  saveEdit() {
    const f = this.data.editForm, d = this.data.detail;
    if (!f || !d || !f.name.trim()) return this.setData({ error: '组名不能为空' });
    return this.mutate(async () => {
      await api.patch('/api/groups/' + d.id, { name: f.name.trim(), emoji: f.emoji || '🏕️', description: f.description, isPublic: f.isPublic });
      this.setData({ editForm: null });
    });
  },

  async open(e) {
    const token = auth.getToken();
    const id = e.currentTarget.dataset.id;
    this.setData({ loading: true, error: '' });
    try {
      const d = await api.get('/api/groups/' + id);
      if (!this.closed && token === auth.getToken()) this.setData({ detail: this.formatDetail(d) });
    } catch (err) {
      if (!this.closed) this.setData({ error: err.message });
    } finally {
      if (!this.closed) this.setData({ loading: false });
    }
  },
  close() { this.setData({ detail: null, goalForm: null, editForm: null, board: null }); },

  query(e) {
    const q = e.detail.value;
    this.searchSeq = (this.searchSeq || 0) + 1;
    this.setData({ q });
    clearTimeout(this.searchTimer);
    if (!q.trim()) {
      this.setData({ results: [] });
      return;
    }
    this.searchTimer = setTimeout(() => this.search(), 300);
  },

  searchResults(results, groups) {
    const joined = new Set(groups.map(g => Number(g.id)));
    return results.filter(g => !joined.has(Number(g.id)))
      .map(g => ({ ...g, pending: !!this.pendingIds?.has(Number(g.id)) }));
  },

  async search(e) {
    clearTimeout(this.searchTimer);
    const token = auth.getToken();
    if (!token || this.closed) return;
    const q = (this.data.q || '').trim();
    const searchSeq = (this.searchSeq = (this.searchSeq || 0) + 1);
    const current = () => !this.closed && searchSeq === this.searchSeq && token === auth.getToken();
    this.setData({ error: '' });
    try {
      // 申请获批后搜索接口会直接排除该组，同时更新「我的小组」以便从那里进入。
      const refresh = this.pendingIds?.size && !this.data.loading && !this.data.busy;
      // 旧接口无法区分待审和驳回。手动搜索只解除本次刷新前的本地防重，审批结果仍以服务端为准。
      const retryIds = refresh && e?.type === 'tap' ? new Set(this.pendingIds) : null;
      const [r, loaded] = await Promise.all([
        api.get('/api/groups/search?q=' + encodeURIComponent(q)),
        refresh ? this.load() : null,
      ]);
      if (!current()) return;
      if (loaded && retryIds) {
        for (const g of r.groups || []) {
          if (retryIds.has(Number(g.id))) this.pendingIds.delete(Number(g.id));
        }
      }
      this.setData({ results: this.searchResults(r.groups || [], this.data.groups) });
    } catch (e) {
      if (current()) this.setData({ error: e.message });
    }
  },

  async apply(e) {
    const id = Number(e.currentTarget.dataset.id);
    const token = auth.getToken();
    const canApply = () => token && token === auth.getToken() && !this.closed && !this.data.loading && !this.data.busy
      && this.data.results.some(g => Number(g.id) === id && !g.pending)
      && !this.data.groups.some(g => Number(g.id) === id);
    if (this.prompting || !canApply()) return;
    this.prompting = true;
    try {
      const message = await ui.prompt('入组申请说明');
      if (message === null || !canApply()) return;
      // 组长可能在申请框打开期间已通过旧申请，提交前再核对一次成员身份。
      if (!await this.load() || !canApply()) return;
      return this.mutate(async () => {
        try {
          await api.post('/api/groups/' + id + '/apply', { message });
        } catch (err) {
          // 成员身份在提交瞬间变化时，由 mutate 随后的 load 移除该组。
          if (err.status === 400 && err.message === '你已经是这个小组的成员了') {
            if (!this.closed && token === auth.getToken()) {
              this.setData({ results: this.data.results.filter(g => Number(g.id) !== id) });
            }
            return;
          }
          if (err.status !== 409) throw err;
        }
        if (this.closed || token !== auth.getToken()) return;
        this.pendingIds.add(id);
        this.setData({ results: this.searchResults(this.data.results, this.data.groups) });
      });
    } finally {
      this.prompting = false;
    }
  },
  async join() {
    const code = await ui.prompt('小组邀请码');
    if (code) return this.mutate(() => api.post('/api/groups/join', { code: code.trim() }));
  },
  async invite() {
    return this.mutate(async () => {
      const r = await api.post('/api/groups/' + this.data.detail.id + '/invite', {});
      wx.setClipboardData({ data: r.code });
    });
  },
  async application(e) {
    return this.mutate(() => api.post('/api/groups/applications/' + e.currentTarget.dataset.id + '/' + e.currentTarget.dataset.action, {}));
  },

  addGoal() {
    this.setData({
      goalForm: { title: '', metricType: 'count', unit: '次', targetValue: '', description: '' },
      error: '',
    });
  },
  goalField(e) {
    this.setData({ ['goalForm.' + e.currentTarget.dataset.field]: e.detail.value });
  },
  pickMetric(e) {
    const key = e.currentTarget.dataset.metric;
    const opt = METRIC_OPTIONS.find((x) => x.key === key) || METRIC_OPTIONS[0];
    this.setData({ 'goalForm.metricType': opt.key, 'goalForm.unit': opt.defaultUnit });
  },
  closeGoalForm() { if (!this.data.busy) this.setData({ goalForm: null }); },
  saveGoalForm() {
    const f = this.data.goalForm, d = this.data.detail;
    if (!f || !d) return;
    if (!f.title || !f.title.trim()) return this.setData({ error: '目标标题不能为空' });
    const targetValue = Number(f.targetValue);
    if (!(targetValue > 0)) return this.setData({ error: '目标值必须大于零' });
    const unit = (f.unit || '').trim() || (f.metricType === 'duration' ? '分钟' : f.metricType === 'checkin_days' ? '天' : '次');
    return this.mutate(async () => {
      await api.post('/api/groups/' + d.id + '/goals', {
        title: f.title.trim(),
        metricType: f.metricType || 'count',
        unit,
        targetValue,
        description: (f.description || '').trim(),
      });
      this.setData({ goalForm: null });
    });
  },

  async contribute(e) {
    const goal = this.data.detail.goals.find(x => x.id === Number(e.currentTarget.dataset.id));
    if (!goal) return;
    const raw = goal.metricType === 'checkin_days' ? '1' : await ui.prompt('本次贡献（' + goal.unit + '）');
    if (raw === null) return;
    const amount = Number(raw);
    if (!(amount > 0)) return this.setData({ error: '贡献量必须大于零' });
    return this.mutate(() => api.post('/api/groups/' + this.data.detail.id + '/goals/' + goal.id + '/contribute', { amount }));
  },

  async openBoard(e) {
    const id = Number(e.currentTarget.dataset.id);
    const goal = (this.data.detail?.goals || []).find((x) => x.id === id);
    if (!goal) return;
    try {
      const r = await api.get(`/api/groups/${this.data.detail.id}/goals/${id}/leaderboard`);
      if (!this.closed) this.setData({ board: { goal, rows: r.rows || r.leaderboard || [] } });
    } catch (err) {
      wx.showToast({ title: err.message || '读取失败', icon: 'none' });
    }
  },
  closeBoard() { this.setData({ board: null }); },

  async leave() {
    const d = this.data.detail, action = d.myRole === 'owner' ? 'dissolve' : 'leave';
    if (!await ui.confirm(action === 'leave' ? '退出小组' : '解散小组', '确认此操作？')) return;
    return this.mutate(async () => {
      await api.post('/api/groups/' + d.id + '/' + action, {});
      this.setData({ detail: null });
    });
  },
});
