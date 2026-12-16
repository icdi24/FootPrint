// 首页（Tab1）：像素拖拽日程表 + 问候横幅 + 打牌式手牌抽屉。
// 红线：时间块只改排程/完成态，不写积分；日常打卡走 goals 既有链路。
// Phase A：默认紧凑窗口 07:00–24:00（17h × 32px/h 一屏零滚动）+ Dwell-Zoom
// 拖拽悬停 1.5 秒局部放大 ±2h 到 112px/h + 手牌真跨区拖拽 + 手机「日↔周」切换。
// Phase A-2（手机首页瘦身，老板目视审查后拍板）：
//   ① 删掉手机首页顶部大绿「可用积分」卡，顶部问候与两行木栏合并成一条 ≤56px 像素顶栏；
//   ② 日历窗口在手机上按首屏剩余高度自适应算 px/h（夹在 30–32），07:00–24:00 一屏零截断；
//   ③ 周视图去掉底部横排刻度，改最左侧竖排 07/10/13/16/19/22/24 时间轴 + 每小时水平虚线。
// 默认一整块 07:00–24:00，细节由停留放大查看。
const HV_LYCHEE = '<svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path fill="#ed4947" d="M3 3h6v6H3z"/><path fill="#ff8b6e" d="M3 3h6v2H3z"/><path fill="#70203b" d="M3 8h6v1H3z"/><path fill="#ffd080" d="M5 4h1v1H5z"/><path fill="#85b84d" d="M6 1h3v2H7zM8 0h2v2H8z"/></svg>';
const HV_BASKET = '<svg viewBox="0 0 14 12" aria-hidden="true" focusable="false"><path fill="#c37337" d="M1 4h12l-1 7H2z"/><path fill="#ffbd58" d="M2 4h10v1H2z"/><path fill="#853d2b" d="M3 6h1v4H3zm3 0h1v4H6zm3 0h1v4H9z"/><path fill="#ed4947" d="M4 1h3v3H4z"/><path fill="#85b84d" d="M5 0h2v1H5z"/></svg>';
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
    // 顶栏：桌面单行完整日期；窄屏两行网格，行一「日周 / ‹ / 12/16 周三 / › / 果篮+数字+▾」
    const navLabel = isWeek ? this.weekBarLabel() : dateStr;
    const shortDate = isWeek ? this.weekBarLabel()
      : `${Number(this.state.date.slice(5, 7))}/${Number(this.state.date.slice(8, 10))} 周${E.wdayCN(this.state.date)}`;

    root.innerHTML = `
      <div class="sch-topbar">
       <div class="sch-top-grid">
        <div class="sch-row sch-row-main">
          <div class="sch-view-seg" id="sch-view-seg" role="group" aria-label="视图切换">
            <button type="button" data-view="day" class="${isWeek ? '' : 'on'}">日</button>
            <button type="button" data-view="week" class="${isWeek ? 'on' : ''}">周</button>
          </div>
          <div class="sch-date-nav">
            <button class="nav-btn" id="sch-prev" aria-label="前一天">${window.icon('left')}</button>
            <span class="sch-date-label" id="sch-date-label"><span class="hv-date-full">${navLabel}</span><span class="hv-date-short">${shortDate}</span></span>
            <button class="nav-btn" id="sch-next" aria-label="后一天">${window.icon('right')}</button>
          </div>
          <button type="button" class="sch-tbtn sch-harvest-trigger" data-harvest-trigger data-date="${this.state.date}" aria-expanded="false" aria-controls="fp-harvest-dialog" aria-label="今日收成，正在读取">
            <span class="hv-lychee" aria-hidden="true">${HV_LYCHEE}</span>
            <span class="hv-basket" aria-hidden="true">${HV_BASKET}</span>
            <span class="hv-label">今日收成</span>
            <span class="hv-count">…</span>
            <span class="hv-caret" aria-hidden="true">▾</span>
            <span class="hv-dot" hidden>0</span>
          </button>
        </div>
        <div class="sch-row sch-row-actions">
          <button class="sch-tbtn" id="sch-chat" aria-label="和荔子聊聊">荔子</button>
          <button class="sch-tbtn" id="sch-import" title="导入今天的日常目标" aria-label="导入今日">${window.icon('download')}<span>导入</span></button>
          <button class="sch-tbtn primary" id="sch-add" title="新建时间块" aria-label="新建时间块">${window.icon('plus')}<span>新建</span></button>
          <button type="button" class="sch-tbtn" aria-label="排程助手与站内提醒" data-schedule-assistant="plan">排程</button>
        </div>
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
          <div class="sch-pool-list" id="pool-list" tabindex="0" aria-label="待排入日程手牌，可滚动"></div>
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
    if (window.FP_HARVEST) window.FP_HARVEST.sync(this.state.date);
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
    const dropZone = this.ensureDropZone();
    const tl = window.SCH_TIMELINE.mount(grid, {
      date: this.state.date,
      blocks: this.state.blocks,
      api: api,
      scrollParent: wrap,
      pxPerHour: pxH,
      onChange: (kind, message) => this.scheduleFeedback(kind, message),
      onTap: (b) => this.openDetail(b),
      onDrop: (todoId, startMin, dur) => this.placeAt(todoId, startMin, dur),
      onHarvest: (b) => window.FP_HARVEST?.quickComplete(b.id, b.revision),
      dropZoneEl: dropZone || undefined,
      onDragStateChange: (state) => this.dropZoneState(state),
      onUnschedule: (block) => this.unscheduleBlock(block),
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
        durationOf: (uid) => {
          const t = this.state.pool.find((x) => x.uid === uid);
          return this.defaultTodoMinutes(t);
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
    const GROUPS = [
      { key: 'commission', name: '自由委托' },
      { key: 'daily', name: '每日修行' },
      { key: 'bounty', name: '阶段悬赏' },
      { key: 'mainline', name: '长期主线' },
    ];
    if (count) count.textContent = `${this.state.pool.length} 张手牌`;
    if (!this.state.pool.length) {
      list.innerHTML = '<div class="sch-pool-empty">四类手牌都已排完，去「任务」页新建</div>';
      return;
    }
    const card = (t) => `
      <div class="sch-pool-card" data-id="${t.uid}" data-source-type="${UI.esc(t.sourceType)}" role="button" tabindex="0"
           aria-label="${UI.esc(t.groupName || '手牌')} ${UI.esc(t.title)}，点按排入日程，或拖到时间轴落位">
        <div class="pc-title">${UI.esc(t.title)}</div>
        <div class="pc-meta">${t.estimatedMinutes ? `${t.estimatedMinutes}′` : '待排'}${t.dueDate ? ` · 截 ${UI.fmtDateShort(t.dueDate)}` : ''}</div>
        ${t.note && t.note.trim() ? `<div class="pc-note">✎ ${UI.esc(t.note.trim())}</div>` : ''}
        ${t.activeBlockCount > 0 && t.remainingMinutes > 0 ? `<span class="pc-remain">剩余 ${t.remainingMinutes} 分钟</span>` : ''}
      </div>`;
    list.innerHTML = GROUPS.map((g) => {
      const items = this.state.pool.filter((x) => x.group === g.key);
      return items.length
        ? `<div class="sch-pool-group" data-group="${g.key}"><div class="sch-pool-group-title">${g.name}</div>${items.map(card).join('')}</div>`
        : '';
    }).join('');
    // 点击（含键盘 Enter）→ 快速排入（无障碍兜底，真拖拽由 makeHandDrag 接管）
    list.querySelectorAll('.sch-pool-card').forEach((el) => {
      el.addEventListener('click', () => this.quickPlace(Number(el.dataset.id)));
      el.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); this.quickPlace(Number(el.dataset.id)); }
      });
    });
  },

  /* 拖拽落位：按指针分钟创建时间块 */
  async placeAt(uid, startMin, durMin) {
    const t = this.state.pool.find((x) => x.uid === uid);
    if (!t) return;
    const E = window.SCH_ENGINE;
    const dur = Math.max(15, durMin || 30);
    const start = Math.max(0, Math.min(1440 - dur, startMin));
    try {
      await api.createBlock({
        block_date: this.state.date, start_min: start, duration_min: dur,
        source_type: t.sourceType || 'todo', source_id: t.id, title: t.title,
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

  async quickPlace(uid) {
    const t = this.state.pool.find((x) => x.uid === uid);
    if (!t) return;
    const E = window.SCH_ENGINE;
    const dur = this.defaultTodoMinutes(t);
    const start = E.firstQuickSlot(this.state.date, dur, this.state.blocks);
    if (start == null) return UI.toast('当天没有足够空档，请换一天', 'warn');
    try {
      await api.createBlock({
        block_date: this.state.date, start_min: start, duration_min: dur,
        source_type: t.sourceType || 'todo', source_id: t.id, title: t.title,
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
    root.querySelector('#sch-chat').addEventListener('click', () => window.ZoowyFloat.open());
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

  /* 多段待办默认时长：有活跃分段时取剩余可排时长（≥15），否则取估算时长（≥15） */
  defaultTodoMinutes(t) {
    if (!t) return 30;
    if (t.activeBlockCount > 0) return Math.max(15, t.remainingMinutes || 0);
    return Math.max(15, t.estimatedMinutes || 30);
  },

  /* 移动端「移回手牌」落区条：固定底部，拖动可退块时弹出 */
  ensureDropZone() {
    const root = this._root;
    if (!root) return null;
    let el = root.querySelector('.sch-drop-zone');
    if (!el) {
      el = document.createElement('div');
      el.className = 'sch-drop-zone';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<span class="dz-label">拖到这里取消排程</span>';
      root.appendChild(el);
    }
    this._dropZone = el;
    return el;
  },

  dropZoneState(state) {
    const dz = this._dropZone || this.ensureDropZone();
    if (!dz) return;
    dz.classList.toggle('is-active', !!state.active);
    dz.classList.toggle('is-drop-ready', !!state.hit);
  },

  /* 刷新站内提醒列表（复用 schedule-assistant 既有刷新入口） */
  refreshReminders() {
    window.FP_SCHEDULE_ASSISTANT?.resumeNotifications?.();
  },

  /* 拖回手牌 / 取消排程：成功刷新时间轴 + 手牌 + 提醒；失败返回 false 由引擎 paint() 复原 */
  async unscheduleBlock(block) {
    try {
      const res = await api.unscheduleBlock(block.id, block.revision);
      await this.refresh();
      this.refreshReminders();
      if (block.sourceType === 'todo') {
        UI.toast(res.active_block_count > 0 ? `已移回手牌，剩余 ${res.remaining_minutes} 分钟` : '已移回手牌', 'ok');
      } else {
        UI.toast('已取消本次排程，原目标已保留', 'ok');
      }
      return true;
    } catch (e) {
      if (e.code !== 'session_changed') UI.toast(e.message || '移回手牌失败', 'err');
      return false;
    }
  },

  fmtDuration(min) {
    if (min < 60) return `${min} 分钟`;
    const h = Math.floor(min / 60); const m = min % 60;
    return m ? `${h} 小时 ${m} 分钟` : `${h} 小时`;
  },

  openDetail(block) {
    const E = window.SCH_ENGINE;
    const isDaily = block.sourceType === 'daily';
    const canReturn = E.canReturnToHand(block);
    const startMin = Number(block.startMin) || 0;
    const endMin = startMin + (Number(block.durationMin) || 0);
    const endIs24 = endMin >= 1440;
    const typeInfo = { label: { daily: '每日目标', mini: '阶段目标', big: '长期主线', todo: '待办', custom: '手动日程' }[block.sourceType] || '自定义', cls: block.sourceType || 'custom' };
    const noteHint = block.sourceType === 'todo'
      ? '✎ 保存后同步更新到原待办，退回手牌不丢失'
      : (['daily', 'mini', 'big'].includes(block.sourceType)
        ? '✎ 仅记在本次日程安排，不改动原目标内容'
        : '✎ 可随时补充或修改本次日程说明');

    const body = document.createElement('div');
    body.className = 'sch-detail';
    body.innerHTML = `
      <div class="sd-title">${UI.esc(block.title)}</div>
      <div class="sd-meta-bar">
        <span class="sd-tag sd-tag-${typeInfo.cls}">${typeInfo.label}</span>
        <span class="sd-status-pill${block.done ? ' is-done' : ''}">${block.done ? '已完成' : '进行中'}</span>
      </div>
      <div class="sd-section sd-time-card">
        <div class="sd-sec-head">
          <span class="sd-sec-title">⏰ 排程时段</span>
          <span class="sd-dur-pill" id="sd-duration"></span>
        </div>
        <div class="sd-time-grid">
          <label class="sd-time-field"><span class="sd-label">开始时间</span>
            <input type="time" id="sd-start" value="${E.minToHHMM(startMin)}" inputmode="numeric"></label>
          <label class="sd-time-field"><span class="sd-label">结束时间</span>
            <span class="sd-time-end">
              <input type="time" id="sd-end" value="${E.minToHHMM(endIs24 ? 1439 : endMin)}" ${endIs24 ? 'disabled' : ''} inputmode="numeric">
              <span class="sd-end24"><input type="checkbox" id="sd-end24" ${endIs24 ? 'checked' : ''}><i>24:00</i></span>
            </span></label>
        </div>
      </div>
      <div class="sd-section sd-note-card">
        <div class="sd-sec-head">
          <label class="sd-sec-title" for="sd-note">📝 描述 / 备注</label>
          <span class="sd-note-count" id="sd-note-count"></span>
        </div>
        <textarea id="sd-note" class="sd-note-input" rows="3" maxlength="1000" placeholder="记录具体步骤、参考要点或执行备注…">${UI.esc(block.note || '')}</textarea>
        <div class="sd-note-hint">${noteHint}</div>
      </div>
      <div class="sd-error" id="sd-error" hidden></div>
      <div class="sd-actions">
        ${isDaily && !block.done && block.sourceId ? `<button type="button" class="sd-btn" data-act="checkin">去打卡</button>` : ''}
        <button type="button" class="sd-btn" data-act="toggle">${block.done ? '标记未完成' : '标记完成'}</button>
        <button type="button" class="sd-btn sd-btn--danger" data-act="remove">${canReturn ? '移回手牌' : '删除日程'}</button>
      </div>`;

    const startInput = body.querySelector('#sd-start');
    const endInput = body.querySelector('#sd-end');
    const end24 = body.querySelector('#sd-end24');
    const durEl = body.querySelector('#sd-duration');
    const errEl = body.querySelector('#sd-error');
    const noteEl = body.querySelector('#sd-note');
    const noteCount = body.querySelector('#sd-note-count');

    const updateNoteCount = () => {
      const n = noteEl.value.length;
      noteCount.textContent = `${n} / 1000`;
      noteCount.classList.toggle('is-warn', n >= 900);
    };
    noteEl.addEventListener('input', updateNoteCount);
    updateNoteCount();

    const readTime = () => {
      const s = E.hhmmToMin(startInput.value);
      const e = end24.checked ? 1440 : E.hhmmToMin(endInput.value);
      return { startMin: s, endMin: e, durationMin: (s == null || e == null) ? null : e - s };
    };
    const validate = () => {
      const s = readTime();
      if (s.startMin == null || s.endMin == null) { errEl.textContent = '请填写有效的开始与结束时间'; errEl.hidden = false; return null; }
      if (s.endMin <= s.startMin) { errEl.textContent = '结束时间必须晚于开始时间'; errEl.hidden = false; return null; }
      if (s.durationMin < 15) { errEl.textContent = '持续时长不能少于 15 分钟'; errEl.hidden = false; return null; }
      if (s.endMin > 1440 || s.startMin > 1439) { errEl.textContent = '超出当日 00:00–24:00 边界'; errEl.hidden = false; return null; }
      errEl.hidden = true; errEl.textContent = '';
      return s;
    };
    const refreshDur = () => {
      const s = readTime();
      if (s.startMin == null || s.endMin == null || s.endMin <= s.startMin || s.durationMin < 15 || s.endMin > 1440 || s.startMin > 1439) {
        durEl.textContent = '—';
        durEl.classList.add('is-invalid');
        return;
      }
      durEl.classList.remove('is-invalid');
      durEl.textContent = `${s.durationMin} 分钟`;
    };
    end24.addEventListener('change', () => {
      endInput.disabled = end24.checked;
      refreshDur();
    });
    [startInput, endInput].forEach((el) => el.addEventListener('input', refreshDur));
    refreshDur();

    // 弹窗内输入交互不冒泡到时间轴（弹层在 #sheet-root，天然与时间轴隔离，这里兜底阻止）
    body.addEventListener('pointerdown', (ev) => ev.stopPropagation());

    const closeSheet = () => {
      const wrap = body.closest('.sheet-wrap');
      if (!wrap) return;
      wrap.classList.remove('show');
      setTimeout(() => wrap.remove(), 320);
    };

    body.querySelectorAll('.sd-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.act;
        if (act === 'checkin') {
          closeSheet();
          api.get('/api/goals').then((res) => {
            const goal = (res.goals || []).find((g) => g.id === block.sourceId);
            if (goal && typeof CheckinSheet !== 'undefined') CheckinSheet.open(goal, { onSuccess: () => HomePage.refresh() });
            else UI.toast('目标已失效，刷新看看', 'warn');
          }).catch((e) => UI.toast(e.message, 'err'));
        } else if (act === 'toggle') {
          api.updateBlock(block.id, { done: !block.done, revision: block.revision })
            .then(() => { closeSheet(); return HomePage.refresh(); })
            .catch((e) => UI.toast(e.message, 'err'));
        } else if (act === 'remove') {
          if (canReturn) {
            api.unscheduleBlock(block.id, block.revision).then((res) => {
              closeSheet();
              HomePage.refresh();
              HomePage.refreshReminders();
              UI.toast(block.sourceType === 'todo'
                ? (res.active_block_count > 0 ? `已移回手牌，剩余 ${res.remaining_minutes} 分钟` : '已移回手牌')
                : '已取消本次排程，原目标已保留', 'ok');
            }).catch((e) => UI.toast(e.message || '移回手牌失败', 'err'));
          } else {
            UI.confirm('删除这个时间块？', { danger: true, okLabel: '删除' }).then((yes) => {
              if (!yes) return;
              api.deleteBlock(block.id, block.revision).then(() => {
                closeSheet();
                HomePage.refresh();
                HomePage.refreshReminders();
              }).catch((e) => UI.toast(e.message || '删除失败', 'err'));
            });
          }
        }
      });
    });

    UI.sheet({
      title: '时间块详情', body,
      actions: [
        { label: '取消', onClick: (c) => c() },
        { label: '保存', kind: 'primary grow-2', onClick: async (c) => {
          const s = validate();
          if (!s) return; // 保持弹窗打开、保留填写值
          const note = noteEl.value.trim();
          const timeChanged = s.startMin !== startMin || s.durationMin !== block.durationMin;
          if (!timeChanged && note === (block.note || '').trim()) { c(); return; }
          const patch = { note, revision: block.revision };
          if (timeChanged) { patch.start_min = s.startMin; patch.duration_min = s.durationMin; }
          try {
            await api.updateBlock(block.id, patch);
            c();
            await HomePage.refresh();
            HomePage.refreshReminders();
            UI.toast(timeChanged ? '日程已更新' : '描述已更新', 'ok');
          } catch (e) {
            errEl.textContent = e.message || '保存失败'; errEl.hidden = false;
          }
        } },
      ],
    });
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
    // 收成角标随当前查看日期刷新（登录态恢复、日期切换、操作后都走这里）
    if (window.FP_HARVEST) window.FP_HARVEST.sync(this.state.date);
    if (window.FP_SCHEDULE_ASSISTANT) window.FP_SCHEDULE_ASSISTANT.resumeNotifications();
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
