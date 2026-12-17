/* 今日收成 · 首页日程内联版（事项36）：果园嵌在日期栏，勾选/回手牌在时间块原位。
   后端复用 c809e3c 的 /api/schedule/harvest/*，前端不再有独立入口或弹层。 */
(() => {
  'use strict';
  let connection;
  let lastData = null;
  let lastDate = null;
  let syncSeq = 0;
  let timers = [];
  let drawing = false;
  let undoToken = null;

  const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, root) => (root || document).querySelector(s);
  const $$ = (s, root) => [...(root || document).querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtMin = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

  function request(method, path, body) {
    return connection.api[method](connection.prefix + path, body);
  }
  function currentDate() {
    try { return connection.getDate ? connection.getDate() : null; } catch (_) { return null; }
  }
  function allItems() {
    if (!lastData) return [];
    return [...lastData.pending, ...lastData.others, ...lastData.done, ...lastData.yesterdayPending];
  }
  function itemFor(id) {
    return allItems().find((x) => Number(x.id) === Number(id));
  }
  function toast(msg, isErr) {
    if (isErr) { if (window.UI && UI.toast) UI.toast(msg, 'err'); return; }
    if (window.UI && UI.toast) UI.toast(msg, 'ok');
  }

  /* ── 果园注入：header 内 aria-hidden 画布 + 日期旁进度 ── */
  function mountInline() {
    $$('[data-harvest-inline]').forEach((host) => {
      if (!$('.hv-canvas', host)) {
        const canvas = document.createElement('canvas');
        canvas.className = 'hv-canvas';
        canvas.setAttribute('aria-hidden', 'true');
        host.insertBefore(canvas, host.firstChild);
        new ResizeObserver(() => paintOrchard(canvas, lastData ? lastData.stats.done : 0)).observe(canvas);
      }
      const progress = $('.hv-progress', host);
      if (!progress) {
        const p = document.createElement('span');
        p.className = 'hv-progress';
        const slot = $('.hv-progress-host', host);
        if (slot) slot.appendChild(p);
        else host.appendChild(p);
      }
    });
  }

  /* 像素果园：与原型同参数，篮口中心 76% 宽、果实分三层堆放不溢出；满筐铺金色碎光 */
  function paintOrchard(canvas, count) {
    if (!canvas || !canvas.isConnected || drawing) return;
    drawing = true;
    try {
      const ctx = canvas.getContext('2d');
      const W = canvas.width = Math.max(122, Math.round(canvas.clientWidth / 1.4));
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
      disk(W * .65, 24, 10, '#ffcd76'); disk(W * .65, 24, 8, '#fff2b3');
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
      const X = Math.round(.76 * W);
      R(X - 10, 42, 21, 10, '#442537'); R(X - 9, 43, 19, 8, '#c37337');
      R(X - 11, 41, 23, 3, '#522631'); R(X - 10, 41, 21, 2, '#ffbd58');
      R(X - 8, 46, 17, 1, '#853d2b'); R(X - 8, 49, 17, 1, '#853d2b');
      for (let i = 0; i < Math.min(count, 9); i++) fruit(X - 6 + (i % 3) * 6 + (i >= 3 ? 2 : 0), 39 - Math.floor(i / 3) * 5);
      const a = X - 25;
      R(a - 6, 49, 15, 2, '#203836'); R(a - 4, 47, 3, 3, '#452130'); R(a + 3, 47, 3, 3, '#452130');
      disk(a, 41, 8, '#542538'); disk(a, 41, 7, '#de3d45'); disk(a + 2, 42, 5, '#ffe2a3');
      R(a - 1, 40, 1, 3, '#461831'); R(a + 4, 40, 1, 3, '#461831'); R(a + 1, 44, 2, 1, '#873643');
      R(a - 6, 36, 3, 1, '#ffb999'); R(a - 1, 31, 2, 5, '#41392f'); R(a, 30, 6, 3, '#273f39');
      R(a + 2, 29, 5, 2, '#85b84d'); R(a - 6, 31, 5, 2, '#6d9031'); R(a + 6, 44, 3, 2, '#ffbb68');
      if (count > 0 && count === allItems().filter((x) => !x.returnedAt).length) {
        for (let j = 0; j < 15; j++) {
          const x = X - 15 + rnd() * 30, y = 15 + rnd() * 18;
          R(x - 1, y, 3, 1, '#fff39d'); R(x, y - 1, 1, 3, '#fff39d');
        }
      }
    } finally { drawing = false; }
  }

  function updateInline(data) {
    const { done, total, pending } = data.stats;
    $$('.hv-progress').forEach((el) => {
      // 0 项不报满筐；已完成数 12px 金色像素字
      el.innerHTML = `已完成 ${done}/${total}` + (pending ? `<em>${pending} 项待处理</em>` : '');
    });
    $$('.hv-canvas').forEach((c) => paintOrchard(c, done));
  }

  /* 「排到 HH:mm」：按所选日期真实活动块（含独立/已完成）找空档；过去日期不给无效建议 */
  async function nextSlot(minutes) {
    if (!lastData || !minutes || minutes < 15) return null;
    const date = lastData.date;
    const now = new Date(Date.now() + 8 * 3600000);
    const today = now.toISOString().slice(0, 10);
    if (date < today) return null;
    const nowMin = now.getUTCHours() * 60 + now.getUTCMinutes();
    let cursor = date === today ? Math.max(7 * 60, Math.ceil(nowMin / 15) * 15) : 7 * 60;
    let range;
    try { range = await request('get', `/schedule?from=${date}&to=${date}`); } catch (_) { return null; }
    const busy = (range.blocks || [])
      .filter((b) => (b.blockDate || b.date) === date)
      .map((b) => [Number(b.startMin), Number(b.startMin) + Number(b.durationMin)]);
    while (cursor + minutes <= 1440) {
      if (!busy.some(([s, e]) => cursor < e && s < cursor + minutes)) return cursor;
      cursor += 15;
    }
    return null;
  }

  /* 手牌 uid 与 pool 卡片对齐：todo 用 id，daily/mini/big 加来源段基址 */
  function cardUid(item) {
    if (item.sourceType === 'todo') return String(item.sourceId);
    const base = item.sourceType === 'daily' ? 1000000 : item.sourceType === 'mini' ? 2000000 : 3000000;
    return String(base + Number(item.sourceId));
  }

  /* 退回来源的快捷重排按钮：不抢手牌快排与拖动 */
  function decorateHandCards(pool, slots) {
    pool.forEach((item, idx) => {
      const uid = cardUid(item);
      const card = $(`[data-harvest-hand] .sch-pool-card[data-id="${uid}"][data-source-type="${item.sourceType}"]`);
      if (!card || $('.hv-place', card)) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hv-place';
      btn.dataset.hvAct = 'place';
      btn.dataset.id = uid;
      btn.dataset.sourceType = item.sourceType;
      btn.dataset.sourceId = String(item.sourceId);
      btn.dataset.minutes = String(item.remainingMinutes || item.durationMin);
      btn.dataset.title = item.title || '';
      const slot = slots[idx];
      btn.textContent = slot != null ? `排到 ${fmtMin(slot)} →` : '暂无空档';
      btn.disabled = slot == null;
      card.appendChild(btn);
    });
  }

  async function renderHandExtra() {
    const pool = lastData ? (lastData.returnedInPool || []) : [];
    const slots = await Promise.all(pool.map((i) => nextSlot(i.remainingMinutes || i.durationMin)));
    decorateHandCards(pool, slots);
    const history = lastData ? (lastData.returnedHistory || []) : [];
    const yesterday = lastData && lastData.isToday ? (lastData.yesterdayPending || []) : [];
    const stateText = (i) => i.historyState === 'completed' ? '已完成' : i.historyState === 'rescheduled' ? '已重新安排'
      : i.historyState === 'abandoned' ? '已放弃' : i.historyState === 'archived' ? '已归档' : '已退回';
    const hist = history.length ? `<details class="hv-hand-details"><summary>退回记录 · ${history.length}</summary>${history.map((i) =>
      `<div class="hv-hand-card hv-hist"><span class="hv-hc-meta">${esc(i.label)} · ${esc(i.time)} · ${stateText(i)}</span><b>${esc(i.title)}</b></div>`).join('')}</details>` : '';
    const yest = yesterday.length ? `<details class="hv-hand-details"><summary>昨日待处理 · ${yesterday.length}</summary>${yesterday.map((i) =>
      `<div class="hv-hand-card hv-yest"><span class="hv-hc-meta">${esc(i.label)} · ${esc(i.time)}</span><b>${esc(i.title)}</b>` +
      `<button type="button" class="hv-place" data-hv-act="check" data-id="${i.id}" data-rev="${i.revision}">完成本段</button>` +
      (i.canReturn ? `<button type="button" class="hv-place" data-hv-act="return" data-id="${i.id}" data-rev="${i.revision}">回手牌</button>` : '') +
      '</div>').join('')}</details>` : '';
    const undo = undoToken ? `<button type="button" class="hv-undo" data-hv-act="undo" data-token="${undoToken}">撤销上一步</button>` : '';
    const html = hist || yest || undo ? `<div class="hv-hand-extra">${yest}${hist}${undo}</div>` : '';
    $$('[data-harvest-hand]').forEach((host) => {
      const old = $('.hv-hand-extra', host);
      if (old) old.remove();
      if (html) host.insertAdjacentHTML('beforeend', html);
    });
  }

  /* 重绘后在块上补挂状态类（done/late/短块态由引擎建块时已带） */
  function decorateBlocks() {
    $$('.sch-block').forEach((el) => {
      const item = itemFor(el.dataset.id);
      if (!item) return;
      el.classList.toggle('hv-done', !!item.done);
      el.classList.toggle('hv-late', !!item.pastEnd && !item.done);
    });
  }

  /* e937 收获庆祝：先飞荔再撒金屑；失败不做成功动效 */
  function celebrate(fromEl) {
    if (!fromEl) return;
    const canvas = $('.hv-canvas');
    const c = canvas ? canvas.getBoundingClientRect() : null;
    if (!c || !c.width) return;
    const r = fromEl.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const dx = c.left + c.width * .76 - x, dy = c.top + c.height * .67 - y;
    if (window.SCH_ENGINE) window.SCH_ENGINE.dust(x, y, { count: 6 });  // 6–8 粒金色碎光（减弱动态内部自降级）
    if (reduced()) return;
    const f = document.createElement('i');
    f.className = 'hv-fly-fruit';
    f.style.left = x + 'px'; f.style.top = y + 'px';
    document.body.appendChild(f);
    f.animate([
      { transform: 'scale(.7)' },
      { transform: `translate(${dx * .5 - 38}px,${dy * .6 - 36}px) scale(1.4) rotate(-20deg)` },
      { transform: `translate(${dx}px,${dy}px) scale(.4)` },
    ], { duration: 490, easing: 'cubic-bezier(.25,.7,.3,1)' }).onfinish = () => f.remove();
    setTimeout(() => { if (f.isConnected) f.remove(); }, 700);  // 兜底：动画事件丢失也不残留节点
  }

  /* 树冠轻晃 220ms：canvas 加 class 由 CSS 动画播放，减弱动态不播放 */
  function crownSway() {
    if (reduced()) return;
    $$('.hv-canvas').forEach((c) => {
      c.classList.remove('hv-sway');
      void c.offsetWidth;   // 连续完成也重播
      c.classList.add('hv-sway');
    });
  }

  /* 防重复提交：同块 5 秒内的第二次完成请求直接静默忽略（覆盖刷新/同步未落地的窗口）。
     记录块 id + 撤销时按撤销动作涉及的块清条目（undoSegs），保证「撤销→立刻再收」不被误吞。 */
  const recentDone = new Map();
  let undoSegs = null;
  function recentlyDone(id) {
    const t = recentDone.get(Number(id));
    return t != null && Date.now() - t < 5000;
  }
  function pruneDone() {
    for (const [k, v] of recentDone) if (Date.now() - v > 5000) recentDone.delete(k);
  }

  async function act(kind, btn) {
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      const id = Number(btn.dataset.id), rev = Number(btn.dataset.rev);
      let res;
      if (kind === 'check') {
        if (recentlyDone(id)) return;
        const item = itemFor(id);
        // e937 定稿：segment 默认；仅 todo wholeAllowed 时详情/扩展区可显式 whole
        const mode = btn.dataset.mode === 'whole' && item && item.wholeAllowed ? 'whole' : 'segment';
        res = await request('post', '/schedule/harvest/complete', { blockId: id, revision: rev, mode });
        if (res && res.undoToken) {
          recentDone.set(id, Date.now());
          undoToken = res.undoToken;
          // whole 模式下可能联动多个分段；从返回数据里收集全部已完成段，供撤销时清防重
          undoSegs = (res.data ? [...(res.data.done || [])].map((x) => x.id) : [id]);
          crownSway();
          celebrate(btn);
        }
      } else if (kind === 'return') {
        res = await request('post', '/schedule/harvest/return', { blockId: id, revision: rev });
        toast('已回到手牌，原时段已释放');
      } else if (kind === 'place') {
        // 排入前复核日期、剩余时长；冲突由服务端重叠检查兜底
        const minutes = Number(btn.dataset.minutes) || 30;
        const source = (lastData.returnedInPool || []).find((x) => cardUid(x) === String(id));
        if (source && source.rescheduled) throw new Error('该来源已有新安排');
        const start = await nextSlot(minutes);
        if (start == null) throw new Error('当天没有足够空档');
        // 异步复核：等待空档计算期间来源可能已被其它入口重排，此时不覆盖当前状态
        const fresh = (lastData.returnedInPool || []).find((x) => cardUid(x) === String(id));
        if (fresh && fresh.rescheduled) throw new Error('该来源已有新安排');
        await request('post', '/schedule/blocks', {
          block_date: lastData.date, start_min: start, duration_min: minutes,
          source_type: btn.dataset.sourceType, source_id: Number(btn.dataset.sourceId),
          title: btn.dataset.title || '待排',
        });
        toast(`已排入 ${fmtMin(start)}`);
      } else if (kind === 'undo') {
        await request('post', '/schedule/harvest/undo', { token: btn.dataset.token });
        undoToken = null;
        // 撤销成功：清掉该动作涉及块的防重记录，让「撤销→立刻再收」拿最新 revision 重发
        for (const seg of (undoSegs || [])) recentDone.delete(Number(seg));
        undoSegs = null;
        toast('已撤销，状态已还原');
      }
      if (res && res.undoToken) undoToken = res.undoToken;
      if (connection.refresh) connection.refresh();
      await sync();
    } catch (e) {
      toast(e.message || '操作失败，请重试', true);
    } finally { btn.disabled = false; }
  }

  async function sync(date) {
    if (!connection || !connection.active()) return;
    mountInline(); // 首页重绘会替换日期栏，需重新注入画布与计数
    const d = date || currentDate() || undefined;
    const seq = ++syncSeq;
    try {
      const data = await request('get', '/schedule/harvest' + (d ? '?date=' + encodeURIComponent(d) : ''));
      if (seq !== syncSeq || !connection.active()) return; // 旧日期/旧账号的迟到响应不得覆盖
      lastData = data; lastDate = data.date;
      pruneDone();
      updateInline(data);
      await renderHandExtra();
      decorateBlocks();
    } catch (_) { /* 保留上次有效值，下一次前台恢复或轮询再试 */ }
  }

  function syncCurrent() { return sync(lastDate || undefined); }

  function connect(opts) {
    connection = opts || {};
    mountInline();
    // e937：块内操作已全部收进详情面板与手势（engine tap），这里只拦手牌区扩展按钮。
    // capture 拦截冒泡：防触到宿主「点空白回缩」「手牌快排」「拖起」等分支。
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-hv-act]');
      if (!b) return;
      e.stopPropagation();
      e.preventDefault();
      act(b.dataset.hvAct, b);
    }, true);
    window.addEventListener('focus', () => sync());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
    window.addEventListener('footprint:auth-change', () => { undoToken = null; lastData = null; syncSeq++; });
    timers.push(setInterval(() => { if (connection.active()) sync(); }, 30000));
    sync();
  }

  /* 收成完成核心：mode='segment' 默认本段；mode='whole' 仅 todo wholeAllowed 时显式整项。
     成功才播放树冠轻晃 + 飞荔；失败只 toast 不做成功动效。返回是否成功。
     已完成判定用最新收成数据（lastData），引擎传入的 block.done 在撤销后可能短暂陈旧；
     防重复提交仍由 5 秒 recentDone 与服务端 revision 兜底。 */
  async function completeRequest(block, el, mode) {
    if (!connection || !connection.active() || !block) return false;
    if (recentlyDone(block.id)) return false;
    const fresh = itemFor(block.id);
    if (fresh ? fresh.done : block.done) return false;   // 已完成块不得反向撤销或重复提交
    const revision = fresh ? fresh.revision : block.revision;
    const elHint = el || $('.sch-block[data-id="' + block.id + '"]');
    try {
      const res = await request('post', '/schedule/harvest/complete',
        { blockId: block.id, revision, mode: mode === 'whole' ? 'whole' : 'segment' });
      if (res && res.undoToken) {
        recentDone.set(Number(block.id), Date.now());
        undoToken = res.undoToken;
        undoSegs = (res.data ? [...(res.data.done || [])].map((x) => x.id) : [Number(block.id)]);
        crownSway();
        celebrate(elHint);
      }
      if (connection.refresh) connection.refresh();
      await syncCurrent();
      return true;
    } catch (e) { toast(e.message || '完成失败，请重试', true); return false; }
  }

  /* 双击收荔（engine tap 手势回调）：segment 语义，仅本段 */
  function quickComplete(block, el) {
    return completeRequest(block, el, 'segment');
  }

  window.FP_HARVEST = { connect, sync, quickComplete, _complete: completeRequest, _itemFor: itemFor };
})();
