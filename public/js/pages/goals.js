// 目标页（Tab2）· 两层架构：
//   第一层 = 唯一入口「像素 RPG 总览板」（自由委托 / 每日修行 / 阶段悬赏 / 长期主线 四区）
//   第二层 = 点区域标题或「查看全部」后的全屏详情子页面（顶部「← 返回总览」）
// 旧「日常目标 / 小目标 / 大目标 / 任务板」四个并列子 Tab 已彻底删除，
// 原有能力按《Tab1与Tab2体验重做执行计划》3.4.2 的 47 项映射表全部搬进第二层。
const GoalsPage = {
  weekStart: null,
  monthAnchor: null,
  calMonth: null,
  calOpen: true,
  viewMode: 'week',
  pane: null,          // null = 总览板；'commission' | 'daily' | 'bounty' | 'mainline' = 全屏详情
  paneState: { todoFilter: 'open', miniFilter: 'all', doneOpen: false },
  _pushed: false,      // 详情层是否已 pushState（浏览器返回键回总览）
  _cache: null,        // 最近一次拉到的四份数据（详情层操作后原地刷新用）
  _root: null,         // 当前挂载的页面容器

  async render(root) {
    this._root = root;
    if (App.isGuest()) {
      this.renderGuest(root);
      return;
    }
    if (!this.weekStart) this.weekStart = this._monday(new Date());
    this._bindPopstate();
    root.innerHTML = '<div class="page-loading">加载中…</div>';
    try {
      await this.draw(root);
    } catch (e) {
      root.innerHTML = `<div class="empty big"><div class="empty-emoji">😿</div><div>${UI.esc(e.message)}</div><button class="btn primary" id="retry">重试</button></div>`;
      root.querySelector('#retry').addEventListener('click', () => GoalsPage.render(root));
    }
  },

  // 浏览器返回键：详情层 → 总览（不改路由框架，只在页内维护 pane）
  _bindPopstate() {
    if (this._popBound) return;
    this._popBound = true;
    window.addEventListener('popstate', () => {
      if (!this.pane) { this._pushed = false; return; }
      const root = this._root && this._root.isConnected ? this._root : document.querySelector('.page');
      this.pane = null;
      this._pushed = false;
      if (root) this.draw(root);
    });
  },

  // 切底部 Tab 时由 app.js 不感知，这里用路由式重置：只有在「从总览进入详情」时才推历史
  _pushPane(pane) {
    this.pane = pane;
    if (!this._pushed) {
      try { history.pushState({ fpGoalsPane: pane }, ''); this._pushed = true; } catch (_) {}
    }
  },

  _monday(d) {
    const x = new Date(d);
    const w = x.getDay();
    x.setDate(x.getDate() - (w === 0 ? 6 : w - 1));
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  },

  // 游客视图（E1）：只展示四区总览板骨架，数据区为空，点任何入口都跳登录。
  renderGuest(root) {
    this._root = root;
    const Q = window.SCH_QB;
    root.innerHTML = `
      <header class="page-head goals-head">
        <div class="gp-head">
          <div class="gp-title">冒险公告板</div>
          <div class="gp-sub">四块木板，装下你所有的打算</div>
        </div>
      </header>
      <div class="qb-wrap">
        ${Q.statsBar({ running: 0, reviewing: 0, weekDone: 0 })}
        <div class="qb-cols">
          ${Q.ZONE_ORDER.map((z) => Q.zoneColumn(z, [], { emptyText: '登录后这里会出现你的条目' })).join('')}
        </div>
      </div>`;
    UI.guestGate(root);
  },

  /* ── 第一层：像素 RPG 总览板（唯一入口，进入即见） ─────────────── */
  async draw(root) {
    this._root = root;
    // 兜底：任何入口（refresh、深链、外部直接 draw）进来都不会因为没有 weekStart 而崩
    if (!this.weekStart) this.weekStart = this._monday(new Date());
    // 第二层：全屏详情子页面
    if (this.pane) { await this.drawPane(root); return; }
    return this.drawQuest(root);
  },

  /* ── 旧「日常目标」网格视图：函数体保留，现作为「每日修行详情」的网格段（B1–B10）──
     只渲染「周/月 切换 + 统计 + 周网格 / 月列表」，外层由 paneDaily 包壳。 */
  async drawDailyGrid(root) {
    const host = document.createElement('div');
    host.className = 'gp-grid-host';
    const cfg = await this._dailyGridData();
    if (!cfg) return;
    this._mountDailyGrid(host, cfg);
    root.appendChild(host);
  },

  // 周/月网格所需的全部数据（周或月的主接口 + 月历接口 + 目标定义）
  async _dailyGridData() {
    const isWeek = this.viewMode === 'week';
    if (!this.weekStart) this.weekStart = this._monday(new Date());
    if (!this.monthAnchor) this.monthAnchor = this.weekStart.slice(0, 7);
    const calMonth = this.calMonth || (isWeek ? this.weekStart.slice(0, 7) : this.monthAnchor);
    const mainUrl = isWeek ? `/api/goals/week?start=${this.weekStart}` : `/api/goals/month?month=${this.monthAnchor}`;
    // 日历纯前端：复用现有月接口拿每日打卡状态、现有目标列表拿频率定义，不改后端
    const [data, calMonthRes, goalDefsRes] = await Promise.all([
      api.get(mainUrl),
      (!isWeek && this.monthAnchor === calMonth)
        ? Promise.resolve(null)
        : api.get(`/api/goals/month?month=${calMonth}`).catch(() => null),
      api.get('/api/goals?type=daily').catch(() => null),
    ]);
    const calData = (!isWeek && this.monthAnchor === calMonth) ? data : calMonthRes;
    const goalDefs = (goalDefsRes && goalDefsRes.goals) || [];
    return { isWeek, calMonth, data, calData, goalDefs };
  },

  _mountDailyGrid(root, cfg) {
    const { isWeek, calMonth, data, calData, goalDefs } = cfg;
    const [y, m, d] = this.weekStart.split('-').map(Number);
    const today = data.today;
    const navLabel = isWeek ? `${m}月第${this._weekIndex(new Date(y, m - 1, d))}周` : `${Number(this.monthAnchor.slice(5, 7))}月`;
    const pts = isWeek ? data.weekPoints : data.monthPoints;
    const done = isWeek ? data.weekDone : data.monthDone;
    const expected = isWeek ? data.weekExpected : data.monthExpected;

    root.innerHTML = `
      <div class="gp-grid-bar">
        <div class="seg" id="seg">
          <button data-v="week" class="${isWeek ? 'on' : ''}">周</button>
          <button data-v="month" class="${!isWeek ? 'on' : ''}">月</button>
        </div>
        <div class="week-nav">
          <button class="nav-btn" id="prev">${window.icon('left')}</button>
          <span class="week-label" id="week-label">${navLabel}</span>
          <button class="nav-btn" id="next">${window.icon('right')}</button>
        </div>
      </div>

      ${this.calendarHtml(calData, goalDefs, today, calMonth)}

      <section class="grid-card">
        <div class="grid-stats">
          <div class="gs-item"><div class="gs-val">${UI.fmtNum(pts)}</div><div class="gs-label">${isWeek ? '周得分' : '月得分'}</div></div>
          <div class="gs-item"><div class="gs-val">${done}<span class="gs-dim">/${expected}</span></div><div class="gs-label">打卡人次</div></div>
          <div class="gs-item"><div class="gs-val">${data.goals.length}</div><div class="gs-label">进行中目标</div></div>
        </div>
        ${isWeek ? this.weekGrid(data, today) : this.monthList(data, today)}
      </section>
    `;

    const reloadGrid = () => (this.pane === 'daily' ? this._fillGrid() : this._refresh());
    root.querySelector('#seg').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      this.viewMode = b.dataset.v;
      reloadGrid();
    });
    root.querySelector('#prev').addEventListener('click', () => {
      if (this.viewMode === 'week') this.weekStart = this._shift(this.weekStart, -7);
      else this.monthAnchor = this._shiftMonth(this.monthAnchor, -1);
      reloadGrid();
    });
    root.querySelector('#next').addEventListener('click', () => {
      if (this.viewMode === 'week') this.weekStart = this._shift(this.weekStart, 7);
      else this.monthAnchor = this._shiftMonth(this.monthAnchor, 1);
      reloadGrid();
    });
    // 日历：折叠、翻月、回今天、点日期弹层（B6–B8）
    root.querySelector('#cal-toggle')?.addEventListener('click', () => {
      this.calOpen = !this.calOpen;
      reloadGrid();
    });
    root.querySelector('#cal-prev')?.addEventListener('click', () => {
      this.calMonth = this._shiftMonth(calMonth, -1);
      reloadGrid();
    });
    root.querySelector('#cal-next')?.addEventListener('click', () => {
      this.calMonth = this._shiftMonth(calMonth, 1);
      reloadGrid();
    });
    root.querySelector('#cal-today')?.addEventListener('click', () => {
      this.calMonth = today.slice(0, 7);
      reloadGrid();
    });
    root.querySelectorAll('.cal-cell').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.out) {           // 补位的上下月日期：只切月，不弹层
          this.calMonth = btn.dataset.date.slice(0, 7);
          reloadGrid();
          return;
        }
        this.daySheet(root, btn.dataset.date, calData, goalDefs, today);
      });
    });

    // 点格子：今天未打 → 打卡；已打 → 详情/撤销（B9 / B10）
    root.querySelectorAll('.cell[data-state="todo"], .cell[data-state="done"]').forEach((cell) => {
      const open = () => {
        const goal = data.goals.find((g) => g.id === Number(cell.dataset.goal));
        if (!goal) return;
        if (cell.dataset.state === 'todo') {
          CheckinSheet.open(goal, { onSuccess: () => this._refresh() });
        } else if (cell.dataset.state === 'done') {
          this.cellDetail(root, goal, cell.dataset.date);
        }
      };
      cell.setAttribute('role', 'button');
      cell.setAttribute('tabindex', '0');
      cell.addEventListener('click', open);
      cell.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
      });
    });

    // 点目标名 → 详情（B11）
    root.querySelectorAll('.grid-row .g-name, .month-row .g-name').forEach((el) => {
      const open = () => {
        const goal = data.goals.find((g) => g.id === Number(el.dataset.id));
        if (goal) GoalForm.openDetail(goal, { onChanged: () => this._refresh() });
      };
      el.setAttribute('role', 'button');
      el.setAttribute('tabindex', '0');
      el.addEventListener('click', open);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
      });
    });
  },

  _shift(s, n) {
    const d = new Date(s + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  },

  _shiftMonth(s, n) {
    const [y, m] = s.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    return d.toISOString().slice(0, 7);
  },

  _weekIndex(d) {
    const first = new Date(d.getFullYear(), d.getMonth(), 1);
    const firstMondayOffset = first.getDay() === 0 ? -6 : 1 - first.getDay();
    const dayOfYear = Math.floor((d - new Date(d.getFullYear(), 0, 1)) / 86400000) + 1;
    const firstMonday = Math.floor((first - new Date(d.getFullYear(), 0, 1)) / 86400000) + 1 + firstMondayOffset;
    if (firstMonday <= 1) {
      return Math.ceil((dayOfYear - (1 - firstMondayOffset)) / 7) || 1;
    }
    return Math.ceil((dayOfYear - firstMonday) / 7) + 1;
  },

  /* ═══════════════════════════════════════════════════════════
     第一层：像素 RPG 总览板（唯一入口）
     自由委托(todos) / 每日修行(daily) / 阶段悬赏(stage) / 长期主线(big)
     规则：每区最多 4 条精华卡 + 「进入详情 →」；区里就有快速创建 / 打勾 / 排入日程。
     红线：待办打勾只改完成态不写积分；小目标永不出现「通过」按钮。
     ═══════════════════════════════════════════════════════════ */
  async drawQuest(root) {
    const Q = window.SCH_QB;
    this._root = root;
    const data = await this._loadAll(root);
    if (!data) return;
    this._cache = data;
    const tList = data.todos.filter((t) => !t.done);
    const dList = data.daily.filter((g) => (g.status || 'active') === 'active');
    const sList = data.stage.filter((g) => g.status === 'active' || g.status === 'draft' || g.status === 'reviewing');
    const bList = data.big;

    root.innerHTML = `
      <header class="page-head goals-head gp-head-wrap">
        <div class="gp-head">
          <div class="gp-head-l">
            <div class="gp-title">冒险公告板</div>
            <div class="gp-sub">四块木板，装下你所有的打算</div>
          </div>
          <div class="gp-head-r">${Q.iconFor('sparkle')}</div>
        </div>
      </header>
      <div class="qb-wrap">
        <div class="qb-bunting" aria-hidden="true"></div>
        ${Q.statsBar(Q.summarize({ daily: data.daily, stage: data.stage, big: data.big, todos: data.todos, checks: data.checks, week: data.week, today: data.today }))}
        <div class="qb-cols">
          ${Q.zoneColumn('commission', tList, { limit: 4 })}
          ${Q.zoneColumn('daily', dList, { limit: 4 })}
          ${Q.zoneColumn('bounty', sList, { limit: 4 })}
          ${Q.zoneColumn('mainline', bList, { limit: 4 })}
        </div>
      </div>`;

    this._bindBoard(root, data);
    if (window.SCH_ENGINE) SCH_ENGINE.staggerIn(Array.from(root.querySelectorAll('.qb-card')), { step: 0.03 });
  },

  /* 五份数据统一加载（总览板与详情层共用；以 /api/goals/week 为本周与今日真实打卡口径） */
  async _loadAll(root) {
    try {
      const [todos, dailyGoals, stageGoals, bigGoals, weekRes] = await Promise.all([
        api.todos(true),
        api.get('/api/goals?type=daily').catch(() => ({ goals: [] })),
        api.get('/api/goals?type=stage').catch(() => ({ goals: [] })),
        api.get('/api/biggoals').catch(() => ({ bigGoals: [] })),
        api.get('/api/goals/week').catch(() => null),
      ]);
      const validWeek = weekRes && typeof weekRes.weekStart === 'string' && Array.isArray(weekRes.goals) ? weekRes : null;
      const today = (validWeek && validWeek.today) || (window.SCH_QB && SCH_QB.todayStr()) || '';
      const weekByGoal = new Map();
      const weekChecks = [];
      if (validWeek) {
        for (const wg of validWeek.goals) {
          weekByGoal.set(Number(wg.id), wg);
          for (const cell of (wg.cells || [])) {
            if (cell.state === 'done' && cell.date) {
              weekChecks.push({
                goal_id: Number(wg.id),
                date: cell.date,
                check_date: cell.date,
                status: 'credited',
                points: Number(cell.points) || 0,
              });
            }
          }
        }
      }
      const daily = ((dailyGoals && dailyGoals.goals) || []).map((g) => {
        const wg = weekByGoal.get(Number(g.id));
        const todayCell = wg && Array.isArray(wg.cells) ? wg.cells.find((c) => c.date === today) : null;
        return {
          ...g,
          checkedToday: !!(todayCell && todayCell.state === 'done'),
          weeklyProgress: (wg && wg.weeklyProgress) || null,
        };
      });
      return {
        todos: (todos && todos.todos) || [],
        daily,
        stage: (stageGoals && stageGoals.goals) || [],
        big: (bigGoals && bigGoals.bigGoals) || [],
        checks: weekChecks,
        week: validWeek,
        today,
      };
    } catch (e) {
      if (root) {
        root.innerHTML = `<div class="empty big"><div class="empty-emoji">😿</div><div>${UI.esc(e.message)}</div><button class="btn primary" id="retry">重试</button></div>`;
        root.querySelector('#retry')?.addEventListener('click', () => this.draw(root));
      }
      return null;
    }
  },

  // 详情层内部刷新：不回到总览，原地重画当前 pane
  _refresh() {
    const root = this._root && this._root.isConnected ? this._root : document.querySelector('.page');
    if (!root) return;
    this.draw(root);
  },

  /* ── 总览板事件：区头进详情 / 快速创建 / 打勾 / 排日程 / 打卡 / 提交验收 ── */
  _bindBoard(root, data) {
    const push = (zone) => { this._pushPane(zone); this.draw(root); };
    root.querySelectorAll('.qb-col-head').forEach((head) => {
      const go = () => push(head.closest('.qb-col').dataset.kind);
      head.addEventListener('click', go);
      head.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });
    root.querySelectorAll('[data-zone][data-create]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._quickCreate(btn.dataset.zone);
      });
    });
    root.querySelectorAll('.qb-more').forEach((btn) => {
      btn.addEventListener('click', () => push(btn.dataset.zone));
    });
    root.querySelectorAll('.qb-card').forEach((cardEl) => {
      const act = (e) => {
        const btn = e.target.closest('.qc-mini-btn[data-act]');
        if (!btn) return null;
        e.stopPropagation();
        return btn.dataset.act;
      };
      cardEl.addEventListener('click', (e) => {
        const a = act(e);
        const id = Number(cardEl.dataset.id);
        const kind = cardEl.dataset.kind;
        if (a === 'done') return this._toggleTodo(id, true);
        if (a === 'schedule') return this._schedule(kind, id, cardEl.dataset.title);
        if (a === 'checkin') return this._checkin(id);
        if (a === 'checked') return;
        if (a === 'submit') return this._submit(id);
        if (a === 'start') return this._start(id);
        if (a === 'open') return this._openDetail(kind, id);
        if (a === 'detail') { this._pushPane(window.SCH_QB.zoneOf(kind)); return this.draw(root); }
        if (e.target.closest('.qc-mini-btn')) return; // 其余按钮各自处理
        this._openDetail(kind, id);
      });
      cardEl.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        this._openDetail(cardEl.dataset.kind, Number(cardEl.dataset.id));
      });
    });
  },

  _quickCreate(zone) {
    const back = () => this._refresh();
    if (zone === 'commission') return this._todoForm(null, back);
    if (zone === 'daily') return GoalForm.open({ onSaved: back });
    if (zone === 'bounty') return StageGoalForm.open({ onSaved: back });
    if (zone === 'mainline') return BigGoalForm.open({ onSaved: back });
  },

  // 卡片「详情」：总览层的 daily / mini 直接开既有详情弹层；big 打开路线详情；todo 进详情页
  _openDetail(kind, id) {
    const c = this._cache || {};
    if (kind === 'todo') { this._pushPane('commission'); return this.draw(this._root); }
    if (kind === 'daily') {
      const g = (c.daily || []).find((x) => x.id === id);
      if (g) return GoalForm.openDetail(g, { onChanged: () => this._refresh() });
    }
    if (kind === 'mini') {
      const g = (c.stage || []).find((x) => x.id === id);
      if (g) return this.stageDetail(this._root, g);
    }
    if (kind === 'big') return BigGoalDetail.open(id, { onChanged: () => this._refresh() });
  },

  /* 待办打勾（只改完成态，绝不写积分 —— 红线 1） */
  async _toggleTodo(id, done) {
    try {
      await api.updateTodo(id, { done: !!done });
      UI.toast(done ? '已完成 ✓' : '已放回待办', 'ok');
      this._refresh();
    } catch (e) { UI.toast(e.message || '操作失败', 'err'); }
  },

  /* 排入日程：两端共用 SCH_ENGINE，找不到时回落到本地实现 */
  async _schedule(kind, id, title) {
    const E = window.SCH_ENGINE;
    if (!E) return;
    const c = this._cache || {};
    let start = E.snapMin(E.nowMin());
    let dur = 30;
    if (kind === 'todo') {
      const t = (c.todos || []).find((x) => x.id === id);
      if (t && t.estimatedMinutes) dur = Math.max(15, t.estimatedMinutes);
    } else if (kind === 'daily') {
      const g = (c.daily || []).find((x) => x.id === id);
      if (g) { if (g.window_start) start = E.hhmmToMin(g.window_start); if (g.duration_min) dur = g.duration_min; }
    }
    const srcMap = { todo: 'todo', daily: 'daily', mini: 'mini', big: 'custom' };
    try {
      await api.createBlock({ block_date: E.todayStr(), start_min: start, duration_min: dur, source_type: srcMap[kind] || 'custom', source_id: id, title });
      E.dust(window.innerWidth / 2, window.innerHeight / 2, { count: 8 });
      UI.toast(`已排入今天 ${E.minToHHMM(start)}`, 'ok');
    } catch (e) { UI.toast(e.message || '排入失败', 'err'); }
  },

  _checkin(id) {
    const c = this._cache || {};
    const g = (c.daily || []).find((x) => x.id === id);
    if (!g) return UI.toast('目标不存在', 'err');
    if (g.checkedToday) return UI.toast('今天已经打过卡了', 'ok');
    return CheckinSheet.open(g, { onSuccess: () => this._refresh() });
  },

  _submit(id) {
    const c = this._cache || {};
    const g = (c.stage || []).find((x) => x.id === id);
    if (!g) return UI.toast('目标不存在', 'err');
    const root = this._root || document.querySelector('.page');
    return this.submitSheet(root, g);
  },

  _start(id) {
    const c = this._cache || {};
    const g = (c.stage || []).find((x) => x.id === id);
    if (!g) return UI.toast('目标不存在', 'err');
    return this.startStage(this._root, g);
  },

  /* ═══════════════════════════════════════════════════════════
     第二层：全屏详情子页面
     ═══════════════════════════════════════════════════════════ */
  async drawPane(root) {
    const zone = this.pane;
    const data = await this._loadAll(root);
    if (!data) return;
    this._cache = data;
    const html = zone === 'commission' ? await this.paneCommission()
      : zone === 'daily' ? await this.paneDaily()
        : zone === 'bounty' ? this.paneBounty()
          : this.paneMainline();
    if (!html) return;
    root.innerHTML = html;
    this._bindPane(root, zone);
    if (window.SCH_ENGINE) SCH_ENGINE.staggerIn(Array.from(root.querySelectorAll('.qb-card, .qb-sheet')), { step: 0.03 });
  },

  _bindPane(root, zone) {
    root.querySelectorAll('[data-goals-back]').forEach((btn) => {
      btn.addEventListener('click', () => this._backToBoard());
    });
    if (zone === 'commission') return this._bindCommission(root);
    if (zone === 'daily') return this._bindDaily(root);
    if (zone === 'bounty') return this._bindBounty(root);
    return this._bindMainline(root);
  },

  _backToBoard() {
    const root = this._root && this._root.isConnected ? this._root : document.querySelector('.page');
    this.pane = null;
    if (this._pushed) { this._pushed = false; try { history.back(); } catch (_) {} }
    if (root) this.draw(root);
  },

  /* ── A. 自由委托详情：全部待办 / 筛选 / 完整字段编辑 / 已完成历史 ── */
  async paneCommission() {
    const Q = window.SCH_QB;
    const c = this._cache || { todos: [], big: [] };
    const st = this.paneState;
    const all = (c.todos || []).map((x) => Q.normItem(x, 'todo'));
    const open = all.filter((x) => !x.done);
    const done = all.filter((x) => x.done);
    const list = st.todoFilter === 'done' ? done : open;
    const bigName = (id) => {
      const b = (c.big || []).find((x) => Number(x.id) === Number(id));
      return b ? b.title : '';
    };
    const rows = list.length ? list.map((it, i) => {
      const real = (c.todos || []).find((x) => Number(x.id) === it.id) || it;
      const rel = it.bigGoalId ? bigName(it.bigGoalId) : '';
      return `<article class="qb-card qb-row${it.done ? ' is-done' : ''}" data-kind="todo" data-id="${it.id}" data-title="${Q.esc(it.title)}">
        <span class="qb-idx" aria-hidden="true">${i + 1}</span>
        <div class="qc-title"><span class="qc-emoji">${Q.esc(it.emoji)}</span><span class="qc-name">${Q.esc(it.title)}</span></div>
        <div class="qc-meta">${it.estimatedMinutes}′ · ${it.dueDate ? `截止 ${UI.fmtDate(it.dueDate)}` : '随时'}${rel ? ` · 主线：${Q.esc(rel)}` : ''}${it.done && real.doneAt ? ` · 完成于 ${UI.fmtTimeIso(real.doneAt)}` : ''}</div>
        ${it.note ? `<div class="qc-note">${Q.esc(it.note)}</div>` : ''}
        <div class="qc-actions">
          ${it.done
            ? '<button type="button" class="qc-mini-btn" data-act="undo">放回待办</button>'
            : '<button type="button" class="qc-mini-btn primary" data-act="done">✓ 完成</button>'}
          <button type="button" class="qc-mini-btn" data-act="edit">编辑</button>
          <button type="button" class="qc-mini-btn" data-act="schedule-pane">排入日程</button>
          <button type="button" class="qc-mini-btn danger" data-act="del">删除</button>
        </div>
      </article>`;
    }).join('') : Q.emptyBox(st.todoFilter === 'done' ? '还没有完成的委托' : '公告板空着', '点右上角「＋ 新委托」贴一张');

    const body = `
      ${Q.ruleStrip('这些是随时能做的杂事：<b>打勾只标记完成，不计积分</b>，也不进验收。想攒分请用「每日修行」打卡。', 'gold')}
      <div class="qb-toolbar">
        ${Q.segFilter([
    { v: 'open', label: '待办', n: open.length },
    { v: 'done', label: '已完成', n: done.length },
  ], st.todoFilter, 'todo-filter')}
      </div>
      <section class="qb-sheet">
        <header class="qb-sheet-head"><span>${Q.iconFor('doc')}</span><b>${st.todoFilter === 'done' ? '已完成' : '待办'}（${list.length}）</b></header>
        <div class="qb-list">${rows}</div>
      </section>`;

    return Q.paneShell({
      zone: 'commission',
      lead: `${Q.ZONES.commission.hint} · ${Q.ZONES.commission.board}`,
      topActions: '<button type="button" class="qc-mini-btn primary" data-act="new-todo">＋ 新委托</button>',
      body,
    });
  },

  _bindCommission(root) {
    root.querySelectorAll('[data-todo-filter]').forEach((btn) => {
      btn.addEventListener('click', () => { this.paneState.todoFilter = btn.dataset.todoFilter; this._refresh(); });
    });
    root.querySelector('[data-act="new-todo"]')?.addEventListener('click', () => this._todoForm(null, () => this._refresh()));
    root.querySelectorAll('.qb-row').forEach((row) => {
      const id = Number(row.dataset.id);
      const act = async (e) => {
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        e.stopPropagation();
        const a = btn.dataset.act;
        const c = this._cache || { todos: [] };
        const raw = (c.todos || []).find((x) => Number(x.id) === id);
        if (a === 'done') return this._toggleTodo(id, true);
        if (a === 'undo') return this._toggleTodo(id, false);
        if (a === 'edit') return this._todoForm(raw, () => this._refresh());
        if (a === 'schedule-pane') return this._schedule('todo', id, row.dataset.title);
        if (a === 'del') return this._deleteTodo(id);
      };
      row.addEventListener('click', act);
      row.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        const c = this._cache || { todos: [] };
        this._todoForm((c.todos || []).find((x) => Number(x.id) === id), () => this._refresh());
      });
    });
  },

  async _deleteTodo(id) {
    const yes = await UI.confirm('删除这条待办？<br/>只是软删除，记录不会真的消失。', { danger: true, okLabel: '删除' });
    if (!yes) return;
    try {
      await api.removeTodo(id);
      UI.toast('已删除', 'warn');
      this._refresh();
    } catch (e) { UI.toast(e.message || '删除失败', 'err'); }
  },

  /* A7：待办完整字段（截止日期 / 备注 / 预计时长 / 关联大目标） */
  _todoForm(raw, onDone) {
    const Q = window.SCH_QB;
    const editing = !!raw;
    const t = raw || { title: '', note: '', dateTag: 'anytime', dueDate: null, estimatedMinutes: 30, bigGoalId: null };
    const bigs = (this._cache && this._cache.big) || [];
    const body = document.createElement('div');
    body.className = 'goal-form qb-form';
    body.innerHTML = `
      <div class="gf-row">
        <label class="gf-label">${t.activityId ? '学院活动标题（只读）' : '要做的事'}</label>
        <input id="td-title" ${t.activityId ? 'readonly aria-label="学院活动标题（只读）"' : ''} maxlength="60" value="${Q.esc(t.title || '')}" placeholder="比如：把周报写完"/>
      </div>
      <div class="gf-row">
        <label class="gf-label">时间安排</label>
        <div class="freq-seg" id="td-tag">
          <button type="button" data-v="anytime" class="${(t.dateTag || 'anytime') === 'anytime' ? 'on' : ''}">随时</button>
          <button type="button" data-v="today" class="${t.dateTag === 'today' ? 'on' : ''}">今天</button>
          <button type="button" data-v="date" class="${t.dateTag === 'date' ? 'on' : ''}">指定日期</button>
        </div>
        <div class="gf-inline ${t.dateTag === 'date' ? '' : 'hidden'}" id="td-due-wrap">
          <label class="gf-label-xs">截止</label>
          <input id="td-due" type="date" value="${t.dueDate || ''}"/>
        </div>
      </div>
      <div class="gf-row">
        <label class="gf-label">预计时长（分钟，用于排进日程）</label>
        <div class="gf-inline">
          <button type="button" class="step-btn" id="td-dur-minus">−</button>
          <input id="td-dur" type="number" min="1" max="1440" value="${t.estimatedMinutes || 30}"/>
          <button type="button" class="step-btn" id="td-dur-plus">+</button>
        </div>
      </div>
      <div class="gf-row">
        <label class="gf-label">关联主线（可选）</label>
        <select id="td-big" class="qb-select">
          <option value="">不关联</option>
          ${bigs.map((b) => `<option value="${b.id}" ${Number(t.bigGoalId) === Number(b.id) ? 'selected' : ''}>${Q.esc(b.emoji || '🏔️')} ${Q.esc(b.title)}</option>`).join('')}
        </select>
      </div>
      <div class="gf-row">
        <label class="gf-label">备注（可选）</label>
        <textarea id="td-note" rows="2" maxlength="1000" placeholder="补充一点细节，将来自己好回忆">${Q.esc(t.note || '')}</textarea>
      </div>
    `;
    const tagSeg = body.querySelector('#td-tag');
    tagSeg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      tagSeg.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      body.querySelector('#td-due-wrap').classList.toggle('hidden', b.dataset.v !== 'date');
    });
    body.querySelector('#td-dur-minus').addEventListener('click', () => {
      const i = body.querySelector('#td-dur');
      i.value = Math.max(1, (Number(i.value) || 30) - 5);
    });
    body.querySelector('#td-dur-plus').addEventListener('click', () => {
      const i = body.querySelector('#td-dur');
      i.value = Math.min(1440, (Number(i.value) || 30) + 5);
    });

    let saving = false;
    UI.sheet({
      title: editing ? '编辑委托' : '贴一张自由委托',
      body,
      actions: [
        {
          label: editing ? '保存' : '贴上去',
          kind: 'primary big',
          async onClick(close) {
            if (saving) return;
            const title = body.querySelector('#td-title').value.trim();
            if (!title) { UI.toast('先写清要做的事', 'warn'); return; }
            const tag = body.querySelector('#td-tag .on').dataset.v;
            const due = body.querySelector('#td-due').value;
            if (tag === 'date' && !due) { UI.toast('选了指定日期就填个日期', 'warn'); return; }
            const payload = {
              title,
              note: body.querySelector('#td-note').value.trim(),
              estimated_minutes: Number(body.querySelector('#td-dur').value) || 30,
              big_goal_id: body.querySelector('#td-big').value ? Number(body.querySelector('#td-big').value) : null,
            };
            if (tag === 'date') { payload.date_tag = 'date'; payload.due_date = due; }
            else payload.date_tag = tag;
            saving = true;
            try {
              if (editing) await api.updateTodo(raw.id, payload);
              else await api.createTodo(payload);
              close();
              UI.toast(editing ? '已保存' : '已贴上公告板', 'ok');
              if (onDone) onDone();
            } catch (e) {
              saving = false;
              UI.toast(e.message || '保存失败', 'err');
            }
          },
        },
      ],
    });
  },

  /* ── B. 每日修行详情：列表 / 打卡 / 编辑 / 放弃 + 周月网格 + 月历 ── */
  async paneDaily() {
    const Q = window.SCH_QB;
    const c = this._cache || { daily: [] };
    const list = (c.daily || []).map((x) => Q.normItem(x, 'daily'));
    const rows = list.length ? list.map((it, i) => {
      const ciBtn = it.checkedToday
        ? '<button type="button" class="qc-mini-btn ok" data-act="checked-pane" disabled>✓ 今日已打</button>'
        : '<button type="button" class="qc-mini-btn primary" data-act="checkin-pane">打卡</button>';
      return Q.card({ ...it, kind: 'daily' }, i + 1).replace('data-act="checkin"', 'data-act="checkin-pane"')
        .replace('data-act="schedule"', 'data-act="schedule-pane"')
        .replace('data-act="detail"', 'data-act="detail-pane"')
        .replace(/<div class="qc-actions">[\s\S]*?<\/div>\s*<\/article>/, `<div class="qc-actions">${ciBtn}<button type="button" class="qc-mini-btn" data-act="edit-pane">编辑</button><button type="button" class="qc-mini-btn" data-act="schedule-pane">排入日程</button></div></article>`);
    }).join('') : Q.emptyBox('还没有日常修行', '点右上角「＋ 新修行」，先定一个每天能做的');

    const grid = document.createElement('div');
    const body = `
      ${Q.ruleStrip('日常目标是<b>唯一能自己打卡得分</b>的入口：窗口内 ×1.1、窗外 ×0.8，积分由服务端入账。', 'grn')}
      <section class="qb-sheet">
        <header class="qb-sheet-head"><span>${Q.iconFor('flame')}</span><b>修炼清单（${list.length}）</b></header>
        <div class="qb-cols qb-cols-2">${rows}</div>
      </section>
      <section class="qb-sheet" id="gp-grid-sheet">
        <header class="qb-sheet-head"><span>${Q.iconFor('calendar')}</span><b>打卡记录（周 / 月 · 月历）</b></header>
        <div class="qb-sheet-body" id="gp-grid-body"><div class="page-loading">加载中…</div></div>
      </section>`;

    return Q.paneShell({
      zone: 'daily',
      lead: `${Q.ZONES.daily.hint} · ${Q.ZONES.daily.board}`,
      topActions: '<button type="button" class="qc-mini-btn primary" data-act="new-daily">＋ 新修行</button>',
      body,
    });
  },

  // 网格懒加载：详情页首屏先出，周/月网格稍后补（B1–B10 全在同一位置）
  async _fillGrid() {
    if (this.pane !== 'daily') return;
    const host = document.getElementById('gp-grid-body');
    if (!host) return;
    host.innerHTML = '';
    const cfg = await this._dailyGridData().catch(() => null);
    if (this.pane !== 'daily') return;
    if (!cfg) { host.innerHTML = '<div class="qb-empty">打卡记录加载失败</div>'; return; }
    this._mountDailyGrid(host, cfg);
  },

  _bindDaily(root) {
    root.querySelector('[data-act="new-daily"]')?.addEventListener('click', () => GoalForm.open({ onSaved: () => this._refresh() }));
    root.querySelectorAll('.qb-card').forEach((cardEl) => {
      const id = Number(cardEl.dataset.id);
      const c = this._cache || { daily: [] };
      const raw = (c.daily || []).find((x) => Number(x.id) === id);
      if (!raw) return;
      const act = (e) => {
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        e.stopPropagation();
        const a = btn.dataset.act;
        if (a === 'checked-pane') return;
        if (a === 'checkin-pane') {
          if (raw.checkedToday) return UI.toast('今天已经打过卡了', 'ok');
          return CheckinSheet.open(raw, { onSuccess: () => this._refresh() });
        }
        if (a === 'schedule-pane') return this._schedule('daily', id, raw.title);
        if (a === 'edit-pane' || a === 'detail-pane') return GoalForm.openDetail(raw, { onChanged: () => this._refresh() });
      };
      cardEl.addEventListener('click', act);
      cardEl.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        GoalForm.openDetail(raw, { onChanged: () => this._refresh() });
      });
    });
    // 网格异步补渲染（不影响首屏）
    setTimeout(() => this._fillGrid(), 0);
  },

  /* ── C. 阶段悬赏详情：筛选 / 新建 / 开始 / 提交验收 / 编辑 / 放弃 ── */
  paneBounty() {
    const Q = window.SCH_QB;
    const c = this._cache || { stage: [] };
    const st = this.paneState;
    const all = (c.stage || []).map((x) => Q.normItem(x, 'mini'));
    const f = st.miniFilter;
    const keep = (it) => f === 'all' ? it.status !== 'abandoned'
      : f === 'active' ? it.status === 'active'
        : f === 'wait' ? it.status === 'reviewing'
          : it.status === 'achieved';
    const list = all.filter(keep);
    const waiting = all.filter((x) => x.status === 'reviewing').length;
    const rows = list.length ? list.map((it, i) => {
      const raw = (c.stage || []).find((x) => Number(x.id) === it.id) || it;
      let extra = '';
      if (it.status === 'active') extra = '<button type="button" class="qc-mini-btn primary" data-act="submit">提交验收</button><button type="button" class="qc-mini-btn" data-act="edit">编辑</button><button type="button" class="qc-mini-btn danger" data-act="abandon">放弃</button>';
      else if (it.status === 'draft') extra = '<button type="button" class="qc-mini-btn primary" data-act="start">开始</button><button type="button" class="qc-mini-btn" data-act="edit">编辑</button><button type="button" class="qc-mini-btn danger" data-act="abandon">放弃</button>';
      else if (it.status === 'reviewing') extra = '<span class="qc-mini-btn disabled">等对方验收</span>';
      else if (it.status === 'achieved') extra = `<span class="qc-mini-btn ok">+${it.totalPoints} 分已入账</span>`;
      else if (it.status === 'abandoned') extra = '<span class="qc-mini-btn disabled">已放弃</span>';
      return Q.card({ ...it, kind: 'mini' }, i + 1).replace(/<div class="qc-actions">[\s\S]*?<\/div>\s*<\/article>/,
        `<div class="qc-actions">${extra}<button type="button" class="qc-mini-btn" data-act="open">详情</button></div></article>`);
    }).join('') : Q.emptyBox('这里还空着', '点右上角「＋ 挂悬赏」，定一件阶段成果');

    return Q.paneShell({
      zone: 'bounty',
      lead: `${Q.ZONES.bounty.hint} · ${Q.ZONES.bounty.board}`,
      topActions: '<button type="button" class="qc-mini-btn primary" data-act="new-bounty">＋ 挂悬赏</button>',
      body: `
        ${Q.ruleStrip(`验收结论<b>只能由对方在「我们」页给出</b>，这里永远没有「通过」按钮（红线 2）。${waiting ? ` 现有 <b>${waiting}</b> 件等你搭档验收。` : ''}`, 'org')}
        <div class="qb-toolbar">
          ${Q.segFilter([
    { v: 'all', label: '全部', n: all.filter((x) => x.status !== 'abandoned').length },
    { v: 'active', label: '进行中', n: all.filter((x) => x.status === 'active').length },
    { v: 'wait', label: '待验收', n: waiting },
    { v: 'done', label: '已达成', n: all.filter((x) => x.status === 'achieved').length },
  ], f, 'mini-filter')}
        </div>
        <section class="qb-sheet">
          <header class="qb-sheet-head"><span>${Q.iconFor('target')}</span><b>悬赏清单（${list.length}）</b></header>
          <div class="qb-list">${rows}</div>
        </section>`,
    });
  },

  _bindBounty(root) {
    const back = () => this._refresh();
    root.querySelector('[data-act="new-bounty"]')?.addEventListener('click', () => StageGoalForm.open({ onSaved: back }));
    root.querySelectorAll('[data-mini-filter]').forEach((btn) => {
      btn.addEventListener('click', () => { this.paneState.miniFilter = btn.dataset.miniFilter; back(); });
    });
    root.querySelectorAll('.qb-card').forEach((cardEl) => {
      const id = Number(cardEl.dataset.id);
      const c = this._cache || { stage: [] };
      const raw = (c.stage || []).find((x) => Number(x.id) === id);
      if (!raw) return;
      const act = (e) => {
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        e.stopPropagation();
        const a = btn.dataset.act;
        if (a === 'submit') return this.submitSheet(root, raw);
        if (a === 'start') return this.startStage(root, raw);
        if (a === 'edit') return StageGoalForm.open({ goal: raw, onSaved: back });
        if (a === 'abandon') return this.abandonStage(root, raw);
        if (a === 'open' || a === 'detail') return this.stageDetail(root, raw);
      };
      cardEl.addEventListener('click', act);
      cardEl.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        this.stageDetail(root, raw);
      });
    });
  },

  /* ── D. 长期主线详情：新建 / 进度 / 路线 / 顺延 / zoowy 拆解 ── */
  paneMainline() {
    const Q = window.SCH_QB;
    const c = this._cache || { big: [] };
    const list = (c.big || []).map((x) => Q.normItem(x, 'big'));
    const cards = list.length ? list.map((it, i) => {
      const pct = it.total ? Math.round((it.doneCount / it.total) * 100) : Math.max(0, Math.min(100, it.progress));
      return `<article class="qb-card" data-kind="big" data-id="${it.id}" data-title="${Q.esc(it.title)}" tabindex="0" role="button">
        <span class="qb-idx" aria-hidden="true">${i + 1}</span>
        <span class="qb-pin" aria-hidden="true"></span>
        <div class="qc-title"><span class="qc-emoji">${Q.esc(it.emoji)}</span><span class="qc-name">${Q.esc(it.title)}</span></div>
        ${it.description ? `<div class="qc-note">${Q.esc(it.description)}</div>` : ''}
        ${Q.progressbar({ doneCount: it.doneCount, total: it.total, progress: pct }, false)}
        <div class="qc-meta">客观 ${it.doneCount}/${it.total} 个小目标达成 · ${pct}%</div>
        <div class="qc-actions">
          <button type="button" class="qc-mini-btn primary" data-act="open">看路线 / 拆解</button>
          <button type="button" class="qc-mini-btn" data-act="schedule">排入日程</button>
        </div>
      </article>`;
    }).join('') : Q.emptyBox('还没有大目标', '大目标是长远方向，不能被打卡，只能靠路线上的小目标推进');

    return Q.paneShell({
      zone: 'mainline',
      lead: `${Q.ZONES.mainline.hint} · ${Q.ZONES.mainline.board}`,
      topActions: '<button type="button" class="qc-mini-btn primary" data-act="new-big">＋ 立主线</button>',
      body: `
        ${Q.ruleStrip('主线本身不计分，积分来自挂在路线上的小目标。<b>整体顺延 / 加链 / 移出</b>都在「看路线」里。', 'gum')}
        <section class="qb-sheet">
          <header class="qb-sheet-head"><span>${Q.iconFor('flag')}</span><b>主线任务（${list.length}）</b></header>
          <div class="qb-cols qb-cols-1">${cards}</div>
        </section>`,
    });
  },

  _bindMainline(root) {
    const back = () => this._refresh();
    root.querySelector('[data-act="new-big"]')?.addEventListener('click', () => BigGoalForm.open({ onSaved: back }));
    root.querySelectorAll('.qb-card').forEach((cardEl) => {
      const id = Number(cardEl.dataset.id);
      const act = (e) => {
        const btn = e.target.closest('[data-act]');
        if (btn) {
          e.stopPropagation();
          if (btn.dataset.act === 'schedule') return this._schedule('big', id, cardEl.dataset.title);
        }
        BigGoalDetail.open(id, { onChanged: back });
      };
      cardEl.addEventListener('click', act);
      cardEl.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        BigGoalDetail.open(id, { onChanged: back });
      });
    });
  },

  stageCard(g) {
    const badge = STAGE_BADGE[g.status] || STAGE_BADGE.active;
    const points = Number(g.total_points) || 0;
    const crit = g.accept_criteria || '';
    let foot = '';
    if (g.status === 'active') {
      foot = `
        <div class="sc-actions">
          <button class="sc-btn primary" data-act="submit">提交验收</button>
          <button class="sc-btn ghost" data-act="edit">编辑</button>
          <button class="sc-btn ghost danger" data-act="abandon">放弃</button>
        </div>`;
    } else if (g.status === 'reviewing') {
      foot = `<div class="sc-wait">${window.icon('clock')} 等待对方验收…</div>`;
    } else if (g.status === 'achieved') {
      foot = `<div class="sc-credit">${window.icon('check')} +${UI.fmtNum(points)} 分已入账</div>`;
    } else if (g.status === 'abandoned') {
      foot = `<div class="sc-wait gray">已放弃</div>`;
    } else if (g.status === 'draft') {
      foot = `
        <div class="sc-actions">
          <button class="sc-btn primary" data-act="start">开始</button>
          <button class="sc-btn ghost" data-act="edit">编辑</button>
          <button class="sc-btn ghost danger" data-act="abandon">放弃</button>
        </div>`;
    }
    return `
      <div class="stage-card ${g.status === 'abandoned' ? 'is-abandoned' : ''}" data-id="${g.id}">
        <div class="sc-head">
          <span class="sc-emoji">${g.emoji || '🎯'}</span>
          <div class="sc-title-box">
            <div class="sc-title">${UI.esc(g.title)}</div>
            <div class="sc-meta">${g.end_date ? `截止 ${UI.fmtDate(g.end_date)}` : '长期'} · 难度 ${g.difficulty || 3}</div>
          </div>
          <span class="sc-badge ${badge.cls}">${badge.label}</span>
        </div>
        ${crit ? `<div class="sc-crit">${window.icon('target')} ${UI.esc(crit)}</div>` : ''}
        <div class="sc-points">${window.icon('coin')} 达成 +${UI.fmtNum(points)} 分</div>
        ${foot}
      </div>`;
  },

  abandonStage(root, g) {
    UI.confirm(`确定放弃「${UI.esc(g.title)}」吗？<br/>放弃后不能再提交验收，记录保留。`, { danger: true, okLabel: '放弃' })
      .then(async (yes) => {
        if (!yes) return;
        try {
          await api.post(`/api/goals/${g.id}/abandon`);
          UI.toast('已放弃', 'warn');
          this._refresh();
        } catch (e) {
          UI.toast(e.message, 'err');
        }
      });
  },

  // 草稿 → 进行中
  async startStage(root, g) {
    try {
      await api.post(`/api/goals/${g.id}/start`);
      UI.toast('已开始，加油 🌱', 'ok');
      this._refresh();
    } catch (e) {
      UI.toast(e.message, 'err');
    }
  },

  // 小目标详情
  async stageDetail(root, goal) {
    try {
      const data = await api.get(`/api/goals/${goal.id}`);
      const g = data.goal;
      const body = document.createElement('div');
      body.className = 'stage-detail';
      const badge = STAGE_BADGE[g.status] || STAGE_BADGE.active;
      body.innerHTML = `
        <div class="sd-head">
          <div class="sd-emoji">${g.emoji || '🎯'}</div>
          <div class="sd-info">
            <div class="sd-title">${UI.esc(g.title)}</div>
            <span class="sc-badge ${badge.cls}">${badge.label}</span>
          </div>
          <div class="sd-points">+${UI.fmtNum(Number(g.total_points) || 0)}<span>分</span></div>
        </div>
        ${g.accept_criteria ? `<div class="sd-block"><div class="sd-label">验收标准</div><div class="sd-crit">${UI.esc(g.accept_criteria)}</div></div>` : ''}
        ${g.description ? `<div class="sd-block"><div class="sd-label">备注</div><p class="sd-desc">${UI.esc(g.description)}</p></div>` : ''}
        <div class="sd-meta-row">
          <span>预估 ${UI.fmtNum(Number(g.est_total_min) || 0)} 分钟</span>
          <span>难度 ${g.difficulty || 3}</span>
          ${g.start_date ? `<span>${UI.fmtDate(g.start_date)} 起</span>` : ''}
          ${g.end_date ? `<span>${UI.fmtDate(g.end_date)} 截止</span>` : ''}
        </div>
      `;
      const actions = [];
      if (g.status === 'active') {
        actions.push({ label: '提交验收', kind: 'primary', onClick: (close) => { close(); this.submitSheet(root, g); } });
        actions.push({ label: '编辑', onClick: (close) => { close(); StageGoalForm.open({ goal: g, onSaved: () => this._refresh() }); } });
        actions.push({ label: '放弃', kind: 'danger', onClick: (close) => { close(); this.abandonStage(root, g); } });
      } else if (g.status === 'draft') {
        actions.push({ label: '开始', kind: 'primary', onClick: (close) => { close(); this.startStage(root, g); } });
        actions.push({ label: '编辑', onClick: (close) => { close(); StageGoalForm.open({ goal: g, onSaved: () => this._refresh() }); } });
        actions.push({ label: '放弃', kind: 'danger', onClick: (close) => { close(); this.abandonStage(root, g); } });
      } else {
        actions.push({ label: '知道了', onClick: (close) => close() });
      }
      UI.sheet({ title: '小目标详情', body, actions });
    } catch (e) {
      UI.toast(e.message, 'err');
    }
  },

  // 提交验收弹层
  async submitSheet(root, g) {
    let evidenceIds = [];
    const body = document.createElement('div');
    body.className = 'submit-body';
    body.innerHTML = `
      <div class="sb-goal">
        <span class="sb-emoji">${g.emoji || '🎯'}</span>
        <div>
          <div class="sb-title">${UI.esc(g.title)}</div>
          <div class="sb-crit">${UI.esc(g.accept_criteria || '')}</div>
        </div>
      </div>
      <label class="gf-label">自述（说说你怎么做到的）</label>
      <textarea id="sb-self" rows="3" maxlength="1000" placeholder="比如：这 8 周每天 1 小时，模拟考从 5.5 提到了 6.5"></textarea>
      <label class="gf-label">证据文字（可选）</label>
      <textarea id="sb-evidence" rows="2" maxlength="1000" placeholder="比如：成绩单编号、完成截图说明"></textarea>
      <label class="gf-label">证据图片（可选，最多 3 张）</label>
      <div class="sb-photos" id="sb-photos"></div>
    `;
    const photos = body.querySelector('#sb-photos');
    function renderPhotos() {
      photos.innerHTML = `
        ${evidenceIds.map((id, i) => `
          <div class="sb-thumb" style="background-image:url('${FP.url('/api/file/' + id)}')">
            <button type="button" class="sb-rm" data-i="${i}">${window.icon('close')}</button>
          </div>`).join('')}
        ${evidenceIds.length < 3 ? `<button type="button" class="sb-add" id="sb-add">${window.icon('camera')} 加图</button>` : ''}
      `;
      photos.querySelector('#sb-add')?.addEventListener('click', addPhoto);
      photos.querySelectorAll('.sb-rm').forEach((btn) => {
        btn.addEventListener('click', () => {
          evidenceIds.splice(Number(btn.dataset.i), 1);
          renderPhotos();
        });
      });
    }
    async function addPhoto() {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.addEventListener('change', async () => {
        const f = input.files && input.files[0];
        if (!f) return;
        if (f.size > 10 * 1024 * 1024) { UI.toast('图片别超过 10MB', 'warn'); return; }
        try {
          const up = await api.upload(f, 'evidence');
          evidenceIds.push(up.id);
          renderPhotos();
        } catch (e) {
          UI.toast(e.message, 'err');
        }
      });
      input.click();
    }
    renderPhotos();

    let submitting = false;
    UI.sheet({
      title: '提交验收',
      body,
      actions: [
        {
          label: '提交',
          kind: 'primary big',
          async onClick(close) {
            if (submitting) return;
            const self = body.querySelector('#sb-self').value.trim();
            const ev = body.querySelector('#sb-evidence').value.trim();
            if (!self) { UI.toast('写几句自述，对方才知道你怎么做到的', 'warn'); return; }
            submitting = true;
            try {
              await api.post(`/api/goals/${g.id}/submit`, {
                self_statement: self,
                evidence_text: ev,
                evidence_ids: evidenceIds,
              });
              close();
              UI.toast('已提交，等对方验收', 'ok');
              GoalsPage.draw(root);
            } catch (e) {
              submitting = false;
              UI.toast(e.message, 'err');
            }
          },
        },
      ],
    });
  },

  // 真实月历：只消费现有 /goals/month 与 /goals 的数据，不改后端
  calendarHtml(calData, goalDefs, today, calMonth) {
    const [Y, M] = calMonth.split('-').map(Number);
    const defMap = new Map(goalDefs.map((g) => [g.id, g]));
    const dayMap = new Map();
    if (calData && calData.goals) {
      for (const g of calData.goals) {
        for (const c of (g.cells || [])) {
          if (!dayMap.has(c.date)) dayMap.set(c.date, []);
          dayMap.get(c.date).push({ goal: g, cell: c, def: defMap.get(g.id) });
        }
      }
    }
    const lead = (new Date(Date.UTC(Y, M - 1, 1)).getUTCDay() + 6) % 7; // 周一开头
    const daysInMonth = new Date(Date.UTC(Y, M, 0)).getUTCDate();
    const total = Math.ceil((lead + daysInMonth) / 7) * 7;
    const WDS = ['一', '二', '三', '四', '五', '六', '日'];
    const cells = [];
    for (let i = 0; i < total; i++) {
      const offset = i - lead + 1;
      const dt = new Date(Date.UTC(Y, M - 1, offset));
      const date = dt.toISOString().slice(0, 10);
      const inMonth = offset >= 1 && offset <= daysInMonth;
      const items = this.dayItems(dayMap.get(date) || []);
      const due = items.filter((x) => !x.flex).length;
      const done = items.filter((x) => x.state === 'done').length;
      let tone = 'none';
      if (due > 0) {
        if (date > today) tone = 'plan';
        else if (date === today && done < due) tone = 'today'; // 今天还没过完，不算漏
        else if (done === due) tone = 'full';
        else if (done > 0) tone = 'part';
        else tone = 'miss';
      }
      cells.push(`
        <button type="button" class="cal-cell ${inMonth ? '' : 'out'} ${date === today ? 'is-today' : ''} tone-${tone} ${i % 7 >= 5 ? 'wknd' : ''}"
                data-date="${date}" ${inMonth ? '' : 'data-out="1"'} aria-label="${date}">
          <span class="cal-num">${dt.getUTCDate()}</span>
          <span class="cal-count">${due ? (date > today ? due : `${done}/${due}`) : ''}</span>
          <span class="cal-dots">${done ? '<i class="cd done"></i>' : ''}${due - done > 0 ? '<i class="cd pending"></i>' : ''}</span>
        </button>`);
    }
    return `
      <section class="cal-card">
        <button type="button" class="cal-toggle" id="cal-toggle" aria-expanded="${this.calOpen}">
          <span class="cal-ico">${window.icon('calendar')}</span>
          <b>日历</b><span class="cal-hint">点日期看当天目标</span>
          <i class="cal-chev ${this.calOpen ? 'open' : ''}">▾</i>
        </button>
        ${this.calOpen ? `
        <div class="cal-nav">
          <button class="nav-btn" id="cal-prev">${window.icon('left')}</button>
          <span class="cal-month">${Y} 年 ${M} 月</span>
          <button class="nav-btn" id="cal-next">${window.icon('right')}</button>
          <button class="cal-today-btn" id="cal-today">今天</button>
        </div>
        <div class="cal-grid">
          ${WDS.map((w, i) => `<div class="cal-wd ${i >= 5 ? 'wknd' : ''}">${w}</div>`).join('')}
          ${cells.join('')}
        </div>
        <div class="cal-legend">
          <span><i class="cl full"></i>全完成</span><span><i class="cl part"></i>部分</span>
          <span><i class="cl miss"></i>漏了</span><span><i class="cl today"></i>今天待打</span>
          <span><i class="cl plan"></i>计划中</span>
        </div>` : ''}
      </section>`;
  },

  // 某天要执行的目标：过去/今天用后端判定的状态，未来按频率规则前端推算
  dayItems(entries) {
    const out = [];
    for (const e of entries) {
      const st = e.cell.state;
      if (st === 'done' || st === 'missed' || st === 'todo') {
        out.push({ ...e, state: st, flex: false });
      } else if (st === 'future') {
        const def = e.def;
        if (!def || (def.status && def.status !== 'active')) continue;
        if (def.freq_mode === 'weekly') { out.push({ ...e, state: 'flex', flex: true }); continue; }
        if (this.calDueOn(def, e.cell.date)) out.push({ ...e, state: 'plan', flex: false });
      }
      // off / blank：该目标这天不需执行
    }
    return out;
  },

  calDueOn(g, date) {
    if (g.start_date && date < g.start_date) return false;
    if (g.end_date && date > g.end_date) return false;
    if (g.freq_mode === 'daily') return true;
    if (g.freq_mode === 'weekdays') {
      const wd = (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7 + 1; // 1=一…7=日
      return String(g.weekdays || '').split(',').map(Number).includes(wd);
    }
    return false;
  },

  daySheet(root, date, calData, goalDefs, today) {
    const defMap = new Map(goalDefs.map((g) => [g.id, g]));
    const entries = [];
    if (calData && calData.goals) {
      for (const g of calData.goals) {
        const c = (g.cells || []).find((x) => x.date === date);
        if (c) entries.push({ goal: g, cell: c, def: defMap.get(g.id) });
      }
    }
    const items = this.dayItems(entries);
    const main = items.filter((x) => !x.flex);
    const flex = items.filter((x) => x.flex);
    const done = main.filter((x) => x.state === 'done');
    const pts = done.reduce((s, x) => s + (Number(x.cell.points) || 0), 0);
    const wd = ['日', '一', '二', '三', '四', '五', '六'][new Date(date + 'T00:00:00Z').getUTCDay()];
    const label = `${Number(date.slice(5, 7))} 月 ${Number(date.slice(8, 10))} 日 · 周${wd}`;
    const TAGS = {
      done: '<span class="ds-tag ok">已完成</span>',
      missed: '<span class="ds-tag bad">漏了</span>',
      todo: '<span class="ds-tag now">今天待打</span>',
      plan: '<span class="ds-tag plan">计划中</span>',
      flex: '<span class="ds-tag flex">本周任选</span>',
    };
    const row = (x) => `
      <div class="ds-row">
        <span class="ds-emoji">${UI.esc(x.goal.emoji || '🎯')}</span>
        <span class="ds-name">${UI.esc(x.goal.title)}</span>
        ${TAGS[x.state] || ''}
        <b class="ds-pts">${x.cell.points ? `+${UI.fmtNum(x.cell.points)} 分` : (x.goal.perCheckinPoints ? `约 +${UI.fmtNum(x.goal.perCheckinPoints)}` : '')}</b>
      </div>`;
    const body = document.createElement('div');
    body.className = 'cal-day-sheet';
    body.innerHTML = `
      <div class="ds-sum">
        <div><b>${done.length}<span>/${main.length}</span></b><span>已完成</span></div>
        <div><b>+${UI.fmtNum(pts)}</b><span>当日得分</span></div>
        <div><b>${date > today ? '未来' : date < today ? '过去' : '今天'}</b><span>日期</span></div>
      </div>
      <div class="ds-title">当天要执行的目标</div>
      ${main.length ? main.map(row).join('') : '<div class="ds-empty">这天没有安排，休息一下 🌿</div>'}
      ${flex.length ? `<div class="ds-title sub">本周灵活安排（不固定日期）</div>${flex.map(row).join('')}` : ''}
      <p class="ds-note">过去与今天取自打卡记录；未来日期按目标频率推算，实际打卡状态以后端为准。</p>
    `;
    UI.sheet({
      title: label,
      body,
      actions: [
        { label: '查看这一周', onClick: (close) => {
          close();
          this.weekStart = this._monday(new Date(date + 'T00:00:00Z'));
          this.viewMode = 'week';
          this.calMonth = this.weekStart.slice(0, 7);
          // 仍在「每日修行详情」里，网格段会跟着换成这一周
          this._refresh();
        } },
        { label: '知道了', kind: 'primary', onClick: (close) => close() },
      ],
    });
  },

  weekGrid(data, today) {
    const WDS = ['一', '二', '三', '四', '五', '六', '日'];
    const todayIdx = new Date(today + 'T00:00:00Z').getUTCDay() === 0 ? 6 : new Date(today + 'T00:00:00Z').getUTCDay() - 1;
    if (!data.goals.length) {
      return `
        <div class="grid-empty">
          <div class="empty-emoji">🌱</div>
          <div>还没有目标，点右下角 + 建一个</div>
        </div>`;
    }
    const rows = data.goals.map((g) => `
      <div class="grid-row" data-goal="${g.id}">
        <div class="g-name" data-id="${g.id}">
          <span class="g-emoji">${g.emoji}</span>
          <div class="g-name-text">
            <div class="g-title">${UI.esc(g.title)}</div>
            ${g.weeklyProgress ? `<div class="g-sub">本周 ${g.weeklyProgress.done}/${g.weeklyProgress.need}</div>` : ''}
          </div>
        </div>
        <div class="g-score">${UI.fmtNum(g.perCheckinPoints)}</div>
        ${g.cells.map((c) => this.cell(g, c, today)).join('')}
      </div>`).join('');
    return `
      <div class="grid-table">
        <div class="grid-head">
          <div>名称</div><div>分数</div>
          ${WDS.map((w, i) => `<div class="${i === todayIdx ? 'today-col' : ''}${i === 5 || i === 6 ? ' wknd' : ''}">${w}</div>`).join('')}
        </div>
        ${rows}
      </div>
      <div class="grid-legend">
        <span><i class="lg done"></i>已打</span>
        <span><i class="lg miss"></i>漏了</span>
        <span><i class="lg today"></i>今天</span>
      </div>`;
  },

  cell(g, c, today) {
    const cls = `cell ${c.state} ${c.date === today ? 'is-today' : ''}`;
    const inner = c.state === 'done'
      ? `${window.icon('check')}`
      : c.state === 'missed' ? '<i class="miss-dot"></i>'
      : c.state === 'blank' ? '<i class="blank-dot"></i>'
      : '';
    return `<div class="${cls}" data-goal="${g.id}" data-date="${c.date}" data-state="${c.state}">${inner}</div>`;
  },

  monthList(data, today) {
    // 月视图：整月逐日小格 + 本月次数与得分
    if (!data.goals.length) {
      return `<div class="grid-empty"><div class="empty-emoji">🌱</div><div>还没有目标，点右下角 + 建一个</div></div>`;
    }
    return `
      <div class="month-list">
        ${data.goals.map((g) => `
          <div class="month-row" data-goal="${g.id}">
            <div class="month-top">
              <div class="g-name" data-id="${g.id}">
                <span class="g-emoji">${g.emoji}</span>
                <div class="g-name-text">
                  <div class="g-title">${UI.esc(g.title)}</div>
                </div>
              </div>
              <div class="month-num">${g.monthCount} 次 · ${UI.fmtNum(g.monthPoints)} 分</div>
            </div>
            <div class="month-cells">
              ${g.cells.map((c) => `<span class="m-cell ${c.state}" title="${UI.fmtDateShort(c.date)}${c.points ? ' +' + c.points : ''}"></span>`).join('')}
            </div>
          </div>`).join('')}
      </div>
      <div class="grid-legend">
        <span><i class="lg done"></i>已打</span>
        <span><i class="lg miss"></i>漏了</span>
        <span><i class="lg today"></i>今天</span>
      </div>`;
  },

  async cellDetail(root, goal, date) {
    try {
      const data = await api.get(`/api/goals/${goal.id}`);
      const ci = (data.monthCheckins || []).find((c) => c.check_date === date && c.status === 'credited');
      if (!ci) return;
      const hours = (Date.now() - new Date(ci.created_at).getTime()) / 3600000;
      const revocable = hours <= 24;
      const body = document.createElement('div');
      body.className = 'ci-detail';
      body.innerHTML = `
        <div class="cid-row"><span>日期</span><b>${UI.fmtDate(ci.check_date)}</b></div>
        <div class="cid-row"><span>时长</span><b>${ci.duration_min} 分钟</b></div>
        <div class="cid-row"><span>得分</span><b class="ok-txt">+${UI.fmtNum(ci.points)}</b></div>
        ${ci.evidence_text ? `<div class="cid-row"><span>记录</span><b>${UI.esc(ci.evidence_text)}</b></div>` : ''}
        ${revocable ? '<p class="cid-hint">24 小时内可以撤销，撤销会扣回这几分</p>' : '<p class="cid-hint">超过 24 小时，只能请对方驳回或线下商量</p>'}
      `;
      UI.sheet({
        title: `${goal.emoji} ${UI.esc(goal.title)}`,
        body,
        actions: revocable ? [
          { label: '再想想', onClick: (c) => c() },
          {
            label: '撤销这次打卡',
            kind: 'danger',
            async onClick(close) {
              try {
                await api.post(`/api/checkins/${ci.id}/revoke`);
                close();
                UI.toast('已撤销，分数扣回', 'warn');
                GoalsPage._refresh();
              } catch (e) {
                UI.toast(e.message, 'err');
              }
            },
          },
        ] : [{ label: '知道了', onClick: (c) => c() }],
      });
    } catch (e) {
      UI.toast(e.message, 'err');
    }
  },
};

