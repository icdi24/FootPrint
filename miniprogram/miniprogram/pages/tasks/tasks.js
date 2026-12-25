const api = require('../../utils/api');
const ui = require('../../utils/page');

const PLAN_LABEL = { planned: '未启动', released: '进行中', done: '已达成' };
const BG_STATUS = { active: '推进中', done: '已达成', archived: '已归档' };

Page({
  data: {
    entryKind: 'todo',
    todoFilter: 'open', // open | all | done
    allTodos: [],
    todos: [],
    bigGoals: [],
    loading: true,
    error: '',
    busy: false,
    editor: null,
    detail: null,
    filterId: 0,
  },

  onLoad(options = {}) {
    this.setData({ entryKind: options.kind === 'big' ? 'big' : 'todo' });
    this.initialCreate = options.create === '1';
  },

  switchKind(e) {
    this.setData({ entryKind: e.currentTarget.dataset.kind, detail: null, filterId: 0 });
    this.load();
  },

  setTodoFilter(e) {
    this.setData({ todoFilter: e.currentTarget.dataset.filter });
    this.applyTodoFilter();
  },

  onShow() { if (ui.signedIn()) this.load(); },

  applyTodoFilter() {
    const f = this.data.todoFilter;
    const filtered = (this.data.allTodos || []).filter((x) => {
      if (this.data.filterId && Number(x.bigGoalId) !== Number(this.data.filterId)) return false;
      if (f === 'open') return !x.done;
      if (f === 'done') return !!x.done;
      return true;
    });
    this.setData({ todos: filtered });
  },

  async load() {
    this.setData({ loading: true, error: '' });
    try {
      const [t, b] = await Promise.all([api.get('/api/todos?include_done=1'), api.get('/api/biggoals')]);
      const bigGoals = (b.bigGoals || []).map((g) => ({
        ...g,
        pct: Math.max(0, Math.min(100, Number(g.progress) || 0)),
        statusText: BG_STATUS[g.status] || g.status,
      }));
      this.setData({ allTodos: t.todos || [], bigGoals });
      this.applyTodoFilter();
      if (this.data.detail && this.data.detail.bigGoal) {
        const refreshed = await api.get('/api/biggoals/' + this.data.detail.bigGoal.id);
        this.setData({ detail: this.decorateBigDetail(refreshed) });
      }
      if (this.initialCreate) {
        this.initialCreate = false;
        this.create({ currentTarget: { dataset: { kind: this.data.entryKind } } });
      }
    } catch (e) {
      this.setData({ error: e.message });
    } finally {
      this.setData({ loading: false });
    }
  },

  decorateBigDetail(d) {
    if (!d || !d.bigGoal) return null;
    const bg = d.bigGoal;
    return {
      ...d,
      bigGoal: {
        ...bg,
        pct: Math.max(0, Math.min(100, Number(bg.progress) || 0)),
        statusText: BG_STATUS[bg.status] || bg.status,
      },
      chain: (d.chain || []).map((g) => ({
        ...g,
        planLabel: PLAN_LABEL[g.plan_status] || g.status || '未启动',
      })),
    };
  },

  async mutate(action) {
    if (this.data.busy) return;
    this.setData({ busy: true, error: '' });
    try {
      await action();
      await this.load();
    } catch (e) {
      this.setData({ error: e.message });
    } finally {
      this.setData({ busy: false });
    }
  },

  create(e) {
    this.setData({
      editor: {
        kind: e.currentTarget.dataset.kind,
        title: '', emoji: '🏔️', note: '', description: '',
        estimated_minutes: 30, big_goal_id: this.data.filterId || '', due_date: '',
      },
    });
  },

  edit(e) {
    const t = this.data.allTodos.find((x) => x.id === Number(e.currentTarget.dataset.id));
    if (t) {
      this.setData({
        editor: {
          kind: 'todo', id: t.id, title: t.title, note: t.note,
          estimated_minutes: t.estimatedMinutes, big_goal_id: t.bigGoalId || '', due_date: t.dueDate || '',
        },
      });
    }
  },

  field(e) { this.setData({ ['editor.' + e.currentTarget.dataset.field]: e.detail.value }); },
  close() { this.setData({ editor: null }); },
  noop() {},

  save() {
    const f = this.data.editor;
    if (!f || !f.title.trim()) return this.setData({ error: '请填写名称' });
    const body = f.kind === 'big'
      ? { title: f.title.trim(), emoji: f.emoji || '🏔️', description: f.description }
      : {
        title: f.title.trim(),
        note: f.note,
        estimated_minutes: Number(f.estimated_minutes),
        big_goal_id: f.big_goal_id || '',
        date_tag: f.due_date ? 'date' : 'anytime',
        due_date: f.due_date || '',
      };
    return this.mutate(async () => {
      const path = '/api/' + (f.kind === 'big' ? 'biggoals' : 'todos');
      if (f.id) await api.patch(path + '/' + f.id, body);
      else await api.post(path, body);
      this.close();
    });
  },

  toggle(e) {
    const t = this.data.allTodos.find((x) => x.id === Number(e.currentTarget.dataset.id));
    if (t) return this.mutate(() => api.patch('/api/todos/' + t.id, { done: !t.done }));
  },

  async remove(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (await ui.confirm('删除待办', '确认软删除此待办？')) {
      return this.mutate(() => api.del('/api/todos/' + id));
    }
  },

  async openBig(e) {
    try {
      const detail = await api.get('/api/biggoals/' + e.currentTarget.dataset.id);
      this.setData({ detail: this.decorateBigDetail(detail), filterId: detail.bigGoal.id });
      this.applyTodoFilter();
    } catch (err) {
      this.setData({ error: err.message });
    }
  },

  async unbindStep(e) {
    const bgId = this.data.detail?.bigGoal?.id;
    const goalId = Number(e.currentTarget.dataset.id);
    if (!bgId || !goalId) return;
    if (!await ui.confirm('移出路线', '目标本身保留，仅不再挂在此主线路线上，确认？')) return;
    return this.mutate(() => api.del(`/api/biggoals/${bgId}/goals/${goalId}`));
  },

  all() { this.setData({ detail: null, filterId: 0 }); this.applyTodoFilter(); },

  editBig() {
    const b = this.data.detail.bigGoal;
    this.setData({ editor: { kind: 'big', id: b.id, emoji: b.emoji || '🏔️', title: b.title, description: b.description } });
  },

  openGoal(e) { wx.navigateTo({ url: '/pages/goal-detail/goal-detail?id=' + e.currentTarget.dataset.id }); },
  schedule() { wx.switchTab({ url: '/pages/schedule/schedule' }); },
});
