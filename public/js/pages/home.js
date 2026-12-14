// 首页（Tab1）：像素拖拽日程表 + 问候横幅 + 打牌式手牌抽屉。
// 红线：时间块只改排程/完成态，不写积分；日常打卡走 goals 既有链路。
// Phase A：默认紧凑窗口 07:00–24:00（17h × 32px/h 一屏零滚动）+ Dwell-Zoom
// 拖拽悬停 1.5 秒局部放大 ±2h 到 112px/h + 手牌真跨区拖拽 + 手机「日↔周」切换。
// Phase A-2（手机首页瘦身，老板目视审查后拍板）：
//   ① 删掉手机首页顶部大绿「可用积分」卡，顶部问候与两行木栏合并成一条 ≤56px 像素顶栏；
//   ② 日历窗口在手机上按首屏剩余高度自适应算 px/h（夹在 30–32），07:00–24:00 一屏零截断；
//   ③ 周视图去掉底部横排刻度，改最左侧竖排 07/10/13/16/19/22/24 时间轴 + 每小时水平虚线。
// 默认一整块 07:00–24:00，细节由停留放大查看。
const HomePage = {
  state: {
    date: null,
    view: 'day',          // 'day' | 'week'（手机端；桌面强制 day）
    weekStart: null,      // 周视图的周一日期
    weekDays: [],         // 周视图 7 天的块
    pool: [],
    drawerOpen: false,
    blocks: [],
  },

  async render(root) {
    if (App.isGuest()) { this.renderGuest(root); return; }
    const E = window.SCH_ENGINE;
    this.state.date = this.state.date || E.todayStr();
    this.state.weekStart = this.state.weekStart || E.mondayOf(this.state.date);
    root.innerHTML = '<div class="page-loading">加载中…</div>';
    this._root = root;
    try {
      const home = await api.get('/api/home');
      App.state.partner = home.partner;
      this._home = home;
      if (!await this.loadSchedule() || !root.isConnected || App.isGuest()) return;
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
    const generation = api.generation;
    const request = this._scheduleRequest = (this._scheduleRequest || 0) + 1;
    const jobs = [api.scheduleGetRange(this.state.date, this.state.date)];
    // 周视图：一次拉 7 天（复用 scheduleGetRange，无新接口）
    if (this.state.view === 'week') {
      const from = this.state.weekStart;
      const to = E.addDaysStr(from, 6);
      jobs.push(api.scheduleGetRange(from, to));
    }
    const [rangeRes, weekRes] = await Promise.all(jobs);
    if (request !== this._scheduleRequest || generation !== api.generation) return false;
    this.state.blocks = (rangeRes.blocks || []).map((b) => ({
      id: b.id, sourceType: b.sourceType, sourceId: b.sourceId,
      title: b.title, note: b.note, startMin: b.startMin, durationMin: b.durationMin,
      done: !!b.done, remind: !!b.remind, revision: b.revision,
    }));
    this.state.pool = rangeRes.pool || [];
    if (weekRes) this.state.weekDays = weekRes.blocks || [];
    return true;
  },

  renderFull(root) {
    if (this.state.view === 'week') {
      this._handDrag?.destroy();
      this._timeline?.destroy();
      this._handDrag = null;
      this._timeline = null;
    }
    const { me, partner, balance, monthPoints, currentStreak } = this._home;
    const E = window.SCH_ENGINE;
    const dateStr = `${E.fmtDateCN(this.state.date)} 周${E.wdayCN(this.state.date)}`;
    const isToday = this.state.date === E.todayStr();
    const isWeek = this.state.view === 'week';
    // 顶栏单行标签：日视图「12月11日 周五」；周视图「12/7–12/13」精简跨度
    const navLabel = isWeek ? this.weekBarLabel() : dateStr;

    root.innerHTML = `
      <div class="sch-topbar">
        <div class="sch-view-seg" id="sch-view-seg" role="group" aria-label="视图切换">
          <button type="button" data-view="day" class="${isWeek ? '' : 'on'}">日</button>
          <button type="button" data-view="week" class="${isWeek ? 'on' : ''}">周</button>
        </div>
        <div class="sch-date-nav">
          <button class="nav-btn" id="sch-prev" aria-label="前一天">${window.icon('left')}</button>
          <span class="sch-date-label" id="sch-date-label">${navLabel}</span>
          <button class="nav-btn" id="sch-next" aria-label="后一天">${window.icon('right')}</button>
        </div>
        <div class="sch-actions">
          <button class="sch-tbtn" id="sch-import" title="导入今天的日常目标" aria-label="导入今日">${window.icon('download')}<span>导入</span></button>
          <button class="sch-tbtn primary" id="sch-add" title="新建时间块" aria-label="新建时间块">${window.icon('plus')}<span>新建</span></button>
          <button type="button" class="sch-tbtn" aria-label="排程助手与站内提醒" data-schedule-assistant="plan">排程</button>
        </div>
      </div>

      <div class="sch-layout">
        <div>
          <div id="sch-stage"></div>
          <div class="sch-body" id="sch-scroll-wrap" ${isWeek ? 'hidden' : ''}>
            <div id="sch-grid"></div>
          </div>
        </div>

        <div class="sch-pool sch-pool-drawer${this.state.drawerOpen ? ' is-open' : ''}" id="sch-pool">
          <div class="sch-pool-head" id="pool-toggle">
            <span class="sch-pool-title"><span class="dp-caret">${window.icon('star')}</span> 拖上来安排</span>
            <span class="sch-pool-count" id="pool-count">${this.state.pool.length} 张手牌</span>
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

    // 顶栏副标题里的问候只做 aria-label（视觉上单行，绝不再占一屏高度）
    const bar = root.querySelector('.sch-topbar');
    if (bar) bar.setAttribute('aria-label', `${UI.greeting()}，${me.username}`);

    if (isWeek) this.renderWeek();
    else this.renderTimeline();
    this.renderPool();
    this.bindActions(root);
  },

  weekLabel() {
    const E = window.SCH_ENGINE;
    const a = E.fmtDateCN(this.state.weekStart);
    const b = E.fmtDateCN(E.addDaysStr(this.state.weekStart, 6));
    return `${a}–${b}`;
  },

  /* 顶栏用的极简周跨度「12/7–12/13」：单行放得下，完整日期只留在 aria-label */
  weekBarLabel() {
    const E = window.SCH_ENGINE;
    const short = (s) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
    return `${short(this.state.weekStart)}–${short(E.addDaysStr(this.state.weekStart, 6))}`;
  },

  /* 手机首屏剩余高度 → 日视图每小时像素。
     基准：首屏 844 - 顶栏(≈64 含外边距) - 手牌细条(≈50) - 6-Tab 导航(64 + 底部留白 12) - 页内留白(≈14) ≈ 640px，
     再减容器上下 padding 24px，17 小时窗口 → 约 36px/h；夹在 30–32，保证 07:00–24:00 一屏零截断且留余量，
     32px/h 下整表 544px，仍有余量不顶满。桌面端由 schedule-panel.js 按 900 高视口算（同样 30–34）。 */
  timelinePxPerHour() {
    const isMobile = !window.matchMedia || window.matchMedia('(max-width: 959px)').matches;
    const E = window.SCH_ENGINE;
    if (!isMobile) return E.timelinePxPerHourFor();
    const vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight || 844;
    // 移动浏览器按 390×844 设计；地址栏收缩后的更矮视口按 844 基准算，避免表格被压得过扁
    const base = Math.max(vh, 780);
    const avail = base - 56 - 50 - 76 - 14;
    return Math.max(30, Math.min(32, Math.floor(E.compactPxPerHour(avail))));
  },

  renderTimeline() {
    // 重绘前先销毁旧实例的监听（避免同一 DOM 被多次挂载后重复响应手势）
    if (this._timeline && this._timeline.destroy) { try { this._timeline.destroy(); } catch (_) {} }
    if (this._handDrag && this._handDrag.destroy) { try { this._handDrag.destroy(); } catch (_) {} }
    this._timeline = null;
    this._handDrag = null;
    const grid = this._root.querySelector('#sch-grid');
    if (!grid) return;
    const wrap = this._root.querySelector('#sch-scroll-wrap');
    const pxH = this.timelinePxPerHour();
    const tl = window.SCH_TIMELINE.mount(grid, {
      date: this.state.date,
      blocks: this.state.blocks,
      api: api,
      scrollParent: wrap,
      pxPerHour: pxH,
      onChange: (kind, message) => this.scheduleFeedback(kind, message),
      onTap: (b) => this.openDetail(b),
      onDrop: (todoId, startMin, dur) => this.placeAt(todoId, startMin, dur),
    });
    this._timeline = tl;
    // 首屏可用高度 = 视口 - 顶栏 - 手牌抽屉 - Tab 导航：直接锁在 .sch-body 上，
    // 让「07:00–24:00 一整段」严格落在一屏内，只有块越到 07:00 之前扩窗时才允许滚动。
    if (wrap && pxH) {
      const win = (tl.segstate && tl.segstate.win) || window.SCH_ENGINE.windowFor(this.state.blocks);
      const bar = this._root.querySelector('.sch-topbar');
      const barH = bar ? bar.getBoundingClientRect().height : 52;
      const vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
      // 56px = 手牌细条的「允许露出」上限（收起态只露把手 + 一行卡槽）
      const avail = vh - barH - 56 - 64 - 12;
      const need = ((win.to - win.from) / 60) * pxH + 24;
      // 默认窗口刚好收成一屏（need ≤ avail）：地址栏收缩等导致 avail 变小时，
      // 窗口外扩等导致 need 变大时才允许滚动，绝不把 07:00–24:00 截成需要滚动才看得到
      wrap.style.maxHeight = Math.round(need) + 'px';
      wrap.dataset.avail = String(Math.round(avail));
      wrap.dataset.pxHour = String(pxH);
    }
    // 手牌 → 时间轴真跨区拖拽
    const hand = this._root.querySelector('#pool-list');
    if (hand && window.SCH_TIMELINE.makeHandDrag) {
      if (this._handDrag) this._handDrag.destroy();
      this._handDrag = window.SCH_TIMELINE.makeHandDrag({
        handRoot: hand,
        timeline: tl,
        durationOf: (id) => {
          const t = this.state.pool.find((x) => x.id === id);
          return Math.max(15, (t && t.estimatedMinutes) || 30);
        },
        onDrop: (todoId, startMin, dur) => this.placeAt(todoId, startMin, dur),
      });
    }
    // 点击「屏幕空白处」→ 平滑回缩到紧凑总览（老板规则 3）。
    // 注意：按钮/输入框/手牌抽屉/时间轴本身都不算空白，点它们不应打断放大。
    if (!this._blankBound) {
      this._blankBound = true;
      this._root.addEventListener('pointerdown', (ev) => {
        if (!this._timeline || !this._timeline.segstate || !this._timeline.segstate.zoomed) return;
        if (ev.target.closest('button, a, input, select, textarea, label')) return;
        if (ev.target.closest('#sch-scroll-wrap, .sch-pool-card, .sch-pool-drawer, .sch-week, .sheet, .sheet-backdrop')) return;
        this._timeline.clearZoom(true);
      });
    }
  },

  /* 手机端整周栅格：左侧竖排时间刻度栏 + 周一~周日 7 列（与日视图同一套 07:00–24:00 窗口），
     只画块不编辑；点击某列 → 切到该日精细编辑。
     老板指令：时间刻度必须竖排在最左侧、底部不许再出现横排刻度、默认完整到 24:00；
     每小时淡虚线由 CSS 在每列背景上画，因此块与刻度天然同高对齐。 */
  renderWeek() {
    const E = window.SCH_ENGINE;
    const stage = this._root.querySelector('#sch-stage');
    if (!stage) return;
    const start = this.state.weekStart;
    const w0 = E.WEEK_WINDOW.start;
    const w1 = E.WEEK_WINDOW.end;
    const pxH = E.DENSITY.week;
    const bodyH = Math.round(((w1 - w0) / 60) * pxH);
    const RAIL_LABELS = [7, 10, 13, 16, 19, 22, 24];   // 每 3 小时一档，末尾明确标 24:00
    const today = E.todayStr();
    const days = [];
    for (let i = 0; i < 7; i++) days.push(E.addDaysStr(start, i));
    const byDay = new Map(days.map((d) => [d, []]));
    for (const b of this.state.weekDays) {
      const d = b.blockDate || b.block_date || b.date || '';
      if (byDay.has(d)) byDay.get(d).push(b);
    }
    const has = this.state.weekDays.length > 0;

    // 左侧时间刻度：07:00 顶对齐、24:00 底对齐，其余居中压在对应的小时线上
    let rail = '<div class="swr-ticks">';
    for (const h of RAIL_LABELS) {
      const y = Math.round(((h * 60 - w0) / 60) * pxH);
      const cls = h * 60 === w0 ? ' is-top' : (h * 60 === w1 ? ' is-bot' : '');
      rail += `<span class="swr-tick${cls}" data-min="${h * 60}" style="top:${y}px">${h === 24 ? '24:00' : E.minToHHMM(h * 60)}</span>`;
    }
    rail += '</div>';
    // 每小时水平参考线（覆盖刻度栏右侧 7 列，块与刻度靠它肉眼对齐）
    let lines = '<div class="swr-lines">';
    for (let m = w0; m <= w1; m += 60) {
      const y = Math.round(((m - w0) / 60) * pxH);
      const major = (m - w0) % 180 === 0;
      lines += `<div class="swr-line${major ? ' is-major' : ''}" style="top:${y}px"></div>`;
    }
    lines += '</div>';

    let html = `
      <div class="sch-week" data-px-hour="${pxH}" data-w0="${w0}" data-w1="${w1}">
        <div class="sch-week-top"><span class="sw-hint">点某天 → 回到当天精细编辑</span></div>
        <div class="sch-week-grid" id="sch-week-grid">
          <div class="sch-week-rail" style="--swr-body-h:${bodyH}px">
            <div class="swr-head"></div>
            ${rail}
          </div>
          <div class="sch-week-cols">${lines}`;
    days.forEach((d) => {
      const list = (byDay.get(d) || []).filter((b) => {
        const s = Number(b.startMin) || 0;
        return s + (Number(b.durationMin) || 0) > w0 && s < w1;
      });
      const totalMin = list.reduce((a, b) => a + (Number(b.durationMin) || 0), 0);
      const isToday = d === today;
      html += `<div class="sch-week-col${isToday ? ' is-today' : ''}" data-date="${d}">
        <div class="sch-week-head"><b>周${E.wdayCN(d)}</b><small>${Number(d.slice(8))}日</small></div>
        <div class="sch-week-body" style="height:${bodyH}px" data-count="${list.length}" data-hours="${Math.round(totalMin / 6) / 10}">`;
      for (const b of list) {
        const s = Math.max(w0, Number(b.startMin) || 0);
        const e = Math.min(w1, (Number(b.startMin) || 0) + (Number(b.durationMin) || 0));
        const top = ((s - w0) / 60) * pxH;
        const h = Math.max(2, ((e - s) / 60) * pxH);
        html += `<span class="sch-week-block${b.done ? ' done' : ''}" data-st="${b.sourceType || 'custom'}"
          style="top:${top.toFixed(1)}px;height:${h.toFixed(1)}px" title="${UI.esc(b.title)}"></span>`;
      }
      html += `</div></div>`;
    });
    // 空周提示压在表体正中（不额外撑高一屏，保证整周 07:00–24:00 落在一屏内）
    html += `${has ? '' : `<div class="sch-week-empty" style="top:${32 + bodyH / 2}px">这一周还没排时间块，点某天进去排一下</div>`}
      </div>
    </div>`;
    stage.innerHTML = html;
    stage.querySelectorAll('.sch-week-col').forEach((col) => {
      col.addEventListener('click', () => {
        this.state.date = col.dataset.date;
        this.state.view = 'day';
        this.refresh();
      });
    });
    const body = stage.querySelector('.sch-week-body');
    if (body) E.staggerIn(Array.from(stage.querySelectorAll('.sch-week-block')), { step: 0.01 });
  },

  renderPool() {
    const list = this._root.querySelector('#pool-list');
    const count = this._root.querySelector('#pool-count');
    if (!list) return;
    if (count) count.textContent = `${this.state.pool.length} 张手牌`;
    if (!this.state.pool.length) {
      list.innerHTML = '<div class="sch-pool-empty">手牌都打出去了，去「目标」页建新的吧</div>';
      return;
    }
    list.innerHTML = this.state.pool.map((t) => `
      <div class="sch-pool-card" data-id="${t.id}" role="button" tabindex="0"
           aria-label="待办 ${UI.esc(t.title)}，点按排入日程，或拖到时间轴落位">
        <div class="pc-title">${UI.esc(t.title)}</div>
        <div class="pc-meta">${t.estimatedMinutes ? `${t.estimatedMinutes}′` : '待办'}${t.dueDate ? ` · 截 ${UI.fmtDateShort(t.dueDate)}` : ''}</div>
      </div>`).join('');
    // 点击（含键盘 Enter）→ 快速排入（无障碍兜底，真拖拽由 makeHandDrag 接管）
    list.querySelectorAll('.sch-pool-card').forEach((card) => {
      card.addEventListener('click', () => this.quickPlace(Number(card.dataset.id)));
      card.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); this.quickPlace(Number(card.dataset.id)); }
      });
    });
  },

  /* 拖拽落位：按指针分钟创建时间块 */
  async placeAt(todoId, startMin, durMin) {
    const t = this.state.pool.find((x) => x.id === todoId);
    const E = window.SCH_ENGINE;
    const dur = Math.max(15, durMin || 30);
    const start = Math.max(0, Math.min(1440 - dur, startMin));
    try {
      await api.createBlock({
        block_date: this.state.date, start_min: start, duration_min: dur,
        source_type: 'todo', source_id: todoId, title: (t && t.title) || '待办',
      });
      E.dust(window.innerWidth / 2, window.innerHeight / 2, { count: 8 });
      await this.scheduleFeedback('success', `已放 ${E.minToHHMM(start)}–${E.minToHHMM(start + dur)}`);
    } catch (e) {
      if (e.code !== 'session_changed') await this.scheduleFeedback('conflict', e.message || '落位失败');
    }
  },

  async scheduleFeedback(kind, message) {
    if (App.isGuest() || App.state.tab !== 'home') return;
    UI.toast(message, kind === 'success' ? 'ok' : 'err');
    if (await this.refresh({ keepZoom: true })) this._timeline?.signal(kind, kind === 'success' ? '放好啦' : '没放成');
  },

  async quickPlace(todoId) {
    const t = this.state.pool.find((x) => x.id === todoId);
    if (!t) return;
    const E = window.SCH_ENGINE;
    const dur = Math.max(15, t.estimatedMinutes || 30);
    const start = E.firstQuickSlot(this.state.date, dur, this.state.blocks);
    if (start == null) return UI.toast('当天没有足够空档，请换一天', 'warn');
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
    const isWeek = this.state.view === 'week';
    const prev = root.querySelector('#sch-prev');
    const next = root.querySelector('#sch-next');
    if (prev) prev.addEventListener('click', () => {
      if (isWeek) this.state.weekStart = E.addDaysStr(this.state.weekStart, -7);
      else this.state.date = E.addDaysStr(this.state.date, -1);
      this.refresh();
    });
    if (next) next.addEventListener('click', () => {
      if (isWeek) this.state.weekStart = E.addDaysStr(this.state.weekStart, 7);
      else this.state.date = E.addDaysStr(this.state.date, 1);
      this.refresh();
    });
    const seg = root.querySelector('#sch-view-seg');
    if (seg) seg.querySelectorAll('button').forEach((btn) => btn.addEventListener('click', () => {
      const v = btn.dataset.view;
      if (v === this.state.view) return;
      this.state.view = v;
      if (v === 'week') this.state.weekStart = E.mondayOf(this.state.date);
      this.refresh();
    }));
    const imp = root.querySelector('#sch-import');
    if (imp) imp.addEventListener('click', () => this.importDaily());
    const add = root.querySelector('#sch-add');
    if (add) add.addEventListener('click', () => this.quickCreate());
    const tp = root.querySelector('#to-partner');
    if (tp) tp.addEventListener('click', () => App.showTab('partner'));
    const pt = root.querySelector('#pool-toggle');
    if (pt) pt.addEventListener('click', () => {
      this.state.drawerOpen = !this.state.drawerOpen;
      const pool = root.querySelector('#sch-pool');
      if (pool) pool.classList.toggle('is-open', this.state.drawerOpen);
    });
  },

  async importDaily() {
    try {
      const res = await api.importDaily(this.state.date);
      const n = res.imported || 0;
      const skipped = res.skippedConflicts || 0;
      UI.toast(skipped ? `导入 ${n} 项，跳过 ${skipped} 项冲突或跨日安排`
        : n ? `导入 ${n} 个日常目标` : '没有可导入的新日常', n ? 'ok' : 'warn');
      if (n) await this.refresh();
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
      <div style="margin-top:10px;font-size:11px;color:var(--ink-3);">拖拽移动改时段，拖上下边缘精准调时长（拖动时停留 1.5 秒会放大）。</div>`;
    const actions = [];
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
    actions.push({ label: block.done ? '标记未完成' : '标记完成', onClick: async (c) => {
      c();
      try { await api.updateBlock(block.id, { done: !block.done, revision: block.revision }); await HomePage.refresh(); }
      catch (e) { UI.toast(e.message, 'err'); }
    } });
    actions.push({ label: '删除', kind: 'danger', onClick: async (c) => {
      const yes = await UI.confirm('删除这个时间块？', { danger: true, okLabel: '删除' });
      if (!yes) return;
      try { await api.deleteBlock(block.id, block.revision); c(); await HomePage.refresh(); }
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

  /* 重绘后是否保持放大（老板规则 3）：
     拖拽落位（placeAt）必须保持；日期切换 / 日↔周切换 / 用户主动回缩 都不保持。 */
  async refresh(opts) {
    const root = this._root;
    if (!root?.isConnected || App.isGuest()) return false;
    const keep = !!(opts && opts.keepZoom) && !!(this._timeline && this._timeline.segstate && this._timeline.segstate.zoomed);
    const zoomCenter = keep ? this._timeline.segstate.zoomCenter : null;
    try {
      if (!await this.loadSchedule() || root !== this._root || !root.isConnected || App.isGuest()) return false;
    } catch (error) {
      if (root.isConnected && error.code !== 'session_changed') UI.toast(error.message, 'err');
      return false;
    }
    this.renderFull(root);
    // 松手放置后保持放大（老板规则 3）：renderFull 会重建时间轴实例，
    // 所以必须在本帧结束后再把放大视野还原到新实例上（立即 zoomAt 会被随后的 paint 覆盖）。
    if (keep && zoomCenter != null && this._timeline) {
      const tl = this._timeline;
      if (window.__REFRESH_TRACE) window.__REFRESH_TRACE.push('keep:' + zoomCenter);
      // 连续两帧：第一帧让 renderFull 的布局/AX 计算落定，第二帧再放大（更稳妥）
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (this._timeline !== tl) { if (window.__REFRESH_TRACE) window.__REFRESH_TRACE.push('skip'); return; }
        tl.zoomAt(zoomCenter);
        if (window.__REFRESH_TRACE) window.__REFRESH_TRACE.push('zoom:' + tl.segstate.zoomed);
      }));
    } else if (window.__REFRESH_TRACE) window.__REFRESH_TRACE.push('nokeep');
    return true;
  },
};

window.addEventListener('footprint:auth-change', () => {
  HomePage._handDrag?.destroy();
  HomePage._timeline?.destroy();
  HomePage._handDrag = null;
  HomePage._timeline = null;
  HomePage._home = null;
  HomePage._root?.replaceChildren();
  Object.assign(HomePage.state, { blocks: [], pool: [], weekDays: [], drawerOpen: false, date: null, weekStart: null, view: 'day' });
});