// 新建 / 编辑目标表单
const GoalForm = {
  async open({ goal, onSaved }) {
    const editing = !!goal;
    const g = goal || {
      title: '', emoji: '🎯', description: '', freq_mode: 'daily', freq_n: 1, weekdays: '1,2,3,4,5',
      window_start: '', window_end: '', duration_min: 30, difficulty: 3, start_date: null, end_date: null,
      custom_points: null,
    };
    const EMOJIS = ['🎯', '📚', '🏃', '🏋️', '🧘', '💤', '🎹', '🎨', '✍️', '🦷', '🍎', '🚴', '🧹', '📖', '🌅', '💧'];
    const diffHintMap = { 1: '几乎无门槛', 2: '稍微用点力', 3: '需要专门腾时间', 4: '比较难', 5: '需要长期投入' };
    function diffHint(d) { return diffHintMap[d] || ''; }
    const body = document.createElement('div');
    body.className = 'goal-form';
    body.innerHTML = `
      <div class="gf-row gf-title-row">
        <div class="emoji-pick" id="gf-emoji">
          ${EMOJIS.map((e) => `<button type="button" data-e="${e}" class="${e === g.emoji ? 'on' : ''}">${e}</button>`).join('')}
        </div>
        <input id="gf-title" maxlength="30" placeholder="目标名称，比如：背单词" value="${UI.esc(g.title)}"/>
      </div>
      <div class="gf-row">
        <label class="gf-label">频率</label>
        <div class="freq-seg" id="gf-freq">
          <button type="button" data-v="daily" class="${g.freq_mode === 'daily' ? 'on' : ''}">每日</button>
          <button type="button" data-v="weekly" class="${g.freq_mode === 'weekly' ? 'on' : ''}">每周 N 次</button>
          <button type="button" data-v="weekdays" class="${g.freq_mode === 'weekdays' ? 'on' : ''}">指定星期</button>
        </div>
        <div class="freq-extra hidden" id="gf-freq-extra"></div>
      </div>
      <div class="gf-row">
        <label class="gf-label">单次时长（分钟）</label>
        <div class="gf-inline">
          <button type="button" class="step-btn" id="gf-dur-minus">−</button>
          <input id="gf-duration" type="number" min="1" max="1440" value="${g.duration_min}"/>
          <button type="button" class="step-btn" id="gf-dur-plus">+</button>
        </div>
      </div>
      <div class="gf-row">
        <label class="gf-label">难度 <span class="gf-diff-val" id="gf-diff-val">${g.difficulty}</span></label>
        <input id="gf-difficulty" type="range" min="1" max="5" step="1" value="${g.difficulty}"/>
        <div class="gf-diff-hint" id="gf-diff-hint">${diffHint(g.difficulty)}</div>
      </div>
      <div class="gf-row gf-win-row">
        <label class="gf-label">打卡窗口（可选，窗内 1.1 倍 / 窗外 0.8 倍）</label>
        <div class="gf-inline">
          <input id="gf-ws" type="time" value="${g.window_start || ''}"/>
          <span>–</span>
          <input id="gf-we" type="time" value="${g.window_end || ''}"/>
        </div>
      </div>
      <div class="gf-row">
        <label class="gf-label">起止日期（结束留空 = 长期）</label>
        <div class="gf-inline">
          <input id="gf-start" type="date" value="${g.start_date || new Date().toISOString().slice(0, 10)}"/>
          <span>–</span>
          <input id="gf-end" type="date" value="${g.end_date || ''}"/>
        </div>
      </div>
      <div class="gf-row">
        <label class="gf-label">写清「做到什么算数」（可选）</label>
        <textarea id="gf-desc" rows="2" maxlength="200" placeholder="比如：每天 30 分钟，用 app 打卡">${UI.esc(g.description)}</textarea>
      </div>
      <div class="gf-row">
        <label class="gf-label">每次积分</label>
        <div class="freq-seg" id="gf-points-mode">
          <button type="button" data-v="auto" class="${g.custom_points == null ? 'on' : ''}">自动算</button>
          <button type="button" data-v="custom" class="${g.custom_points != null ? 'on' : ''}">自定义</button>
        </div>
        <div class="cp-extra ${g.custom_points != null ? '' : 'hidden'}" id="gf-cp-extra">
          <div class="cp-presets" id="gf-cp-presets">
            ${[5, 10, 15, 20].map((p) => `<button type="button" class="cp-pre ${Number(g.custom_points) === p ? 'on' : ''}" data-p="${p}">${p}</button>`).join('')}
          </div>
          <div class="gf-inline">
            <input id="gf-custom-points" type="number" min="1" max="9999" placeholder="自定义分" value="${g.custom_points != null ? g.custom_points : ''}"/>
          </div>
        </div>
      </div>
      <div class="gf-preview" id="gf-preview"></div>
    `;

    const freqExtra = body.querySelector('#gf-freq-extra');
    function drawFreqExtra() {
      const mode = body.querySelector('#gf-freq .on').dataset.v;
      if (mode === 'weekly') {
        freqExtra.classList.remove('hidden');
        freqExtra.innerHTML = `
          <span class="fe-label">每周</span>
          <div class="n-seg" id="gf-n">
            ${[1, 2, 3, 4].map((n) => `<button type="button" data-n="${n}" class="${n === g.freq_n ? 'on' : ''}">${n}</button>`).join('')}
          </div>
          <span class="fe-label">次</span>`;
        freqExtra.querySelector('#gf-n').addEventListener('click', (e) => {
          const b = e.target.closest('button');
          if (!b) return;
          freqExtra.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
          b.classList.add('on');
          preview();
        });
      } else if (mode === 'weekdays') {
        freqExtra.classList.remove('hidden');
        const sel = new Set((g.weekdays || '').split(',').map(Number).filter(Boolean));
        const names = ['一', '二', '三', '四', '五', '六', '日'];
        freqExtra.innerHTML = `
          <div class="wd-presets">
            <button type="button" class="wd-pre" data-set="1,2,3,4,5">工作日</button>
            <button type="button" class="wd-pre" data-set="6,7">周末</button>
            <button type="button" class="wd-pre" data-set="1,2,3,4,5,6,7">每天</button>
          </div>
          <div class="n-seg wd-seg" id="gf-wd">
            ${names.map((w, i) => `<button type="button" data-d="${i + 1}" class="${sel.has(i + 1) ? 'on' : ''}">${w}</button>`).join('')}
          </div>`;
        function syncWd() {
          freqExtra.querySelectorAll('#gf-wd button').forEach((b) => {
            b.classList.toggle('on', sel.has(Number(b.dataset.d)));
          });
        }
        freqExtra.querySelector('#gf-wd').addEventListener('click', (e) => {
          const b = e.target.closest('button');
          if (!b) return;
          b.classList.toggle('on');
          preview();
        });
        freqExtra.querySelectorAll('.wd-pre').forEach((btn) => {
          btn.addEventListener('click', () => {
            sel.clear();
            btn.dataset.set.split(',').forEach((d) => sel.add(Number(d)));
            syncWd();
            preview();
          });
        });
      } else {
        freqExtra.classList.add('hidden');
      }
    }
    body.querySelector('#gf-freq').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      body.querySelectorAll('#gf-freq button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      drawFreqExtra();
      preview();
    });
    drawFreqExtra();

    // 积分方式：自动 / 自定义
    body.querySelector('#gf-points-mode').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      body.querySelectorAll('#gf-points-mode button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      const mode = b.dataset.v;
      const extra = body.querySelector('#gf-cp-extra');
      if (mode === 'custom') {
        extra.classList.remove('hidden');
        const inp = body.querySelector('#gf-custom-points');
        if (!inp.value) inp.value = 10;
        syncCpPresets();
      } else {
        extra.classList.add('hidden');
      }
      preview();
    });
    function syncCpPresets() {
      const val = Number(body.querySelector('#gf-custom-points').value);
      body.querySelectorAll('#gf-cp-presets .cp-pre').forEach((btn) => {
        btn.classList.toggle('on', Number(btn.dataset.p) === val);
      });
    }
    body.querySelector('#gf-cp-presets').addEventListener('click', (e) => {
      const b = e.target.closest('.cp-pre');
      if (!b) return;
      body.querySelector('#gf-custom-points').value = b.dataset.p;
      syncCpPresets();
      preview();
    });
    body.querySelector('#gf-custom-points').addEventListener('input', () => {
      syncCpPresets();
      preview();
    });

    function cur() {
      const mode = body.querySelector('#gf-freq .on').dataset.v;
      let weekdays = '';
      if (mode === 'weekdays') {
        weekdays = [...body.querySelectorAll('#gf-wd button.on')].map((b) => b.dataset.d).join(',');
      }
      const nBtn = body.querySelector('#gf-n .on');
      const pointsMode = body.querySelector('#gf-points-mode .on').dataset.v;
      const cpRaw = body.querySelector('#gf-custom-points').value;
      const cp = pointsMode === 'custom' && cpRaw !== '' ? Number(cpRaw) : null;
      return {
        freq_mode: mode,
        freq_n: nBtn ? Number(nBtn.dataset.n) : 1,
        weekdays,
        duration_min: Number(body.querySelector('#gf-duration').value) || 30,
        difficulty: Number(body.querySelector('#gf-difficulty').value) || 3,
        window_start: body.querySelector('#gf-ws').value || null,
        window_end: body.querySelector('#gf-we').value || null,
        custom_points: (cp != null && Number.isInteger(cp) && cp > 0) ? cp : null,
      };
    }

    function preview() {
      const c = cur();
      const inWin = window.__inWindowCheck({ window_start: c.window_start, window_end: c.window_end });
      const pts = window.__calcClient({ ...c, freq_n: c.freq_n }, c.duration_min, inWin);
      const el = body.querySelector('#gf-preview');
      if (c.custom_points != null) {
        el.innerHTML = `
          <div class="pv-left">
            <div class="pv-label">每次固定</div>
            <div class="pv-val">+${UI.fmtNum(pts)} 分</div>
          </div>
          <div class="pv-right">
            <span class="pv-tag ok">自定义固定分</span>
          </div>`;
        return;
      }
      const ratio = pts / (c.duration_min * (window.__DEFAULT_CFG.difficulty[c.difficulty] || 1.5));
      let warn = '';
      if (ratio > 0.85) warn = `<span class="pv-warn high">⚠ 偏高，对方看得见，容易被质疑</span>`;
      else if (ratio < 0.35) warn = `<span class="pv-warn low">累活给低价，要不要把时长或难度再核一下</span>`;
      el.innerHTML = `
        <div class="pv-left">
          <div class="pv-label">单次预计</div>
          <div class="pv-val">+${UI.fmtNum(pts)} 分</div>
        </div>
        <div class="pv-right">
          ${inWin ? '<span class="pv-tag ok">窗口内 ×1.1</span>' : c.window_start ? '<span class="pv-tag">窗口外 ×0.8</span>' : ''}
          ${warn}
        </div>`;
    }
    body.querySelector('#gf-difficulty').addEventListener('input', (e) => {
      body.querySelector('#gf-diff-val').textContent = e.target.value;
      body.querySelector('#gf-diff-hint').textContent = diffHint(Number(e.target.value));
      preview();
    });
    body.querySelector('#gf-duration').addEventListener('input', preview);
    body.querySelector('#gf-dur-minus').addEventListener('click', () => {
      const i = body.querySelector('#gf-duration');
      i.value = Math.max(1, (Number(i.value) || 30) - 5);
      preview();
    });
    body.querySelector('#gf-dur-plus').addEventListener('click', () => {
      const i = body.querySelector('#gf-duration');
      i.value = Math.min(1440, (Number(i.value) || 30) + 5);
      preview();
    });
    body.querySelector('#gf-ws').addEventListener('input', preview);
    body.querySelector('#gf-we').addEventListener('input', preview);
    body.querySelector('#gf-emoji').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      body.querySelectorAll('#gf-emoji button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
    });
    preview();

    let saving = false;
    UI.sheet({
      title: editing ? '编辑目标' : '新目标',
      body,
      actions: [
        { label: editing ? '保存' : '创建目标', kind: 'primary big', async onClick(close) {
          if (saving) return;
          const title = body.querySelector('#gf-title').value.trim();
          if (!title) { UI.toast('先起个名字', 'warn'); return; }
          const c = cur();
          if (c.freq_mode === 'weekdays' && !c.weekdays) { UI.toast('选一下每周哪几天', 'warn'); return; }
          if (c.window_start && !c.window_end) { UI.toast('窗口要填全开始和结束', 'warn'); return; }
          const payload = {
            title,
            emoji: body.querySelector('#gf-emoji .on').dataset.e,
            description: body.querySelector('#gf-desc').value.trim(),
            ...c,
            start_date: body.querySelector('#gf-start').value || undefined,
            end_date: body.querySelector('#gf-end').value || null,
          };
          saving = true;
          try {
            if (editing) await api.put(`/api/goals/${goal.id}`, payload);
            else await api.post('/api/goals', payload);
            close();
            UI.toast(editing ? '已保存' : '目标建好了，今天就开始吧 🌱', 'ok');
            if (onSaved) onSaved();
          } catch (e) {
            saving = false;
            UI.toast(e.message, 'err');
          }
        } },
      ],
    });
  },

  async openDetail(goal, { onChanged }) {
    try {
      const data = await api.get(`/api/goals/${goal.id}`);
      const g = data.goal;
      const body = document.createElement('div');
      body.className = 'goal-detail';
      const ms = data.monthCheckins || [];
      const credited = ms.filter((c) => c && c.status === 'credited');
      const isOwner = !(window.App && App.user && g.owner_id != null && Number(g.owner_id) !== Number(App.user.id));
      const renderRecord = (c) => {
        const st = c.status || 'credited';
        const isCred = st === 'credited';
        const label = st === 'revoked' ? '已撤销（未计分）' : st === 'rejected' ? '已驳回（未计分）' : `${UI.esc(st)}（未计分）`;
        const cls = st === 'rejected' ? 'gd-status-rejected' : 'gd-status-muted';
        const reason = c.reason ? ` · ${UI.esc(c.reason)}` : '';
        return `
            <div class="gd-item is-${UI.esc(st)}" data-status="${UI.esc(st)}">
              <span>${UI.fmtDate(c.check_date)}</span>
              <span>${c.duration_min} 分钟${reason}</span>
              ${isCred ? `<b class="ok-txt">+${UI.fmtNum(c.points)}</b>` : `<b class="${cls}">${label}</b>`}
            </div>`;
      };
      body.innerHTML = `
        <div class="gd-top">
          <div class="gd-emoji">${g.emoji}</div>
          <div class="gd-info">
            <div class="gd-title">${UI.esc(g.title)}</div>
            <div class="gd-meta">${freqText(g)} · ${g.customPoints != null ? `每次固定 +${UI.fmtNum(g.customPoints)} 分` : `每次约 +${UI.fmtNum(g.perCheckinPoints)} 分`}</div>
          </div>
          <div class="gd-streak">${window.icon('flame')}<b>${g.streak_count}</b><span>天</span></div>
        </div>
        ${g.description ? `<p class="gd-desc">${UI.esc(g.description)}</p>` : ''}
        ${g.nextMilestone ? `
        <div class="gd-milestone">
          再连 <b>${g.nextMilestone.remaining}</b> 次，奖励 +${UI.fmtNum(g.nextMilestone.p)} 分
          <div class="mil-bar"><i style="width:${Math.min(100, (g.streak_count / g.nextMilestone.n) * 100)}%"></i></div>
        </div>` : ''}
        <div class="gd-stats">
          <div><b>${credited.length}</b><span>本月打卡</span></div>
          <div><b>${g.streak_best}</b><span>最长连续</span></div>
          <div><b>${g.customPoints != null ? '自定义' : g.ratio}</b><span>性价比</span></div>
        </div>
        <div class="gd-list-title">本月记录${ms.length > credited.length ? `（有效 ${credited.length} / 共 ${ms.length}）` : ''}</div>
        <div class="gd-list">
          ${ms.length ? ms.map(renderRecord).join('') : '<div class="gd-empty">这个月还没有记录</div>'}
        </div>
      `;
      const actions = [];
      if (isOwner && (g.status === 'active' || g.status === 'draft')) {
        actions.push({ label: '编辑', onClick: (close) => { close(); GoalForm.open({ goal: g, onSaved: onChanged }); } });
      }
      actions.push({
        label: isOwner && (g.status === 'active' || g.status === 'draft') ? '放弃目标' : '知道了',
        kind: isOwner && (g.status === 'active' || g.status === 'draft') ? 'danger' : '',
        async onClick(close) {
          if (!isOwner || (g.status !== 'active' && g.status !== 'draft')) return close();
          const yes = await UI.confirm(`确定放弃「${UI.esc(g.title)}」吗？<br/>已得的积分保留，记录还在，30 天内不能重建同名目标。`, { danger: true, okLabel: '放弃' });
          close();
          if (!yes) return;
          try {
            await api.post(`/api/goals/${g.id}/abandon`);
            UI.toast('已放弃，记录和积分都还在', 'warn');
            if (onChanged) onChanged();
          } catch (e) {
            UI.toast(e.message, 'err');
          }
        },
      });
      UI.sheet({ title: '目标详情', body, actions });
    } catch (e) {
      UI.toast(e.message, 'err');
    }
  },
};

