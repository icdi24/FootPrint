// 手机与桌面共用。只在打开时获取一次本人历程，切换时间与导出都使用同一份快照。
window.Journey = (() => {
  const art = window.JourneyArt;
  const icon = name => window.FP_ICONS.iconSvg(name);
  const badge = name => window.pixelIcon(name);
  const fmt = day => day.replaceAll('-', '.');
  const short = day => fmt(day).slice(5);
  const rangeSize = 6;
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const minutesText = n => n < 60 ? `${n}分钟` : `${Math.floor(n / 60)}时${n % 60 ? n % 60 + '分' : ''}`;
  const play = '<svg class="px-ico" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M3 1v14h3v-2h3v-2h3V9h3V7h-3V5H9V3H6V1z"/></svg>';
  const pause = '<svg class="px-ico" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M3 2h4v12H3zm7 0h4v12h-4z"/></svg>';

  function entry() {
    return `<button type="button" class="journey-entry" data-journey>
      <span>${badge('chest')}我的成就历程</span><strong>进入山谷 ${icon('right')}</strong></button>`;
  }

  // 一天一站。每种高光优先选一个代表日，并始终保留起点、终点。
  function itinerary(data, span) {
    const begin = span ? new Date(Date.parse(data.today) - (span - 1) * 86400000).toISOString().slice(0, 10)
      : data.days[0]?.day || data.today;
    const days = data.days.filter(d => d.day >= begin);
    const range = `${fmt(begin)} - ${fmt(data.today)}`;
    if (!days.length) return { days, range };
    const maxMinutes = Math.max(...days.map(d => d.minutes));
    let checks = 0, active = 0, minutes = 0, points = 0;
    const seen = new Set();
    const records = days.map(d => {
      const before = checks;
      checks += d.checks;
      active += Number(d.checks > 0);
      points += d.points;
      minutes += d.minutes;
      const totals = [['打卡天数', active], ['打卡次数', checks], ['投入时长', minutesText(minutes)], ['获得积分', points]];
      const crossed = [1000, 500, 200, 100, 50, 30, 10].find(n => before < n && checks >= n);
      const candidates = [
        [d.stages, 'bullseye', `通过 ${d.stages} 个小目标验收`, 100],
        [d.wishes, 'giftbox', `兑现 ${d.wishes} 个愿望`, 95],
        [d.minutes && d.minutes === maxMinutes, 'hourglass', `单日投入 ${minutesText(d.minutes)}`, 90],
        [crossed, 'chest', `本期打卡满 ${crossed} 次`, 85],
        [d.bonuses, 'score', `解锁 ${d.bonuses} 次连续奖励`, 80],
        [d.checks && active === 1, 'sun', '本期首次打卡', 75],
        [d.todos, 'scroll', `完成 ${d.todos} 项待办`, 70],
        [d.checks, 'flame', `单日打卡 ${d.checks} 次`, 50],
        [true, 'score', `获得 ${d.points} 积分`, 30],
      ];
      const [, emblem, headline, priority] = candidates.find(a => a[0]);
      const rank = seen.has(emblem) ? priority - 55 : priority;
      seen.add(emblem);
      const detail = [
        d.checks && emblem !== 'flame' && `打卡 ${d.checks} 次`,
        d.minutes && emblem !== 'hourglass' && minutesText(d.minutes),
        d.points && `+${d.points} 积分`, d.stages && emblem !== 'bullseye' && `验收 ${d.stages} 项`,
        d.bonuses && emblem !== 'score' && `奖励 ${d.bonuses} 次`,
        d.wishes && emblem !== 'giftbox' && `圆梦 ${d.wishes} 次`,
        d.todos && emblem !== 'scroll' && `待办 ${d.todos} 项`,
      ].filter(Boolean).join(' · ') || (d.wishes ? '攒下的心愿成真了' : d.stages ? '小目标已达成' : '待办已完成');
      return { ...d, headline, detail, rank, emblem, totals };
    });
    const picked = records.slice(1, -1).sort((a, b) => b.rank - a.rank).slice(0, rangeSize - 2);
    const highlights = records.filter((d, i) => !i || i === records.length - 1 || picked.includes(d));
    return { days: records, range, highlights, stats: records.at(-1).totals };
  }

  // CSV 与成就文档共用同一组明细列，避免两处口径漂移。
  const docCols = ['日期', '打卡次数', '投入分钟', '获得积分', '连续奖励次数', '小目标通过数', '愿望兑现数', '完成待办数'];
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  function csv(days) {
    const rows = [docCols.slice()];
    for (const d of days) rows.push([d.day, d.checks, d.minutes, d.points, d.bonuses, d.stages, d.wishes, d.todos]);
    return new Blob(['\uFEFF', rows.map(row => row.join(',')).join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
  }

  // HTML 伪装 Word：Word / WPS 直接打开，中文靠 charset 与 mso 页面设置。只取统计字段，不碰目标名与留言。
  function doc(trip) {
    const stats = `<tr>${trip.stats.map(([key]) => `<th>${esc(key)}</th>`).join('')}</tr>
      <tr>${trip.stats.map(([, value]) => `<td class="v">${esc(value)}</td>`).join('')}</tr>`;
    const highlights = art.top(trip).map(d =>
      `<li><b>${esc(fmt(d.day))}</b>　${esc(d.headline)}</li>`).join('');
    const rows = trip.days.map(d => `<tr><td>${esc(fmt(d.day))}</td><td>${d.checks}</td><td>${d.minutes}</td>
      <td>${d.points}</td><td>${d.bonuses}</td><td>${d.stages}</td><td>${d.wishes}</td><td>${d.todos}</td></tr>`).join('');
    const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"/><meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>
<title>荔程碑 · 我的成就历程</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>
@page WordSection1 { size: 21cm 29.7cm; margin: 2cm 1.8cm; }
div.WordSection1 { page: WordSection1; }
body { font-family: "Microsoft YaHei", "微软雅黑", SimSun, sans-serif; font-size: 10.5pt; color: #482c1d; }
h1 { font-size: 20pt; font-weight: normal; margin: 0 0 6pt; }
p.meta { margin: 0 0 14pt; color: #77512c; }
h2 { font-size: 13pt; font-weight: normal; margin: 16pt 0 6pt; color: #236344; }
table { border-collapse: collapse; width: 100%; }
td, th { border: 1pt solid #925f34; padding: 3pt 5pt; font-size: 10pt; }
th { background: #f5d5a1; font-weight: normal; }
table.stats td.v { font-size: 14pt; }
ul { margin: 0; padding-left: 18pt; }
li { margin: 0 0 4pt; }
p.note { margin-top: 16pt; color: #236344; font-size: 9.5pt; }
</style></head>
<body><div class="WordSection1">
<h1>荔程碑 · 我的成就历程</h1>
<p class="meta">统计时段：${esc(trip.range)}　共 ${trip.days.length} 天有记录</p>
<h2>区间统计</h2>
<table class="stats">${stats}</table>
<h2>高光时刻</h2>
<ul>${highlights}</ul>
<h2>每日明细</h2>
<table><tr>${docCols.map(c => `<th>${c}</th>`).join('')}</tr>${rows}</table>
<p class="note">只在本机生成，不含账号、目标名称、留言及搭档资料。</p>
</div></body></html>`;
    return new Blob([html], { type: 'application/msword' });
  }

  function download(blob, range) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    const ext = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'image/jpeg': 'jpg', 'text/csv': 'csv', 'application/msword': 'doc' }[blob.type.split(';')[0]];
    link.download = `荔程碑-${range.replace(' - ', '_')}.${ext}`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }

  function open(load) {
    if (document.querySelector('dialog.journey')) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'journey';
    dialog.setAttribute('aria-label', '我的成就历程');
    dialog.innerHTML = `<header class="jr-head">
      <h2>${badge('chest')}我的成就历程</h2>
      <div class="jr-period" role="group" aria-label="统计时段">
        <button data-span="7">近 7 天</button><button data-span="30">近 30 天</button><button data-span="0">全部</button>
      </div>
      <button class="jr-action" data-export disabled>${icon('download')}导出</button>
      <button class="jr-close" data-close aria-label="关闭历程">${icon('close')}</button>
      </header><div class="jr-body"></div>`;
    document.body.append(dialog);
    dialog.showModal();
    const $ = sel => dialog.querySelector(sel);
    const body = $('.jr-body');
    const image = new Image();
    image.src = '/assets/journey-valley.webp';
    let data, trip, stops, current, timer, animation, controller;
    let span = 30, all = false, page = 0, cursor = 0;
    const pageCount = () => Math.ceil(trip.days.length / rangeSize);
    const active = () => dialog.open && dialog.isConnected;

    function stop() {
      clearInterval(timer);
      timer = null;
      const button = $('[data-play]');
      if (button) button.innerHTML = play + '回放';
    }

    function close() {
      stop();
      controller?.abort();
      cancelAnimationFrame(animation);
      window.removeEventListener('footprint:auth-change', close);
      document.removeEventListener('visibilitychange', visibility);
      dialog.close();
      dialog.remove();
    }

    function visibility() {
      if (document.hidden) {
        stop();
        controller?.abort();
      }
    }

    function render() {
      stop();
      cancelAnimationFrame(animation);
      trip = itinerary(data, span);
      dialog.querySelectorAll('[data-span]').forEach(btn => btn.setAttribute('aria-pressed', Number(btn.dataset.span) === span));
      $('[data-export]').disabled = !trip.days.length;
      if (!trip.days.length) {
        const older = data.days.length > 0;
        body.innerHTML = `<section class="jr-empty">${badge('sun')}<h3>${older ? '这段时间还没有足迹' : '山谷在等你的第一步'}</h3>
          <p>${older ? '换个时间范围，看看之前的成就。' : '打一次卡、完成待办、通过验收或兑现愿望，这里就会留下记录。'}</p>
          <button class="jr-action" ${older ? 'data-span="0"' : 'data-close'}>${older ? '查看全部历程' : '返回我的'}</button></section>`;
        return;
      }
      const badges = ['calendar', 'flame', 'hourglass', 'score'];
      body.innerHTML = `<div class="jr-upper"><section class="jr-world">
          <div class="jr-map"><canvas width="1200" height="675" aria-label="荔枝山谷历程地图"></canvas><div class="jr-pins"></div></div>
          <div class="jr-now" aria-live="polite" aria-atomic="true"></div>
          <div class="jr-player">
            <button data-step="-1" aria-label="上一站">${icon('left')}</button>
            <button data-play>${play}回放</button>
            <button data-step="1" aria-label="下一站">${icon('right')}</button>
            <span class="jr-count"></span><span class="jr-tip">点选站点，回看那一天</span>
          </div>
        </section>
        <section class="jr-book">
          <div class="jr-tabs" role="group" aria-label="历程类型">
            <button data-mode="best">${icon('star')}高光时刻</button><button data-mode="all">${icon('calendar')}每日足迹</button>
          </div>
          <div class="jr-rows"></div>
          <div class="jr-pages" hidden><button data-page="-1">${icon('left')}前一页</button>
            <span></span><button data-page="1">后一页${icon('right')}</button></div>
        </section></div>
        <section class="jr-stats" aria-label="所选时段合计">${trip.stats.map(([key, value], i) =>
          `<div>${badge(badges[i])}<span><b>${value}</b>${key}</span></div>`).join('')}</section>`;
      all = false;
      showPage(0);
    }

    function showPage(p) {
      stop();
      page = p;
      const end = trip.days.length - (pageCount() - 1 - page) * rangeSize;
      stops = all ? trip.days.slice(Math.max(0, end - rangeSize), end) : trip.highlights;
      $('[data-mode="best"]').setAttribute('aria-pressed', !all);
      $('[data-mode="all"]').setAttribute('aria-pressed', all);
      $('.jr-pages').hidden = !all || pageCount() <= 1;
      $('.jr-pages span').textContent = `${page + 1} / ${pageCount()}`;
      $('[data-page="-1"]').disabled = page === 0;
      $('[data-page="1"]').disabled = page + 1 === pageCount();
      $('.jr-pins').innerHTML = stops.map((d, i) => {
        const [x, y] = art.position(i, stops.length);
        return `<button data-pin="${i}" style="left:${x}%;top:${y}%" aria-label="${d.day} ${d.headline}"></button>`;
      }).join('');
      const years = trip.days[0].day.slice(0, 4) !== data.today.slice(0, 4);
      $('.jr-rows').innerHTML = stops.map((d, i) => `<button data-row="${i}">${badge(d.emblem)}
        <strong>${d.headline}</strong><time datetime="${d.day}">${years ? fmt(d.day) : short(d.day)}</time>
        <small>${d.detail}</small></button>`).join('');
      $('[data-play]').disabled = stops.length <= 1;
      select(stops.length - 1, false);
    }

    function select(index, animate = true) {
      cancelAnimationFrame(animation);
      current = index;
      dialog.querySelectorAll('[data-row],[data-pin]').forEach(btn => {
        btn.setAttribute('aria-current', Number(btn.dataset.row ?? btn.dataset.pin) === index);
      });
      $('[data-step="-1"]').disabled = !index;
      $('[data-step="1"]').disabled = index === stops.length - 1;
      $('.jr-count').textContent = `第 ${index + 1} / ${stops.length} 站`;
      const d = stops[index];
      $('.jr-now').innerHTML = `${badge(d.emblem)}<span><strong>${fmt(d.day)}　${d.headline}</strong><small></small></span>`;
      $('.jr-now small').textContent = d.title
        ? `${d.stages ? '通过验收' : '投入最多'} · ${d.title}` : d.detail;
      const ctx = $('canvas').getContext('2d');
      const duration = animate && !reduced() ? Math.min(880, Math.abs(cursor - index) * 440) : 0;
      const from = cursor, start = performance.now();
      function draw(time) {
        const t = duration ? Math.min(1, (time - start) / duration) : 1;
        cursor = from + (index - from) * t;
        art.map(ctx, image, trip.range, stops, current, cursor);
        if (t < 1) animation = requestAnimationFrame(draw);
      }
      draw(start);
    }

    function replay() {
      if (timer) return stop();
      if (current === stops.length - 1) select(0, false);
      $('[data-play]').innerHTML = pause + '暂停';
      timer = setInterval(() => {
        select(current + 1);
        if (current === stops.length - 1) stop();
      }, 2100);
    }

    function exportsPanel() {
      stop();
      const mime = art.format();
      const panel = document.createElement('dialog');
      panel.className = 'jr-export';
      panel.setAttribute('aria-label', '导出历程');
      panel.innerHTML = `<header><h3>导出历程</h3><button class="jr-close" aria-label="关闭导出">${icon('close')}</button></header>
        <p>${trip.range} · 共 ${trip.days.length} 天有记录</p>
        <div class="jr-formats">
          <button data-file="jpg">${badge('sun')}<span>分享海报<small>整段统计和精选成就</small></span><b>JPG</b></button>
          <button data-file="video" ${mime ? '' : 'disabled'}>${badge('flame')}<span>山谷短视频<small>${mime ? `回放 ${trip.highlights.length} 个高光站点，无声` : '当前浏览器不支持录像'}</small></span>
          <b>${mime ? mime.includes('mp4') ? 'MP4' : 'WebM' : ''}</b></button>
          <button data-file="csv">${badge('scroll')}<span>每日明细<small>所选时段内所有有记录的日期</small></span><b>CSV</b></button>
          <button data-file="doc">${badge('bars')}<span>成就文档<small>Word 文档：统计、高光与明细</small></span><b>DOC</b></button>
        </div><p class="jr-notice" role="status">四种文件都在本机生成，不含账号、目标名称、留言及搭档资料。</p>
        <button class="jr-action" data-cancel hidden>取消生成</button>`;
      dialog.append(panel);
      panel.showModal();
      const msg = panel.querySelector('.jr-notice');
      const cancel = panel.querySelector('[data-cancel]');
      const choices = panel.querySelector('.jr-formats');
      panel.addEventListener('close', () => {
        controller?.abort();
        panel.remove();
      }, { once: true });
      panel.addEventListener('click', async event => {
        event.stopPropagation();
        if (event.target.closest('.jr-close')) return panel.close();
        if (event.target.closest('[data-cancel]')) return controller?.abort();
        const file = event.target.closest('[data-file]')?.dataset.file;
        if (!file || controller) return;
        controller = new AbortController();
        const { signal } = controller;
        choices.inert = true;
        cancel.hidden = file !== 'video';
        msg.textContent = '正在生成…';
        try {
          const blob = file === 'csv' ? csv(trip.days)
            : file === 'doc' ? doc(trip)
              : file === 'jpg' ? await art.poster(image, trip)
                : await art.movie(image, trip, mime, signal, percent => {
                  msg.textContent = `正在生成 ${percent}% · 请保持页面在前台`;
                });
          if (signal.aborted || !panel.open || !active()) {
            msg.textContent = '已取消生成。';
            return;
          }
          download(blob, trip.range);
          msg.textContent = '文件已生成，请在浏览器下载中查看。';
        } catch {
          msg.textContent = file === 'video' ? '浏览器编码失败，请改用海报或换浏览器重试。' : '生成失败，请重试。';
        } finally {
          controller = null;
          choices.inert = false;
          cancel.hidden = true;
        }
      });
    }

    async function start() {
      body.innerHTML = '<p class="jr-message" role="status">正在整理你的足迹…</p>';
      try {
        [data] = await Promise.all([load(), image.decode(), document.fonts.ready]);
        if (active()) render();
      } catch {
        if (active()) body.innerHTML = '<div class="jr-message">暂时无法打开历程。<button data-retry>重新加载</button></div>';
      }
    }

    dialog.addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn) return;
      const d = btn.dataset;
      if ('close' in d) return close();
      if ('retry' in d) { image.src = '/assets/journey-valley.webp'; return start(); }
      if (d.span != null) {
        span = Number(d.span);
        if (data) render();
        return;
      }
      if ('export' in d) return exportsPanel();
      if ('play' in d) return replay();
      stop();
      if (d.mode) {
        all = d.mode === 'all';
        return showPage(all ? pageCount() - 1 : 0);
      }
      if (d.page) return showPage(page + Number(d.page));
      if (d.step) return select(current + Number(d.step));
      if (d.pin != null || d.row != null) select(Number(d.pin ?? d.row));
    });
    // 嵌套原生 dialog 时，Esc 只退出最上层，保留当前站点。
    dialog.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (e.repeat) return;
      const panel = $('.jr-export[open]');
      if (panel) panel.close();
      else close();
    });
    dialog.addEventListener('cancel', e => {
      if (e.target !== dialog) return;
      e.preventDefault();
      close();
    });
    window.addEventListener('footprint:auth-change', close);
    document.addEventListener('visibilitychange', visibility);
    start();
  }
  return { open, entry };
})();
