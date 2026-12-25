const tabbar = require('../../utils/tabbar');
const api = require('../../utils/api');
const auth = require('../../utils/auth');

const FREQ_LABEL = { daily: '每日', weekly: '每周', weekdays: '指定星期' };
const STATUS_LABEL = { draft: '草稿', active: '进行中', reviewing: '待验收', achieved: '已达成', abandoned: '已放弃' };
const CHECKIN_STATUS_LABEL = { credited: '已入账', revoked: '已撤销', rejected: '已驳回' };
const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

function shanghaiToday() {
  return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
}

function addDays(iso, delta) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function mondayOf(iso) {
  const d = new Date(iso + 'T12:00:00Z');
  const wd = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() - (wd === 0 ? 6 : wd - 1));
  return d.toISOString().slice(0, 10);
}

function isWeekResponse(res) {
  return !!(res && typeof res.weekStart === 'string' && Array.isArray(res.goals));
}

function isMonthResponse(res) {
  return !!(res && typeof res.month === 'string' && Array.isArray(res.goals));
}

function isCreditedCheckin(c) {
  return !!(c && c.status === 'credited');
}

function decorateCheckin(c) {
  const status = (c && c.status) || '';
  const isCredited = status === 'credited';
  const statusLabel = CHECKIN_STATUS_LABEL[status] || status;
  return {
    ...c,
    status,
    isCredited,
    statusLabel,
    pointsText: isCredited ? `+${c.points} 分` : '未计分',
  };
}

function buildMonthCells(ym, checkMap, today) {
  const [y, m] = ym.split('-').map(Number);
  const firstDow = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const totalDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push({ empty: true, key: 'e' + i });
  for (let d = 1; d <= totalDays; d++) {
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const list = checkMap.get(iso) || [];
    cells.push({
      key: iso,
      date: iso,
      day: d,
      count: list.length,
      checked: list.length > 0,
      isToday: iso === today,
    });
  }
  return cells;
}

function extractDoneRecordsFromGoals(goals, dailyById) {
  const map = new Map();
  for (const mg of goals || []) {
    const def = dailyById.get(Number(mg.id));
    for (const c of mg.cells || []) {
      if (c.state !== 'done' || !c.date) continue;
      if (!map.has(c.date)) map.set(c.date, []);
      map.get(c.date).push({
        id: `${mg.id}:${c.date}`,
        goal_id: Number(mg.id),
        check_date: c.date,
        status: 'credited',
        points: Number(c.points) || 0,
        duration_min: (def && Number(def.duration_min)) || 0,
        goalTitle: mg.title || (def && def.title) || '日常目标',
        goalEmoji: mg.emoji || (def && def.emoji) || '🎯',
      });
    }
  }
  return map;
}

