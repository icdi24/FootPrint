/* 今日收成：像素果园面板 + 一键完成 / 回手牌 / 撤销。
   双端共用。所有时段判定与写入都在服务端，前端只负责呈现与动效。 */
(() => {
  'use strict';
  let connection;
  let dialog = null;
  let lastData = null;
  let lastDate = null;
  let undoToken = null;
  let lastFocus = null;
  let timers = [];
  let drawing = false;
  let syncSeq = 0;

  const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, root) => (root || document).querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDay = (s) => { if (!s) return ''; const [, m, d] = s.split('-'); return `${Number(m)} 月 ${Number(d)} 日`; };

  function request(method, path, body) {
    return connection.api[method](connection.prefix + path, body);
  }

  function trigger() {
    return $('[data-harvest-trigger]');
  }

  function currentDate() {
    try { return connection.getDate ? connection.getDate() : null; } catch (_) { return null; }
  }

  function icon(kind) {
    if (kind === 'basket') {
      return '<svg viewBox="0 0 14 12" aria-hidden="true" focusable="false">' +
        '<path fill="#c37337" d="M1 4h12l-1 7H2z"/><path fill="#ffbd58" d="M2 4h10v1H2z"/>' +
        '<path fill="#853d2b" d="M3 6h1v4H3zm3 0h1v4H6zm3 0h1v4H9z"/>' +
        '<path fill="#ed4947" d="M4 1h3v3H4z"/><path fill="#85b84d" d="M5 0h2v1H5z"/></svg>';
    }
    return '<svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">' +
      '<path fill="#ed4947" d="M3 3h6v6H3z"/><path fill="#ff8b6e" d="M3 3h6v2H3z"/>' +
      '<path fill="#70203b" d="M3 8h6v1H3z"/><path fill="#ffd080" d="M5 4h1v1H5z"/>' +
      '<path fill="#85b84d" d="M6 1h3v2H7zM8 0h2v2H8z"/></svg>';
  }

  // 加载中保留上次有效值；首次无数据时用占位，绝不闪成 0/0。
  function updateBadge(data) {
    const btn = trigger();
    if (!btn) return;
    const countEl = $('.hv-count', btn);
    const dot = $('.hv-dot', btn);
    if (!data || !data.stats) {
      if (countEl) countEl.textContent = '…';
      if (dot) dot.hidden = true;
      btn.setAttribute('aria-label', '今日收成，正在读取');
      return;
    }
    const { done, total, pending, yesterdayPending } = data.stats;
    const isToday = data.isToday !== false;
    const n = isToday ? pending + yesterdayPending : pending; // 非今日不把前一天算进角标
    if (countEl) countEl.textContent = `${done}/${total}`;
    if (dot) {
      dot.textContent = String(n);
      dot.hidden = !n;
    }
    btn.setAttribute('aria-label', isToday
      ? `今日收成，已完成 ${done} / ${total} 项，今日 ${pending} 项、昨日 ${yesterdayPending} 项待处理`
      : `当日收成，已完成 ${done} / ${total} 项，${pending} 项待处理`);
    btn.dataset.summary = JSON.stringify({ ...data.stats, isToday });
  }

  async function sync(date) {
    if (!connection || !connection.active()) return;
    const d = date || currentDate() || undefined;
    if (!lastData) updateBadge(null);
    const seq = ++syncSeq;
    try {
      const data = await request('get', '/schedule/harvest' + (d ? '?date=' + encodeURIComponent(d) : ''));
      if (seq !== syncSeq || !connection.active()) return; // 旧日期/旧账号的迟到响应不得覆盖
      lastData = data;
      lastDate = data.date;
      updateBadge(data);
      if (dialog && dialog.isConnected) paintDialog();
    } catch (_) { /* 保留上次有效值，下一次前台恢复或轮询再试 */ }
  }

  function startPolling() {
    timers.forEach(clearInterval);
    timers = [];
    if (!connection) return;
    // 面板打开时也要轮询：自然跨时段结束后角标与列表必须在 60 秒内自动更新。
    timers.push(setInterval(() => { if (connection.active()) sync(); }, 30000));
  }

  function stopTimers() {
    timers.forEach(clearTimeout);
    timers = [];
  }

  // 一行操作影响提示，与原型一致，不叠词、不误报「待处理」。
  function impactHint(item) {
    if (item.returnedAt) {
      if (item.historyState === 'completed') return '已完成，不再待排';
      if (item.historyState === 'abandoned') return '已放弃，不再待排';
      if (item.historyState === 'archived') return '已归档，不再待排';
      if (item.remainingMinutes > 0) return '仍有剩余时长，可从手牌继续安排';
      if (item.historyState === 'rescheduled' || item.rescheduled) return '已重新安排，原时段仅留退回历史';
      if (item.historyState) return '原时段已释放';
      return '原时段已释放，可从手牌重新安排';
    }
    if (item.done) return item.sourceType === 'daily' ? '本次已完成，打卡仍走原流程' : '本次已完成';
    if (item.sourceType === 'todo') {
      return item.wholeAllowed
        ? `本段 ${item.durationMin} 分钟 · 完成后，任务页也会标为完成`
        : `本段 ${item.durationMin} 分钟 · 完成本段不会结束整项`;
    }
    if (['daily', 'mini', 'big'].includes(item.sourceType)) return '仅完成本次 · 不代替打卡或验收';
    return '仅完成本块';
  }

  function card(item, section) {
    const tone = item.tone || '#526172';
    const state = item.done ? 'd' : (item.returnedAt ? 'r' : (item.pastEnd ? 'p' : ''));
    const status = item.sourceOverdue
      ? '<span class="hv-overdue">源任务逾期</span>'
      : (item.pastEnd && !item.done ? '<span class="hv-past">时段已过</span>' : '');
    const badges = [
      `<b>${esc(item.label || '')}</b>`,
      `<span>${esc(item.time || '')}</span>`,
      status,
    ].filter(Boolean).join(' ');
    let actions = '';
    if (!item.done && !item.returnedAt) {
      const check = '<span class="hv-pxcheck" aria-hidden="true">✓</span>';
      actions = '<div class="hv-actions">' +
        (item.canReturn ? `<button type="button" class="hv-btn hv-return" data-act="return" data-id="${item.id}" data-rev="${item.revision}">回手牌</button>` : '') +
        `<button type="button" class="hv-btn hv-done" data-act="complete" data-mode="${item.wholeAllowed ? 'whole' : 'segment'}" data-id="${item.id}" data-rev="${item.revision}">${check}${esc(item.action || '完成本次')}</button>` +
        (item.sourceType === 'todo' && !item.wholeAllowed
          ? `<button type="button" class="hv-btn hv-whole" data-act="complete" data-mode="whole" data-id="${item.id}" data-rev="${item.revision}">${check}完成整项</button>` : '') +
        '</div>';
    }
    const stampText = item.stampText || (item.done ? '✓ 已完成' : (item.returnedAt ? '↩ 已退回' : ''));
    const stampClass = item.historyState ? 'hv-stamp-return' : ((item.done || item.historyState === 'completed') ? 'hv-stamp-done' : 'hv-stamp-return');
    const stamp = stampText ? `<span class="hv-stamp ${stampClass}">${esc(stampText)}</span>` : '';
    return `<article class="hv-row hv-${section}" data-state="${state}" style="--tone:${tone}">` +
      `<div class="hv-text"><div class="hv-meta">${badges}</div>` +
      `<div class="hv-title">${esc(item.title || '')}</div><div class="hv-sub">${esc(impactHint(item))}</div></div>` +
      stamp + actions + '</article>';
  }

  function section(title, items, key, withCount = true) {
    if (!items || !items.length) return '';
    const count = withCount ? `<span>${items.length} 项</span>` : '';
    return `<div class="hv-section"><b>${esc(title)}</b>${count}</div>` +
      `<div class="hv-list hv-list-${key}">${items.map((i) => card(i, key)).join('')}</div>`;
  }

  function paintOrchard(canvas, count) {
    if (!canvas || drawing) return;
    drawing = true;
    try {
      const ctx = canvas.getContext('2d');
      const W = canvas.width = Math.max(122, Math.round(canvas.clientWidth / 2.4));
      const H = canvas.height = 56;
      const R = (x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(Math.floor(x), Math.floor(y), w, h); };
      let seed = 818;
      const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      const disk = (x, y, r, col) => {
        for (let i = -r; i <= r; i++) {
          const j = Math.round(Math.sqrt(r * r - i * i));
          R(x - j, y + i, 2 * j + 1, 1, col);
        }
      };
      const bands = ['#493d75', '#785184', '#b46587', '#e4837d', '#fca176', '#ffd383', '#ffe6a5'];
      bands.forEach((col, i) => R(0, i * 6, W, 7, col));
      disk(W * .65, 24, 10, '#ffcd76');
      disk(W * .65, 24, 8, '#fff2b3');
      for (let i = 0; i < 25; i++) {
        const x = rnd() * W, y = rnd() * 18;
        R(x, y, 1, 1, '#ffe199');
        if (i % 5 === 0) { R(x - 1, y, 3, 1, '#ffedbf'); R(x, y - 1, 1, 3, '#ffedbf'); }
      }
      for (let i = 0; i < 9; i++) {
        const x = rnd() * W, y = 10 + rnd() * 17;
        R(x, y, 16, 1, '#ffc499'); R(x + 4, y - 1, 8, 1, '#ffd79b'); R(x - 4, y + 2, 7, 1, '#f7a788');
      }
      for (let j = 0; j < 3; j++) {
        for (let x = 0; x < W; x++) {
          const y = 28 + j * 6 + Math.sin(x / 11 + j) * 3 + Math.sin(x / 5) * 1.3 + Math.cos(x / 23) * 3 + (rnd() - .5) * 1.5;
          R(x, y, 1, 28, ['#a36180', '#724a70', '#3a485c'][j]);
        }
      }
      for (let i = 0; i < W; i++) {
        const y = 42 + Math.cos(i / 17) * 1.4;
        R(i, y, 1, 17, '#23483f'); R(i, y, 1, 3, '#799949'); R(i, y, 1, 1, '#e7b554');
        if (rnd() < .21) R(i, y + rnd() * 9, 1, 1, '#f6d471');
      }
      const fruit = (x, y) => {
        disk(x, y, 2, '#70203b'); R(x - 1, y - 2, 3, 3, '#ed4947');
        R(x - 1, y - 2, 1, 1, '#ffd080'); R(x, y - 3, 2, 1, '#a3bf54');
      };
      const tree = (x, y) => {
        R(x - 2, y, 5, 27, '#452634'); R(x + 1, y, 1, 22, '#914332');
        for (let j = 0; j < 13; j++) {
          const a = x + rnd() * 28 - 14, b = y + rnd() * 12 - 9;
          disk(a, b, 8, '#1e393c'); disk(a, b - 2, 7, '#31604a'); disk(a, b - 4, 5, '#658441');
          R(a - 2, b - 8, 4, 1, '#abc15b');
        }
        for (let j = 0; j < 11; j++) fruit(x + rnd() * 28 - 14, y + rnd() * 10 - 4);
      };
      tree(2, 21); tree(W - 6, 19);
      const X = Math.round(.68 * W);
      R(X - 10, 42, 21, 10, '#442537'); R(X - 9, 43, 19, 8, '#c37337');
      R(X - 11, 41, 23, 3, '#522631'); R(X - 10, 41, 21, 2, '#ffbd58');
      R(X - 8, 46, 17, 1, '#853d2b'); R(X - 8, 49, 17, 1, '#853d2b');
      // 果篮口中心 X、上沿 y=41；逐层居中堆放，超过 9 颗只保留计数牌。
      if (count <= 9 && count > 0) {
        const layers = [
          { pts: [[-7, -2], [-2, -2], [3, -2], [8, -2]], cx: 0.5 },
          { pts: [[-5, -6], [0, -6], [5, -6]], cx: 0 },
          { pts: [[-2, -10], [3, -10]], cx: 0.5 },
        ];
        let left = count;
        for (const layer of layers) {
          if (left <= 0) break;
          const n = Math.min(left, layer.pts.length);
          const mid = Math.floor((layer.pts.length - n) / 2);
          const chosen = layer.pts.slice(mid, mid + n);
          const avg = chosen.reduce((s, p) => s + p[0], 0) / n;
          const shift = layer.cx - avg;
          for (const [dx, dy] of chosen) fruit(X + dx + shift, 41 + dy);
          left -= n;
        }
      }
      const a = X - 25;
      R(a - 6, 49, 15, 2, '#203836'); R(a - 4, 47, 3, 3, '#452130'); R(a + 3, 47, 3, 3, '#452130');
      disk(a, 41, 8, '#542538'); disk(a, 41, 7, '#de3d45'); disk(a + 2, 42, 5, '#ffe2a3');
      R(a - 1, 40, 1, 3, '#461831'); R(a + 4, 40, 1, 3, '#461831'); R(a + 1, 44, 2, 1, '#873643');
      R(a - 6, 36, 3, 1, '#ffb999'); R(a - 1, 31, 2, 5, '#41392f'); R(a, 30, 6, 3, '#273f39');
      R(a + 2, 29, 5, 2, '#85b84d'); R(a - 6, 31, 5, 2, '#6d9031'); R(a + 6, 44, 3, 2, '#ffbb68');
      if (count >= 3) for (let j = 0; j < 15; j++) {
        const x = X - 15 + rnd() * 30, y = 15 + rnd() * 18;
        R(x - 1, y, 3, 1, '#fff39d'); R(x, y - 1, 1, 3, '#fff39d');
      }
    } finally { drawing = false; }
  }

  function burst(fromEl, count) {
    if (reduced() || !fromEl) return;
    const rect = fromEl.getBoundingClientRect();
    const x = rect.left + rect.width / 2, y = rect.top + 18;
    const canvas = $('.hv-canvas', dialog);
    const target = canvas ? canvas.getBoundingClientRect() : (trigger() || {}).getBoundingClientRect?.() || { left: 0, top: 0, width: 0, height: 0 };
    const endX = target.left + target.width * .68, endY = target.top + target.height * .66;
    for (let j = 0; j < 12; j++) {
      const node = document.createElement('div');
      const a = j * 2.4, r = 18 + 18 * (j % 3);
      node.className = 'hv-pixel';
      node.style.left = x + 'px'; node.style.top = y + 'px';
      document.body.appendChild(node);
      node.animate([
        { opacity: 1 },
        { transform: `translate(${r * Math.cos(a)}px,${r * Math.sin(a)}px) rotate(90deg)`, opacity: 0 },
      ], { duration: 360 + j * 15, easing: 'ease-out' }).onfinish = () => node.remove();
    }
    const fly = document.createElement('div');
    fly.className = 'hv-fly';
    fly.style.left = (x - 8) + 'px'; fly.style.top = (y - 8) + 'px';
    document.body.appendChild(fly);
    const dx = endX - x, dy = endY - y;
    fly.animate([
      { transform: 'scale(.6)' },
      { transform: `translate(${dx * .45 - 34}px,${dy * .55 - 48}px) rotate(-30deg) scale(1.3)` },
      { transform: `translate(${dx}px,${dy}px) scale(.6)` },
    ], { duration: 520, easing: 'cubic-bezier(.22,.66,.36,1)' }).onfinish = () => fly.remove();
  }

  function paintDialog() {
    if (!dialog || !lastData) return;
    const d = lastData;
    const isToday = d.isToday;
    const { done, total, pending, yesterdayPending } = d.stats;
    const returnedPool = d.returnedInPool || [];
    const returnedHistory = d.returnedHistory || [];
    const msgText = pending ? `有 ${pending} 项已过时段，可逐项处理` : '';
    const empty = total === 0 && !returnedPool.length && !returnedHistory.length && !d.yesterdayPending.length;
    const full = total > 0 && done === total;
    $('#fp-harvest-heading', dialog).textContent = isToday ? '今日收成' : `当日收成 · ${fmtDay(d.date)}`;
    const score = $('.hv-score', dialog);
    if (score) {
      score.setAttribute('data-prefix', isToday ? '今日收成' : '当日收成');
      score.textContent = `${done} / ${total}  时段完成`;
    }
    const sectionTitle = $('.hv-section-title', dialog);
    if (sectionTitle) sectionTitle.textContent = isToday ? '今日排程' : '当日排程';
    const count = $('.hv-count-text', dialog);
    if (count) {
      if (empty) count.textContent = '';
      else if (full) count.textContent = isToday ? '今日满筐！' : '当日满筐！';
      else if (isToday && yesterdayPending) count.textContent = `今日 ${pending} · 昨日 ${yesterdayPending} 待处理`;
      else count.textContent = isToday ? `今日 ${pending} 项待处理` : `当日 ${pending} 项待处理`;
    }
    const summary = $('.hv-summary', dialog);
    if (summary) summary.hidden = empty;
    const canvas = $('.hv-canvas', dialog);
    if (canvas) paintOrchard(canvas, done);
    const list = $('.hv-scroll', dialog);
    const scrollTop = list ? list.scrollTop : 0;
    const historyOpen = $('.hv-history', dialog)?.open || false;
    const body = $('.hv-body', dialog);
    if (body) {
      const historyCards = returnedHistory.map((i) => card({
        ...i,
        stampText: i.historyState === 'completed' ? '✓ 已完成'
          : (i.historyState === 'abandoned' ? '已放弃'
            : (i.historyState === 'archived' ? '已归档'
              : (i.historyState === 'rescheduled' ? '↩ 已重新安排' : '↩ 已退回'))),
      }, 'history')).join('');
      body.innerHTML =
        section('待处理', d.pending, 'pending', false) +
        section('其余日程', d.others, 'others') +
        section('已完成', d.done, 'done') +
        (isToday && d.yesterdayPending.length ? section('昨日未完成', d.yesterdayPending, 'yesterday') : '') +
        section('退回后仍待排', returnedPool, 'returned') +
        (returnedHistory.length
          ? `<details class="hv-history"${historyOpen ? ' open' : ''}><summary>退回记录 · ${returnedHistory.length}</summary><div class="hv-list hv-list-history">${historyCards}</div></details>`
          : '') +
        (empty ? `<div class="hv-empty">${isToday ? '今天还没有安排' : '当天还没有安排'}，从手牌挑一张吧</div>` : '');
    }
    if (list) list.scrollTop = scrollTop;
    const undo = $('.hv-undo', dialog);
    if (undo) undo.hidden = !undoToken;
    const msg = $('.hv-msg', dialog);
    if (msg && !msg.dataset.keep) msg.textContent = msgText;
    const foot = $('.hv-foot', dialog);
    if (foot) foot.hidden = empty || (!msgText && !undoToken && !(msg && msg.dataset.keep));
  }

  function close() {
    if (!dialog) return;
    const el = dialog;
    dialog = null;
    stopTimers();
    try { el.close(); } catch (_) {}
    el.remove();
    const btn = trigger();
    if (btn && btn.isConnected) btn.focus();
    else if (lastFocus && lastFocus.isConnected) lastFocus.focus();
    if (connection && connection.refresh) connection.refresh();
  }

  async function doAction(btn, kind) {
    if (btn.disabled) return;
    const id = Number(btn.dataset.id), rev = Number(btn.dataset.rev);
    const mode = btn.dataset.mode;
    const group = btn.closest('.hv-row');
    btn.disabled = true;
    if (group) group.classList.add('busy');
    const payload = kind === 'complete' ? { blockId: id, revision: rev, mode } : { blockId: id, revision: rev };
    try {
      const res = await request('post', '/schedule/harvest/' + (kind === 'complete' ? 'complete' : 'return'), payload);
      undoToken = res.undoToken || null;
      lastData = res.data;
      lastDate = res.data.date;
      updateBadge(res.data);
      const msg = $('.hv-msg', dialog);
      if (msg) {
        msg.dataset.keep = '1';
        msg.textContent = kind === 'complete'
          ? `${(group && $('.hv-title', group)?.textContent) || '已选'} · 已完成`
          : '已回到手牌，原时段已释放';
        setTimeout(() => { delete msg.dataset.keep; }, 2400);
      }
      paintDialog();
      burst(btn, 1);
      if (connection && connection.refresh) connection.refresh();
    } catch (error) {
      if (dialog) {
        const msg = $('.hv-msg', dialog);
        if (msg) msg.textContent = error.message || '操作失败，请重试';
      }
      btn.disabled = false;
      if (group) group.classList.remove('busy');
    }
  }

  async function doUndo(btn) {
    if (!undoToken || btn.disabled) return;
    btn.disabled = true;
    try {
      const res = await request('post', '/schedule/harvest/undo', { token: undoToken });
      undoToken = null;
      lastData = res.data;
      updateBadge(res.data);
      const msg = $('.hv-msg', dialog);
      if (msg) msg.textContent = '已撤销，状态已还原';
      paintDialog();
      if (connection && connection.refresh) connection.refresh();
    } catch (error) {
      // 撤销已失效：只清掉这一条记录，保留可读原因，禁止反复点击。
      undoToken = null;
      const undo = $('.hv-undo', dialog);
      if (undo) undo.hidden = true;
      const msg = $('.hv-msg', dialog);
      if (msg) {
        msg.dataset.keep = '1';
        msg.textContent = error.message || '撤销失败，请刷新后重试';
        setTimeout(() => { delete msg.dataset.keep; }, 6000);
      }
    } finally { btn.disabled = false; }
  }

  async function open(date) {
    if (!connection || !connection.active() || dialog) return;
    lastFocus = document.activeElement;
    const d = date || currentDate();
    try {
      lastData = await request('get', '/schedule/harvest' + (d ? '?date=' + encodeURIComponent(d) : ''));
      lastDate = lastData.date;
    } catch (error) {
      if (window.UI && UI.toast) UI.toast(error.message || '读取收成失败', 'err');
      return;
    }
    const modal = document.createElement('dialog');
    modal.className = 'fp-harvest-dialog';
    modal.id = 'fp-harvest-dialog';
    modal.setAttribute('aria-labelledby', 'fp-harvest-heading');
    modal.innerHTML =
      '<div class="harvest-shell">' +
      '<header class="hv-head"><h2 id="fp-harvest-heading">今日收成</h2>' +
      '<button type="button" class="hv-close" aria-label="关闭">✕</button></header>' +
      '<div class="hv-scroll"><figure class="hv-figure">' +
      '<canvas class="hv-canvas" aria-hidden="true"></canvas>' +
      '<figcaption class="hv-score"></figcaption></figure>' +
      '<section class="hv-summary"><b class="hv-section-title">今日排程</b><span class="hv-count-text"></span></section>' +
      '<div class="hv-body"></div></div>' +
      '<footer class="hv-foot" role="status"><span class="hv-msg"></span>' +
      '<button type="button" class="hv-btn hv-undo" hidden>撤销</button></footer>' +
      '</div>';
    dialog = modal;
    document.body.appendChild(modal);
    modal.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    $('.hv-close', modal).addEventListener('click', close);
    modal.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (btn) return doAction(btn, btn.dataset.act);
      if (e.target.closest('.hv-undo')) return doUndo(e.target.closest('.hv-undo'));
    });
    modal.showModal();
    paintDialog();
    const ro = new ResizeObserver(() => { const canvas = $('.hv-canvas', modal); if (canvas) paintOrchard(canvas, lastData ? lastData.stats.done : 0); });
    ro.observe($('.hv-figure', modal));
    modal._ro = ro;
    $('.hv-close', modal).focus();
    startPolling();
    modal.addEventListener('close', () => { try { ro.disconnect(); } catch (_) {} });
  }

  function connect(opts) {
    connection = opts || {};
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-harvest-trigger]');
      if (!btn) return;
      btn.setAttribute('aria-expanded', 'true');
      open(btn.dataset.date || currentDate());
    });
    window.addEventListener('focus', () => { if (connection.active()) sync(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && connection.active()) sync(); });
    window.addEventListener('footprint:auth-change', () => { undoToken = null; if (dialog) close(); });
    startPolling();
    sync();
  }

  async function quickComplete(blockId, revision) {
    if (!connection || !connection.active()) return;
    try {
      const res = await request('post', '/schedule/harvest/complete', { blockId, revision, mode: 'segment' });
      undoToken = res.undoToken || null; // 折叠态一键完成后仍可在面板内撤销
      updateBadge(res.data);
      burst(trigger(), 1);
      if (connection.refresh) connection.refresh();
    } catch (error) {
      if (window.UI && UI.toast) UI.toast(error.message || '完成失败', 'err');
    }
  }

  window.FP_HARVEST = { connect, sync, open, close: () => close(), updateBadge, quickComplete };
})();