const STAGE_BADGE = {
  draft: { label: '草稿', cls: 'gray' },
  active: { label: '进行中', cls: 'active' },
  reviewing: { label: '待验收', cls: 'reviewing' },
  achieved: { label: '已达成', cls: 'achieved' },
  abandoned: { label: '已放弃', cls: 'abandoned' },
};

// 小目标新建 / 编辑表单
const StageGoalForm = {
  async open({ goal, onSaved }) {
    const editing = !!goal;
    const g = goal || {
      title: '', emoji: '🏁', description: '', accept_criteria: '', est_total_min: 600,
      difficulty: 3, start_date: null, end_date: null, status: 'draft', custom_points: null,
    };
    const EMOJIS = ['🏁', '🎓', '📖', '🏃', '🎸', '💪', '✈️', '🏠', '💍', '📷', '🎨', '🥇', '🧗', '🏊', '🚵', '🌱'];
    const DIFF_COEF = { 1: 1.0, 2: 1.2, 3: 1.5, 4: 1.8, 5: 2.2 };
    const diffHintMap = { 1: '几乎无门槛', 2: '稍微用点力', 3: '需要专门腾时间', 4: '比较难', 5: '需要长期投入' };
    const body = document.createElement('div');
    body.className = 'goal-form';
    body.innerHTML = `
      <div class="gf-row gf-title-row">
        <div class="emoji-pick" id="sf-emoji">
          ${EMOJIS.map((e) => `<button type="button" data-e="${e}" class="${e === g.emoji ? 'on' : ''}">${e}</button>`).join('')}
        </div>
        <input id="sf-title" maxlength="30" placeholder="小目标名称，比如：考过雅思 6.5" value="${UI.esc(g.title)}"/>
      </div>
      <div class="gf-row">
        <label class="gf-label">验收标准（必填，≤500 字）</label>
        <textarea id="sf-criteria" rows="3" maxlength="500" placeholder="写成能被「是 / 否」回答的标准，比如：雅思模考 ≥6.5，附成绩单截图">${UI.esc(g.accept_criteria)}</textarea>
      </div>
      <div class="gf-row">
        <label class="gf-label">预估总时长（分钟）</label>
        <div class="gf-inline">
          <button type="button" class="step-btn" id="sf-min-minus">−</button>
          <input id="sf-est" type="number" min="60" max="100000" step="60" value="${g.est_total_min}"/>
          <button type="button" class="step-btn" id="sf-min-plus">+</button>
        </div>
      </div>
      <div class="gf-row">
        <label class="gf-label">难度 <span class="gf-diff-val" id="sf-diff-val">${g.difficulty}</span></label>
        <input id="sf-difficulty" type="range" min="1" max="5" step="1" value="${g.difficulty}"/>
        <div class="gf-diff-hint" id="sf-diff-hint">${diffHintMap[g.difficulty] || ''}</div>
      </div>
      <div class="gf-row">
        <label class="gf-label">达成积分</label>
        <div class="freq-seg" id="sf-points-mode">
          <button type="button" data-v="auto" class="${g.custom_points == null ? 'on' : ''}">自动算</button>
          <button type="button" data-v="custom" class="${g.custom_points != null ? 'on' : ''}">自定义</button>
        </div>
        <div class="cp-extra ${g.custom_points != null ? '' : 'hidden'}" id="sf-cp-extra">
          <div class="cp-presets" id="sf-cp-presets">
            ${[100, 200, 500, 800].map((p) => `<button type="button" class="cp-pre ${Number(g.custom_points) === p ? 'on' : ''}" data-p="${p}">${p}</button>`).join('')}
          </div>
          <div class="gf-inline">
            <input id="sf-custom-points" type="number" min="1" max="9999" placeholder="自定义总积分" value="${g.custom_points != null ? g.custom_points : ''}"/>
          </div>
        </div>
      </div>
      <div class="gf-row">
        <label class="gf-label">起止日期（结束留空 = 长期）</label>
        <div class="gf-inline">
          <input id="sf-start" type="date" value="${g.start_date || new Date().toISOString().slice(0, 10)}"/>
          <span>–</span>
          <input id="sf-end" type="date" value="${g.end_date || ''}"/>
        </div>
      </div>
      <div class="gf-row">
        <label class="gf-label">备注（可选）</label>
        <textarea id="sf-desc" rows="2" maxlength="200" placeholder="补充背景、方法，或给自己鼓鼓劲">${UI.esc(g.description)}</textarea>
      </div>
      <div class="gf-preview sf-preview" id="sf-preview"></div>
      ${!editing ? `
      <div class="gf-row zf-entry">
        <button type="button" class="ghost-btn" id="sf-zoowy">🐾 不知道怎么定？让 zoowy 按大目标帮你拆</button>
      </div>` : ''}
    `;

    function cur() {
      const pointsMode = body.querySelector('#sf-points-mode .on').dataset.v;
      const cpRaw = body.querySelector('#sf-custom-points').value;
      const cp = pointsMode === 'custom' && cpRaw !== '' ? Number(cpRaw) : null;
      return {
        est_total_min: Number(body.querySelector('#sf-est').value) || 600,
        difficulty: Number(body.querySelector('#sf-difficulty').value) || 3,
        custom_points: (cp != null && Number.isInteger(cp) && cp > 0) ? cp : null,
      };
    }
    function totalPoints() {
      const c = cur();
      if (c.custom_points != null) return c.custom_points;
      const coef = DIFF_COEF[c.difficulty] || 1.5;
      return Math.min(Math.round(c.est_total_min * 0.5 * coef), 1200);
    }
    function preview() {
      const c = cur();
      const tag = c.custom_points != null
        ? '<span class="pv-tag ok">自定义固定分</span>'
        : `<span class="pv-tag ok">约 ${UI.fmtNum(c.est_total_min)} 分钟投入</span>`;
      body.querySelector('#sf-preview').innerHTML = `
        <div class="pv-left">
          <div class="pv-label">达成后预计入账</div>
          <div class="pv-val">+${UI.fmtNum(totalPoints())} 分</div>
        </div>
        <div class="pv-right">
          ${tag}
        </div>`;
    }
    body.querySelector('#sf-points-mode').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      body.querySelectorAll('#sf-points-mode button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      const extra = body.querySelector('#sf-cp-extra');
      if (b.dataset.v === 'custom') {
        extra.classList.remove('hidden');
        const inp = body.querySelector('#sf-custom-points');
        if (!inp.value) inp.value = 200;
        sfSyncPresets();
      } else {
        extra.classList.add('hidden');
      }
      preview();
    });
    function sfSyncPresets() {
      const val = Number(body.querySelector('#sf-custom-points').value);
      body.querySelectorAll('#sf-cp-presets .cp-pre').forEach((btn) => {
        btn.classList.toggle('on', Number(btn.dataset.p) === val);
      });
    }
    body.querySelector('#sf-cp-presets').addEventListener('click', (e) => {
      const b = e.target.closest('.cp-pre');
      if (!b) return;
      body.querySelector('#sf-custom-points').value = b.dataset.p;
      sfSyncPresets();
      preview();
    });
    body.querySelector('#sf-custom-points').addEventListener('input', () => {
      sfSyncPresets();
      preview();
    });
    body.querySelector('#sf-difficulty').addEventListener('input', (e) => {
      body.querySelector('#sf-diff-val').textContent = e.target.value;
      body.querySelector('#sf-diff-hint').textContent = diffHintMap[Number(e.target.value)] || '';
      preview();
    });
    body.querySelector('#sf-est').addEventListener('input', preview);
    body.querySelector('#sf-min-minus').addEventListener('click', () => {
      const i = body.querySelector('#sf-est');
      i.value = Math.max(60, (Number(i.value) || 600) - 60);
      preview();
    });
    body.querySelector('#sf-min-plus').addEventListener('click', () => {
      const i = body.querySelector('#sf-est');
      i.value = Math.min(100000, (Number(i.value) || 600) + 60);
      preview();
    });
    body.querySelector('#sf-emoji').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      body.querySelectorAll('#sf-emoji button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
    });
    preview();
    const zfEntry = body.querySelector('#sf-zoowy');
    if (zfEntry) zfEntry.addEventListener('click', () => ZoowyChat.open({ onApplied: onSaved }));

    let saving = false;
    UI.sheet({
      title: editing ? '编辑小目标' : '新小目标',
      body,
      actions: [
        { label: editing ? '保存' : '创建小目标', kind: 'primary big', async onClick(close) {
          if (saving) return;
          const title = body.querySelector('#sf-title').value.trim();
          if (!title) { UI.toast('先起个名字', 'warn'); return; }
          const criteria = body.querySelector('#sf-criteria').value.trim();
          if (!criteria) { UI.toast('验收标准是必填的，写清怎么算数', 'warn'); return; }
          const end = body.querySelector('#sf-end').value;
          const start = body.querySelector('#sf-start').value;
          if (end && start && end < start) { UI.toast('结束日期不能早于开始日期', 'warn'); return; }
          const payload = {
            type: 'stage',
            title,
            emoji: body.querySelector('#sf-emoji .on').dataset.e,
            description: body.querySelector('#sf-desc').value.trim(),
            accept_criteria: criteria,
            est_total_min: Number(body.querySelector('#sf-est').value) || 600,
            difficulty: Number(body.querySelector('#sf-difficulty').value) || 3,
            custom_points: cur().custom_points,
            start_date: start || undefined,
            end_date: end || null,
          };
          saving = true;
          try {
            if (editing) await api.put(`/api/goals/${goal.id}`, payload);
            else await api.post('/api/goals', payload);
            close();
            UI.toast(editing ? '已保存' : '小目标建好了，慢慢啃 🌱', 'ok');
            if (onSaved) onSaved();
          } catch (e) {
            saving = false;
            UI.toast(e.message, 'err');
          }
        } },
      ],
    });
  },
};

function freqText(g) {
  if (g.freq_mode === 'daily') return '每日';
  if (g.freq_mode === 'weekly') return `每周 ${g.freq_n} 次`;
  const names = ['一', '二', '三', '四', '五', '六', '日'];
  return '周' + (g.weekdays || '').split(',').map((d) => names[Number(d) - 1]).join('·');
}