Page({
  data: {
    loading: true,
    guest: false,
    pane: null,
    zones: [],
    running: 0,
    reviewing: 0,
    weekDone: 0,
    goals: [],
    daily: [],
    filteredDaily: [],
    stage: [],
    filteredStage: [],
    // 日 / 周 / 月 分层日历与筛选
    calMode: 'week', // day | week | month
    calAnchor: shanghaiToday(),
    calMonth: shanghaiToday().slice(0, 7),
    calLabel: '',
    weekHeaders: [],
    weekRows: [],
    monthCells: [],
    selectedDay: shanghaiToday(),
    selectedDayRecords: [],
    statusFilter: 'all', // all | active | ended
    // 新建表单
    showForm: false,
    formType: 'daily',
    form: {},
    freqOptions: ['daily', 'weekly', 'weekdays'],
    freqLabel: FREQ_LABEL,
    saving: false,
    error: '',
    // 页内快捷打卡弹层
    checkinModal: null,
    // 页内目标详情弹层
    detailModal: null,
    // 页内主线预览弹层
    bigModal: null,
  },

  onShow() {
    tabbar.sync(this, 1);
    this.closed = false;
    if (!auth.getToken()) {
      this.serverToday = null;
      this.weekCache = new Map();
      this.monthCache = new Map();
      this.setData({
        guest: true, loading: false, pane: null, showForm: false, checkinModal: null, detailModal: null, bigModal: null,
        goals: [], daily: [], filteredDaily: [], stage: [], filteredStage: [],
        weekRows: [], monthCells: [], selectedDayRecords: [],
        running: 0, reviewing: 0, weekDone: 0,
      });
      this.buildBoard([], []);
      return;
    }
    this.setData({ guest: false });
    this.load();
  },

  onUnload() {
    this.closed = true;
    this.previewSeq = (this.previewSeq || 0) + 1;
    this.loadSeq = (this.loadSeq || 0) + 1;
    this.calSeq = (this.calSeq || 0) + 1;
  },

  async load() {
    const seq = (this.loadSeq = (this.loadSeq || 0) + 1);
    try {
      const token = auth.getToken();
      const calMonth = this.data.calMonth || shanghaiToday().slice(0, 7);
      const [res, todos, big, curWeekRes, monthRes] = await Promise.all([
        api.get('/api/goals'),
        api.get('/api/todos?include_done=1'),
        api.get('/api/biggoals'),
        api.get('/api/goals/week').catch(() => null),
        api.get(`/api/goals/month?month=${calMonth}`).catch(() => null),
      ]);
      if (this.closed || seq !== this.loadSeq || token !== auth.getToken()) return;

      const curWeek = isWeekResponse(curWeekRes) ? curWeekRes : null;
      const curMonth = isMonthResponse(monthRes) ? monthRes : null;
      const today = (curWeek && curWeek.today) || (curMonth && curMonth.today) || shanghaiToday();
      this.serverToday = today;
      this.weekCache = new Map();
      this.monthCache = new Map();
      if (curWeek) this.weekCache.set(curWeek.weekStart, curWeek);
      if (curMonth) this.monthCache.set(curMonth.month, curMonth);

      const selectedWeekStart = mondayOf(this.data.calAnchor || today);
      if (selectedWeekStart && (!curWeek || selectedWeekStart !== curWeek.weekStart)) {
        const extraWeek = await api.get(`/api/goals/week?start=${selectedWeekStart}`).catch(() => null);
        if (this.closed || seq !== this.loadSeq || token !== auth.getToken()) return;
        if (isWeekResponse(extraWeek)) this.weekCache.set(extraWeek.weekStart, extraWeek);
      }

      const selectedDayMonth = (this.data.selectedDay || today).slice(0, 7);
      if (selectedDayMonth && !this.monthCache.has(selectedDayMonth)) {
        const extraMonth = await api.get(`/api/goals/month?month=${selectedDayMonth}`).catch(() => null);
        if (this.closed || seq !== this.loadSeq || token !== auth.getToken()) return;
        if (isMonthResponse(extraMonth)) this.monthCache.set(extraMonth.month, extraMonth);
      }

      const todayDoneIds = new Set();
      const weeklyProgressMap = new Map();
      let weekCheckinDone = 0;

      if (curWeek) {
        let computedDone = 0;
        for (const wg of curWeek.goals) {
          if (wg.weeklyProgress) weeklyProgressMap.set(Number(wg.id), wg.weeklyProgress);
          for (const c of wg.cells || []) {
            if (c.state === 'done') {
              computedDone += 1;
              if (c.date === today) todayDoneIds.add(Number(wg.id));
            }
          }
        }
        weekCheckinDone = Number.isFinite(Number(curWeek.weekDone)) ? Number(curWeek.weekDone) : computedDone;
      } else if (curMonth) {
        const wkStart = mondayOf(today);
        const wkEnd = addDays(wkStart, 6);
        for (const mg of curMonth.goals) {
          for (const c of mg.cells || []) {
            if (c.state === 'done') {
              if (c.date === today) todayDoneIds.add(Number(mg.id));
              if (c.date >= wkStart && c.date <= wkEnd) weekCheckinDone += 1;
            }
          }
        }
      }

      const weekStart = (curWeek && curWeek.weekStart) || mondayOf(today);
      const decorated = (res.goals || []).map((g) => ({
        ...g,
        streak: g.streak_count || 0,
        statusLabel: STATUS_LABEL[g.status] || g.status,
        checkedToday: todayDoneIds.has(Number(g.id)),
        weeklyProgress: weeklyProgressMap.get(Number(g.id)) || null,
      }));
      const daily = decorated.filter((g) => g.type !== 'stage');
      const stage = decorated.filter((g) => g.type === 'stage');
      const bigGoals = (big.bigGoals || []).map((b) => ({
        ...b,
        pct: Math.max(0, Math.min(100, Number(b.progress) || 0)),
      }));
      const todoList = (todos && todos.todos) || [];
      this.setData({
        loading: false,
        goals: res.goals || [],
        daily,
        stage,
        running: daily.filter((g) => g.status === 'active').length + stage.filter((g) => g.status === 'active').length + bigGoals.length,
        reviewing: stage.filter((g) => g.status === 'reviewing').length,
        weekDone: weekCheckinDone + this.countWeekTodos(todoList, weekStart),
      });
      this.buildBoard(todoList, bigGoals);
      this.refreshCalendar();
    } catch (e) {
      if (!this.closed && seq === this.loadSeq) {
        this.setData({ loading: false });
        wx.showToast({ title: e.message || '加载失败', icon: 'none' });
      }
    }
  },

  countWeekTodos(todos, weekStart) {
    const start = Date.parse(`${weekStart}T00:00:00+08:00`);
    const end = start + 7 * 86400000;
    return (todos || []).filter((t) => {
      if (!t || !t.done || !t.doneAt) return false;
      const ts = Date.parse(t.doneAt);
      return Number.isFinite(ts) && ts >= start && ts < end;
    }).length;
  },

  buildBoard(todos, big) {
    const spec = [
      ['commission', '自由委托', '打勾只标记完成 · 不计积分', '贴一张', '公告板空着，贴一张要做的事', todos.filter((t) => !t.done)],
      ['daily', '每日修行', '积分只来自打卡', '新修行', '还没立修行，先定一个每天能做的', this.data.daily.filter((g) => g.status === 'active')],
      ['bounty', '阶段悬赏', '只能提交验收 · 由对方判定', '挂悬赏', '还没有悬赏，阶段成果放这儿', this.data.stage.filter((g) => ['active', 'draft', 'reviewing'].includes(g.status))],
      ['mainline', '长期主线', '只读进度 · 详情里拆解', '立主线', '还没有主线，写一件长远想做的事', big],
    ];
    this.setData({
      zones: spec.map(([key, title, note, add, empty, list]) => ({
        key, title, note, add, empty, total: list.length, items: list.slice(0, 4),
      })),
    });
  },

  async ensureCalendarRange() {
    if (!auth.getToken() || this.closed) return;
    const seq = (this.calSeq = (this.calSeq || 0) + 1);
    const token = auth.getToken();
    const today = this.serverToday || shanghaiToday();
    const anchor = this.data.calAnchor || today;
    const calMonth = this.data.calMonth || today.slice(0, 7);
    const selectedDay = this.data.selectedDay || today;
    const weekStart = mondayOf(anchor);
    const selectedMonth = selectedDay.slice(0, 7);
    if (!this.weekCache) this.weekCache = new Map();
    if (!this.monthCache) this.monthCache = new Map();

    const jobs = [];
    if (!this.weekCache.has(weekStart)) {
      jobs.push(
        api.get(`/api/goals/week?start=${weekStart}`).then((r) => {
          if (isWeekResponse(r)) this.weekCache.set(r.weekStart, r);
        }).catch(() => null),
      );
    }
    if (!this.monthCache.has(calMonth)) {
      jobs.push(
        api.get(`/api/goals/month?month=${calMonth}`).then((r) => {
          if (isMonthResponse(r)) this.monthCache.set(r.month, r);
        }).catch(() => null),
      );
    }
    if (selectedMonth && selectedMonth !== calMonth && !this.monthCache.has(selectedMonth)) {
      jobs.push(
        api.get(`/api/goals/month?month=${selectedMonth}`).then((r) => {
          if (isMonthResponse(r)) this.monthCache.set(r.month, r);
        }).catch(() => null),
      );
    }
    if (jobs.length) {
      await Promise.all(jobs);
      if (this.closed || seq !== this.calSeq || token !== auth.getToken()) return;
      this.refreshCalendar();
    }
  },

  refreshCalendar() {
    const today = this.serverToday || shanghaiToday();
    const mode = this.data.calMode || 'week';
    const anchor = this.data.calAnchor || today;
    const calMonth = this.data.calMonth || today.slice(0, 7);
    const filter = this.data.statusFilter || 'all';
    const matchFilter = (g) => filter === 'all' || (filter === 'active' ? g.status === 'active' : g.status !== 'active');
    const filteredDaily = this.data.daily.filter(matchFilter);
    const filteredStage = this.data.stage.filter(matchFilter);
    const dailyById = new Map(this.data.daily.map((g) => [Number(g.id), g]));

    const mon = mondayOf(anchor);
    const weekDates = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
    const weekData = this.weekCache ? this.weekCache.get(mon) : null;
    const weekGoalMap = new Map(((weekData && weekData.goals) || []).map((g) => [Number(g.id), g]));
    const weekHeaders = weekDates.map((iso, i) => ({
      date: iso,
      label: WEEK_LABELS[i],
      day: Number(iso.slice(8)),
      isToday: iso === today,
    }));
    const weekRows = filteredDaily.map((g) => {
      const wg = weekGoalMap.get(Number(g.id));
      const cellByDate = new Map(((wg && wg.cells) || []).map((c) => [c.date, c]));
      return {
        id: g.id,
        emoji: g.emoji || '🎯',
        title: g.title,
        streak: g.streak,
        weeklyProgress: (wg && wg.weeklyProgress) || g.weeklyProgress || null,
        cells: weekDates.map((iso) => {
          const cell = cellByDate.get(iso);
          return {
            date: iso,
            done: !!(cell && cell.state === 'done'),
            state: cell ? cell.state : 'off',
            points: cell ? (Number(cell.points) || 0) : 0,
            isToday: iso === today,
          };
        }),
      };
    });

    const monthData = this.monthCache ? this.monthCache.get(calMonth) : null;
    const monthCheckMap = extractDoneRecordsFromGoals(monthData && monthData.goals, dailyById);
    const monthCells = buildMonthCells(calMonth, monthCheckMap, today);

    const selectedDay = this.data.selectedDay || today;
    const selectedMonth = selectedDay.slice(0, 7);
    const selectedMonthData = this.monthCache ? this.monthCache.get(selectedMonth) : null;
    let selectedDayRecords = [];
    if (selectedMonthData) {
      const selMap = selectedMonth === calMonth
        ? monthCheckMap
        : extractDoneRecordsFromGoals(selectedMonthData.goals, dailyById);
      selectedDayRecords = selMap.get(selectedDay) || [];
    } else {
      const selWeekData = this.weekCache ? this.weekCache.get(mondayOf(selectedDay)) : null;
      if (selWeekData) {
        selectedDayRecords = extractDoneRecordsFromGoals(selWeekData.goals, dailyById).get(selectedDay) || [];
      }
    }

    const calLabel = mode === 'day'
      ? anchor
      : mode === 'week'
        ? `${weekDates[0].slice(5)} ~ ${weekDates[6].slice(5)}`
        : `${calMonth.slice(0, 4)} 年 ${Number(calMonth.slice(5, 7))} 月`;

    this.setData({
      filteredDaily,
      filteredStage,
      calLabel,
      weekHeaders,
      weekRows,
      monthCells,
      selectedDayRecords,
    });
  },

  setCalMode(e) {
    this.setData({ calMode: e.currentTarget.dataset.mode });
    this.refreshCalendar();
    return this.ensureCalendarRange();
  },

  stepCal(e) {
    const step = Number(e.currentTarget.dataset.step);
    const mode = this.data.calMode;
    const today = this.serverToday || shanghaiToday();
    if (mode === 'month') {
      const [y, m] = (this.data.calMonth || today.slice(0, 7)).split('-').map(Number);
      const d = new Date(Date.UTC(y, m - 1 + step, 1));
      const calMonth = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const selectedDay = calMonth === today.slice(0, 7) ? today : `${calMonth}-01`;
      this.setData({ calMonth, selectedDay, calAnchor: selectedDay });
    } else {
      const delta = mode === 'week' ? step * 7 : step;
      const calAnchor = addDays(this.data.calAnchor || today, delta);
      this.setData({ calAnchor, selectedDay: calAnchor, calMonth: calAnchor.slice(0, 7) });
    }
    this.refreshCalendar();
    return this.ensureCalendarRange();
  },

  goTodayCal() {
    const today = this.serverToday || shanghaiToday();
    this.setData({ calAnchor: today, calMonth: today.slice(0, 7), selectedDay: today });
    this.refreshCalendar();
    return this.ensureCalendarRange();
  },

  selectCalDay(e) {
    const date = e.currentTarget.dataset.date;
    if (!date) return;
    this.setData({ selectedDay: date });
    this.refreshCalendar();
    return this.ensureCalendarRange();
  },

  setStatusFilter(e) {
    this.setData({ statusFilter: e.currentTarget.dataset.filter });
    this.refreshCalendar();
  },

  backBoard() { this.setData({ pane: null }); this.load(); },

  enterZone(e) {
    if (this.data.guest) return this.selectComponent('#lizi').open();
    const zone = e.currentTarget.dataset.zone;
    if (zone === 'commission' || zone === 'mainline') {
      return wx.navigateTo({ url: '/pages/tasks/tasks?kind=' + (zone === 'mainline' ? 'big' : 'todo') + (e.currentTarget.dataset.create ? '&create=1' : '') });
    }
    this.setData({ pane: zone });
    if (e.currentTarget.dataset.create) {
      this.openForm({ currentTarget: { dataset: { type: zone === 'bounty' ? 'stage' : 'daily' } } });
    }
  },

  entry(e) {
    const zone = e.currentTarget.dataset.zone;
    if (zone === 'daily' || zone === 'bounty') return this.openInlineDetail(e);
    if (zone === 'mainline') return this.openBigModal(e);
    this.enterZone(e);
  },

  // 公告板卡片快捷动作：完成自由委托（不计积分）
  async quickDoneTodo(e) {
    if (this.data.saving || this.data.guest) return;
    const id = Number(e.currentTarget.dataset.id);
    this.setData({ saving: true });
    try {
      await api.patch('/api/todos/' + id, { done: true });
      wx.showToast({ title: '已完成委托', icon: 'success' });
      await this.load();
    } catch (err) {
      wx.showToast({ title: err.message || '操作失败', icon: 'none' });
    } finally {
      this.setData({ saving: false });
    }
  },

  // 公告板卡片快捷动作：排入今天日程
  async quickSchedule(e) {
    if (this.data.saving || this.data.guest) return;
    const { zone, id, title, minutes } = e.currentTarget.dataset;
    const source_type = zone === 'commission' ? 'todo' : 'daily';
    this.setData({ saving: true });
    try {
      const now = new Date(Date.now() + 8 * 3600000);
      const startMin = Math.max(420, Math.min(1380, Math.ceil((now.getUTCHours() * 60 + now.getUTCMinutes()) / 15) * 15));
      await api.post('/api/schedule/blocks', {
        block_date: this.serverToday || shanghaiToday(),
        start_min: startMin,
        duration_min: Math.max(15, Math.min(120, Number(minutes) || 30)),
        source_type,
        source_id: Number(id),
        title: title || '安排',
      });
      wx.showToast({ title: '已排入今日日程', icon: 'success' });
    } catch (err) {
      wx.showToast({ title: err.message || '排入失败', icon: 'none' });
    } finally {
      this.setData({ saving: false });
    }
  },

  // 页内打卡弹层（替代跳转独立页，保留原 15/30/45/60 + ±5 + 服务端积分预览）
  openQuickCheckin(e) {
    if (this.data.guest) return this.selectComponent('#lizi').open();
    const id = Number(e.currentTarget.dataset.id);
    const listGoal = this.data.daily.find((x) => Number(x.id) === id);
    const goal = listGoal || this.data.detailModal?.goal;
    if (!goal) return;
    const alreadyChecked = !!(
      (listGoal && listGoal.checkedToday)
      || (this.data.detailModal && Number(this.data.detailModal.goal?.id) === id && this.data.detailModal.checkedToday)
    );
    if (alreadyChecked) {
      wx.showToast({ title: '今日已打卡', icon: 'none' });
      return;
    }
    const duration = Number(goal.duration_min) || 30;
    this.setData({
      detailModal: null,
      checkinModal: {
        goal,
        duration,
        durationNote: '',
        evidenceText: '',
        previewPoints: goal.perCheckinPoints || 0,
        submitting: false,
        error: '',
      },
    });
    this.refreshCheckinPreview(goal, duration);
  },

  closeQuickCheckin() {
    if (this.data.checkinModal?.submitting) return;
    this.previewSeq = (this.previewSeq || 0) + 1;
    this.setData({ checkinModal: null });
  },

  setCheckinDuration(e) {
    const m = this.data.checkinModal;
    if (!m) return;
    const raw = e.currentTarget.dataset.minutes !== undefined
      ? Number(e.currentTarget.dataset.minutes)
      : e.currentTarget.dataset.step !== undefined
        ? m.duration + Number(e.currentTarget.dataset.step)
        : Number(e.detail.value);
    const duration = Math.max(1, Math.min(1440, Number(raw) || 0));
    const base = Number(m.goal?.duration_min) || 30;
    const durationNote = duration / base > 1.5
      ? `比设定时长多了 ${duration - base} 分钟，按实际填就好`
      : duration > 0 && duration / base < 0.5
        ? '比设定时长少了一半，对方看得见哦'
        : '';
    this.setData({ 'checkinModal.duration': duration, 'checkinModal.durationNote': durationNote, 'checkinModal.error': '' });
    this.refreshCheckinPreview(m.goal, duration);
  },

  onCheckinEvidence(e) {
    this.setData({ 'checkinModal.evidenceText': e.detail.value });
  },

  async refreshCheckinPreview(goal, duration) {
    if (!goal) return;
    const seq = (this.previewSeq = (this.previewSeq || 0) + 1);
    const token = auth.getToken();
    try {
      const res = await api.post('/api/points/preview', {
        freq_mode: goal.freq_mode,
        freq_n: goal.freq_n,
        weekdays: goal.weekdays,
        duration_min: duration,
        difficulty: goal.difficulty,
        window_start: goal.window_start,
        window_end: goal.window_end,
        custom_points: goal.custom_points,
      });
      if (!this.closed && seq === this.previewSeq && token === auth.getToken() && this.data.checkinModal) {
        this.setData({ 'checkinModal.previewPoints': res.points });
      }
    } catch (e) {}
  },

  async submitQuickCheckin() {
    const m = this.data.checkinModal;
    if (!m || m.submitting) return;
    if (!m.duration || m.duration < 1) return this.setData({ 'checkinModal.error': '时长需大于 0' });
    const token = auth.getToken();
    this.setData({ 'checkinModal.submitting': true, 'checkinModal.error': '' });
    try {
      const res = await api.post(`/api/goals/${m.goal.id}/checkin`, {
        duration_min: m.duration,
        evidence_text: (m.evidenceText || '').trim(),
      });
      if (this.closed || token !== auth.getToken()) return;
      this.setData({ checkinModal: null });
      wx.showToast({ title: `+${res.points || 0} 分`, icon: 'success' });
      await this.load();
    } catch (err) {
      if (!this.closed && token === auth.getToken()) {
        this.setData({ 'checkinModal.error': err.message || '打卡失败', 'checkinModal.submitting': false });
        if (err && err.status === 409) await this.load();
      }
    }
  },

  // 页内目标详情弹层（带完整月历，仅 credited 计入打卡与点亮，保留 revoked/rejected 历史）
  async openInlineDetail(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!id) return;
    const token = auth.getToken();
    try {
      const res = await api.get(`/api/goals/${id}`);
      if (this.closed || token !== auth.getToken()) return;
      const g = res.goal || {};
      const checks = (res.monthCheckins || []).map(decorateCheckin);
      const creditedChecks = checks.filter(isCreditedCheckin);
      const creditedMap = new Map();
      for (const c of creditedChecks) {
        const d = c.check_date || c.date;
        if (d) creditedMap.set(d, [...(creditedMap.get(d) || []), c]);
      }
      const today = this.serverToday || shanghaiToday();
      const ym = today.slice(0, 7);
      const checkedToday = creditedChecks.some((c) => (c.check_date || c.date) === today);
      this.setData({
        detailModal: {
          goal: { ...g, streak: g.streak_count || 0, statusLabel: STATUS_LABEL[g.status] || g.status },
          monthCheckins: checks,
          creditedCount: creditedChecks.length,
          checkedToday,
          calMonth: ym,
          calCells: buildMonthCells(ym, creditedMap, today),
        },
      });
    } catch (err) {
      wx.showToast({ title: err.message || '读取失败', icon: 'none' });
    }
  },
  closeInlineDetail() { this.setData({ detailModal: null }); },

  async openBigModal(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!id) return;
    const token = auth.getToken();
    try {
      const d = await api.get(`/api/biggoals/${id}`);
      if (this.closed || token !== auth.getToken()) return;
      const bg = d.bigGoal || {};
      this.setData({
        bigModal: {
          ...d,
          bigGoal: { ...bg, pct: Math.max(0, Math.min(100, Number(bg.progress) || 0)) },
        },
      });
    } catch (err) {
      wx.showToast({ title: err.message || '读取失败', icon: 'none' });
    }
  },
  closeBigModal() { this.setData({ bigModal: null }); },

  goStage(e) {
    const id = Number(e.currentTarget.dataset.id);
    this.setData({ detailModal: null });
    wx.navigateTo({ url: `/pages/stage/stage?goalId=${id}` });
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
    this.setData({ detailModal: null });
    wx.navigateTo({ url: `/pages/goal-detail/goal-detail?id=${e.currentTarget.dataset.id}` });
  },
});
