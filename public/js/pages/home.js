// 首页（Tab1）：像素拖拽日程表 + 问候横幅 + 手牌抽屉。
// 红线：时间块只改排程/完成态，不写积分；日常打卡走 goals 既有链路。
const HomePage = {
  state: { date: null, blocks: [], pool: [] },

  async render(root) {
    if (App.isGuest()) { this.renderGuest(root); return; }
    const E = window.SCH_ENGINE;
    this.state.date = this.state.date || E.todayStr();
    root.innerHTML = '<div class="page-loading">加载中…</div>';
    this._root = root;
    try {
      const home = await api.get('/api/home');
      App.state.partner = home.partner;
      this._home = home;
      await this.loadSchedule();
      this.renderFull(root);
    } catch (e) {
      root.innerHTML = `<div class="empty big"><div class="empty-emoji">😿</div><div>${UI.esc(e.message)}</div><button class="btn primary" id="retry">重试</button></div>`;
      const r = root.querySelector('#retry'); if (r) r.addEventListener('click', () => HomePage.render(root));
    }
  },

  renderGuest(root) {
    const d = new Date();
    const dateStr = `${d.getMonth() + 1}月${d.getDate()}日 周${'日一二三四五六'[d.getDay()]}`;
    root.innerHTML = `
      <header class="page-head home-head"><div>
        <div class="hello">${UI.greeting()}，游客 <span class="hello-avatar">🐾</span></div>
        <div class="date-line">${dateStr}</div>
      </div></header>
      <section class="balance-banner"><div class="bb-left">
        <div class="bb-label">${window.icon('coin')} 可用积分</div>
        <div class="bb-balance">0</div><div class="bb-yuan">≈ ¥0</div>
      </div><div class="bb-right">
        <div class="bb-chip">${window.icon('flame')}<b>0</b> 天连续</div>
        <div class="bb-chip">本月 +0</div>
      </div></section>
      <section class="sec"><div class="empty">
        <div class="empty-emoji">🌱</div>
        <div class="empty-title">登录后开启像素日程表</div>
        <div class="empty-sub">拖拽安排今天的时间块，日常目标打卡攒积分</div>
        <button class="btn primary" id="go-goals">去建目标</button>
      </div></section>
      <section class="sec"><div class="auth-entry-actions">
        <button class="btn primary" data-auth="login">登录</button>
        <button class="btn" data-auth="register">注册</button>
      </div></section>`;
    UI.bindAuthEntry(root);
    const g = root.querySelector('#go-goals'); if (g) g.addEventListener('click', () => UI.requireAuth());
  },

  async loadSchedule() {
    const E = window.SCH_ENGINE;
    const [rangeRes, poolRes] = await Promise.all([
      api.scheduleGetRange(this.state.date, this.state.date).catch(() => ({ blocks: [] })),
      api.scheduleGetPool().catch(() => ({ pool: [] })),
    ]);
    this.state.blocks = (rangeRes.blocks || []).map((b) => ({
      id: b.id, sourceType: b.sourceType, sourceId: b.sourceId,
      title: b.title, note: b.note, startMin: b.startMin, durationMin: b.durationMin,
      done: !!b.done, remind: !!b.remind,
    }));
    this.state.pool = poolRes.pool || [];
  },

  renderFull(root) {
    const { me, partner, balance, monthPoints, currentStreak } = this._home;
    const E = window.SCH_ENGINE;
    const dateStr = `${E.fmtDateCN(this.state.date)} 周${E.wdayCN(this.state.date)}`;
    const isToday = this.state.date === E.todayStr();

    root.innerHTML = `
      <header class="page-head home-head"><div>
        <div class="hello">${UI.greeting()}，${UI.esc(me.username)} <span class="hello-avatar">${UI.esc(me.avatar)}</span></div>
        <div class="date-line">${dateStr}</div>
      </div></header>

      <section class="balance-banner"><div class="bb-left">
        <div class="bb-label">${window.icon('coin')} 可用积分</div>
        <div class="bb-balance" id="bb-balance">${UI.fmtNum(balance)}</div>
        <div class="bb-yuan">≈ ¥${UI.fmtYuan(balance)}</div>
      </div><div class="bb-right">
        <div class="bb-chip">${window.icon('flame')}<b id="bb-streak">${currentStreak}</b> 天连续</div>
        <div class="bb-chip">本月 +${UI.fmtNum(monthPoints)}</div>
      </div></section>

      <div class="sch-layout">
        <div>
          <div class="sch-header">
            <div class="sch-title">${isToday ? '今日排程' : '日程表'}</div>
            <div class="sch-date-nav">
              <button class="nav-btn" id="sch-prev">${window.icon('left')}</button>
              <span class="sch-date-label">${dateStr}</span>
              <button class="nav-btn" id="sch-next">${window.icon('right')}</button>
            </div>
            <div class="sch-actions">
              <button class="btn outline" id="sch-import">${window.icon('download')} 导入今日</button>
              <button class="btn primary" id="sch-add">${window.icon('plus')} 新建</button>
            </div>
          </div>
          <div class="sch-body" id="sch-scroll-wrap" style="max-height:62vh;overflow:auto;">
            <div id="sch-grid"></div>
          </div>
        </div>

        <div class="sch-pool" id="sch-pool">
          <div class="sch-pool-head">
            <span class="sch-pool-title">${window.icon('star')} 待排入日程</span>
            <span class="sch-pool-count" id="pool-count">${this.state.pool.length} 项</span>
          </div>
          <div class="sch-pool-list" id="pool-list"></div>
        </div>
      </div>

      ${partner ? `
      <section class="sec partner-strip" id="partner-strip">
        <span class="ps-avatar">${UI.esc(partner.avatar)}</span>
        <div class="ps-text"><b>${UI.esc(partner.username)}</b>${this.partnerTodayText()}</div>
        <button class="ghost-btn" id="to-partner">去看看</button>
      </section>` : ''}
    `;

    this.renderTimeline();
    this.renderPool();
    this.bindActions(root);
  },

  renderTimeline() {
    const grid = this._root.querySelector('#sch-grid');
    if (!grid) return;
    const wrap = this._root.querySelector('#sch-scroll-wrap');
    window.SCH_TIMELINE.mount(grid, {
      date: this.state.date,
      blocks: this.state.blocks,
      api: api,
      scrollParent: wrap,
      onChange: () => this.refresh(),
      onTap: (b) => this.openDetail(b),
    });
  },

  renderPool() {
    const list = this._root.querySelector('#pool-list');
    const count = this._root.querySelector('#pool-count');
    if (!list) return;
    if (count) count.textContent = `${this.state.pool.length} 项`;
    if (!this.state.pool.length) {
      list.innerHTML = '<div class="sch-pool-empty">待办都排好了，去「目标」页建新的吧</div>';
      return;
    }
    list.innerHTML = this.state.pool.map((t) => `
      <div class="sch-pool-card" data-id="${t.id}">
        <div class="pc-title">${UI.esc(t.title)}</div>
        <div class="pc-meta">${t.estimatedMinutes ? `${t.estimatedMinutes}′` : '待办'}${t.dueDate ? ` · 截 ${UI.fmtDateShort(t.dueDate)}` : ''}</div>
      </div>`).join('');
    // 点击池中卡 → 快速排入当前时段
    list.querySelectorAll('.sch-pool-card').forEach((card) => {
      card.addEventListener('click', () => {
        const id = Number(card.dataset.id);
        this.quickPlace(id);
      });
    });
  },

  async quickPlace(todoId) {
    const t = this.state.pool.find((x) => x.id === todoId);
    if (!t) return;
    const E = window.SCH_ENGINE;
    // 找一个空档：默认当前时间往后，跳过已占区间
    let start = E.snapMin(E.nowMin());
    const occupied = this.state.blocks.slice().sort((a, b) => a.startMin - b.startMin);
    const dur = Math.max(15, t.estimatedMinutes || 30);
    for (const b of occupied) {
      if (start + dur <= b.startMin) break;
      start = Math.max(start, b.startMin + b.durationMin);
      start = E.snapMin(start);
    }
    if (start + dur > 1440) start = E.snapMin(Math.max(0, 1440 - dur));
    try {
      await api.createBlock({
        block_date: this.state.date, start_min: start, duration_min: dur,
        source_type: 'todo', source_id: todoId, title: t.title,
      });
      E.dust(window.innerWidth / 2, window.innerHeight / 2, { count: 8 });
      UI.toast(`已排入 ${E.minToHHMM(start)}`, 'ok');
      await this.refresh();
    } catch (e) { UI.toast(e.message || '排入失败', 'err'); }
  },

  bindActions(root) {
    const E = window.SCH_ENGINE;
    const prev = root.querySelector('#sch-prev');
    const next = root.querySelector('#sch-next');
    if (prev) prev.addEventListener('click', () => { this.state.date = E.addDaysStr(this.state.date, -1); this.refresh(); });
    if (next) next.addEventListener('click', () => { this.state.date = E.addDaysStr(this.state.date, 1); this.refresh(); });
    const imp = root.querySelector('#sch-import');
    if (imp) imp.addEventListener('click', () => this.importDaily());
    const add = root.querySelector('#sch-add');
    if (add) add.addEventListener('click', () => this.quickCreate());
    const tp = root.querySelector('#to-partner');
    if (tp) tp.addEventListener('click', () => App.showTab('partner'));
  },

  async importDaily() {
    try {
      const res = await api.importDaily(this.state.date);
      const n = res.imported || 0;
      if (n > 0) { UI.toast(`导入 ${n} 个日常目标`, 'ok'); await this.refresh(); }
      else UI.toast('今天没有可导入的新日常', 'warn');
    } catch (e) { UI.toast(e.message || '导入失败', 'err'); }
  },

  quickCreate() {
    const E = window.SCH_ENGINE;
    const body = document.createElement('div');
    body.className = 'sch-detail';
    body.innerHTML = `
      <div class="sd-title">新建时间块</div>
      <div class="sd-row"><span class="sd-label">名称</span><input class="sd-val" id="qc-title" style="flex:1;border:2px solid var(--line-strong);background:var(--card);padding:4px 6px;font-size:12px;" maxlength="60" placeholder="比如：读书 30 分钟"></div>
      <div class="sd-row"><span class="sd-label">开始</span><input class="sd-val" id="qc-start" type="time" value="${E.minToHHMM(E.snapMin(E.nowMin()))}" style="border:2px solid var(--line-strong);background:var(--card);padding:4px 6px;font-size:12px;"></div>
      <div class="sd-row"><span class="sd-label">时长</span>
        <select class="sd-val" id="qc-dur" style="border:2px solid var(--line-strong);background:var(--card);padding:4px 6px;font-size:12px;">
          ${[15, 30, 45, 60, 90, 120].map((m) => `<option value="${m}">${m} 分钟</option>`).join('')}
        </select>
      </div>`;
    UI.sheet({
      title: '新建时间块', body,
      actions: [
        { label: '取消', onClick: (c) => c() },
        { label: '创建', kind: 'primary', onClick: async (c) => {
          const title = body.querySelector('#qc-title').value.trim();
          if (!title) { UI.toast('请填名称', 'err'); return; }
          const start = E.hhmmToMin(body.querySelector('#qc-start').value);
          const dur = Number(body.querySelector('#qc-dur').value);
          try {
            await api.createBlock({ block_date: HomePage.state.date, start_min: start, duration_min: dur, source_type: 'custom', title });
            c(); E.dust(window.innerWidth / 2, window.innerHeight / 2, { count: 8 }); UI.toast('已创建', 'ok');
            await HomePage.refresh();
          } catch (e) { UI.toast(e.message || '创建失败', 'err'); }
        } },
      ],
    });
  },

  openDetail(block) {
    const E = window.SCH_ENGINE;
    const isDaily = block.sourceType === 'daily';
    const body = document.createElement('div');
    body.className = 'sch-detail';
    body.innerHTML = `
      <div class="sd-title">${UI.esc(block.title)}</div>
      <div class="sd-row"><span class="sd-label">时段</span><span class="sd-val">${E.minToHHMM(block.startMin)}–${E.minToHHMM(block.startMin + block.durationMin)}</span></div>
      <div class="sd-row"><span class="sd-label">时长</span><span class="sd-val">${block.durationMin} 分钟</span></div>
      <div class="sd-row"><span class="sd-label">类型</span><span class="sd-val">${({ daily: '日常修行', mini: '小目标', todo: '待办', custom: '自定义' })[block.sourceType] || '自定义'}</span></div>
      <div class="sd-row"><span class="sd-label">状态</span><span class="sd-val">${block.done ? '已完成' : '进行中'}</span></div>
      ${block.note ? `<div class="sd-row"><span class="sd-label">备注</span><span class="sd-val">${UI.esc(block.note)}</span></div>` : ''}
      <div style="margin-top:10px;font-size:11px;color:var(--ink-3);">拖拽移动改时段，拖顶/底把手改时长。</div>`;
    const actions = [];
    // 日常目标块：打卡走既有 goals 链路（含积分）
    if (isDaily && !block.done && block.sourceId) {
      actions.push({ label: '去打卡', kind: 'primary', onClick: async (c) => {
        c();
        try {
          const res = await api.get('/api/goals');
          const goal = (res.goals || []).find((g) => g.id === block.sourceId);
          if (goal && typeof CheckinSheet !== 'undefined') CheckinSheet.open(goal, { onSuccess: () => HomePage.refresh() });
          else UI.toast('目标已失效，刷新看看', 'warn');
        } catch (e) { UI.toast(e.message, 'err'); }
      } });
    }
    // 切换完成态（不写积分，只改 block.done）
    actions.push({ label: block.done ? '标记未完成' : '标记完成', onClick: async (c) => {
      c();
      try { await api.updateBlock(block.id, { done: !block.done }); await HomePage.refresh(); }
      catch (e) { UI.toast(e.message, 'err'); }
    } });
    actions.push({ label: '删除', kind: 'danger', onClick: async (c) => {
      const yes = await UI.confirm('删除这个时间块？', { danger: true, okLabel: '删除' });
      if (!yes) return;
      try { await api.deleteBlock(block.id); c(); await HomePage.refresh(); }
      catch (e) { UI.toast(e.message, 'err'); }
    } });
    UI.sheet({ title: '时间块详情', body, actions });
  },

  partnerTodayText() {
    const pt = this._home && this._home.partnerToday;
    if (!pt) return '';
    if (!pt.checked) return pt.expected ? `今天还有 ${pt.expected} 张卡没打` : '今天还没打卡';
    return pt.expected > pt.checked ? `今天打了 ${pt.checked}/${pt.expected} 张卡` : `今天 ${pt.expected} 张卡全打完啦 🎉`;
  },

  async refresh() {
    if (!this._root || App.isGuest()) return;
    await this.loadSchedule();
    this.renderFull(this._root);
  },
};
