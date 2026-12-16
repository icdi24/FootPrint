// 地图、海报和回放共用同一条路径与坐标。绘制只接收数字、日期和由前端生成的成就文案。
window.JourneyArt = (() => {
  const ink = '#482f20', cream = '#fff8de', pine = '#19533e';
  const palette = { o: '#492825', g: '#409341', G: '#a9dc42', r: '#ef4543', R: '#b62939',
    p: '#ff9081', w: '#fff4d2', y: '#ffc42c', Y: '#ea821b', b: '#7d412b' };
  const litchi = [
    '.........ooo.....',
    '...ooo..oGGgo....',
    '..oGGGooggggo....',
    '...ogggooooo.....',
    '....ooorrrroo....',
    '...opprrrrrrro...',
    '..opwrrwwwrrrRo..',
    '..oprrwwwwwrrRo..',
    '.orrwwwwwwwwwrRo.',
    '.orrwowwwwwowrRo.',
    '.orrwowwwwwowrRo.',
    '..orwppwowppwRo..',
    '..oRrwwwwwwwrRo..',
    '...oRRrrrrrRRo...',
    '....ooooooooo....',
    '....obo...obo....',
    '....ooo...ooo....',
  ];
  const star = [
    '......o......',
    '.....oyo.....',
    '.....owo.....',
    '....owwyo....',
    'ooooowyyooooo',
    'owwyyyyyyyyYo',
    '.oyyyyyyyyYo.',
    '..oyyyyyyYo..',
    '...oyyyyYo...',
    '..oyyyYyyYo..',
    '..oyYo.oYYo..',
    '..oYo...oYo..',
    '..oo.....oo..',
  ];
  const path = [[9,78],[17,81],[23,78],[28,75],[34,78],[41,80],[46,79],[50,75],
    [54,71],[59,70],[63,70],[71,74],[76,75],[81,73],[86,68],[91,66]];
  function position(index, count) {
    const x = count === 1 ? 50 : 9 + index * 82 / (count - 1);
    const i = Math.max(1, path.findIndex(p => p[0] >= x));
    const [x0, y0] = path[i - 1], [x1, y1] = path[i];
    return [x, y0 + (x - x0) / (x1 - x0) * (y1 - y0)];
  }

  function sprite(ctx, rows, x, y, size) {
    ctx.save();
    ctx.translate(Math.round(x - rows[0].length * size / 2), Math.round(y - rows.length * size / 2));
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        if (row[i] === '.') continue;
        ctx.fillStyle = palette[row[i]];
        ctx.fillRect(i * size, j * size, size, size);
      }
    });
    ctx.restore();
  }

  function box(ctx, x, y, w, h, fill, edge = ink, line = 4) {
    ctx.fillStyle = edge;
    ctx.fillRect(x, y + line, w, h - 2 * line);
    ctx.fillRect(x + line, y, w - 2 * line, h);
    ctx.fillStyle = fill;
    ctx.fillRect(x + line, y + line, w - 2 * line, h - 2 * line);
  }

  function label(ctx, text, x, y, size, color = ink, align = 'center', width = 1000, stroke = '') {
    ctx.font = `${size}px FusionPixel, 'Microsoft YaHei', sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    if (stroke) {
      ctx.lineWidth = 10;
      ctx.strokeStyle = stroke;
      ctx.strokeText(text, x, y + 4, width);
      ctx.strokeText(text, x, y, width);
    }
    ctx.fillStyle = color;
    ctx.fillText(text, x, y, width);
  }

  // 固定画布 1200 × 675，DOM 站点按钮与绘图共用 position()。
  function map(ctx, image, range, stops, index, progress, title = '荔枝山谷') {
    ctx.drawImage(image, 0, 0, 1200, 675);
    label(ctx, title, 55, 87, 80, cream, 'left', 800, '#184968');
    box(ctx, 50, 148, 407, 52, '#185577', '#185577');
    label(ctx, range, 254, 174, 34, '#ffffff', 'center', 375);

    const count = stops.length;
    if (!count) return;
    // 路标之间的碎石沿山路弯曲，出现过的站点点亮金星。
    for (let j = 0; j < (count - 1) * 8; j++) {
      if (j % 8 < 2 || j % 8 > 6) continue;
      const [x, y] = position(j / 8, count);
      box(ctx, x * 12 - 6, y * 6.75 - 6, 13, 13, j / 8 < progress ? '#ffe891' : cream, '#995424', 3);
    }
    stops.forEach((day, i) => {
      const [px, py] = position(i, count);
      const x = Math.round(px * 12), y = Math.round(py * 6.75);
      const active = Math.abs(progress - i) < 0.03;
      box(ctx, x - 39, y - 30, 78, 77, '#884528', '#663d25', 8);
      box(ctx, x - 39, y - 36, 78, 75, active ? '#70bc52' : i <= progress ? '#fff7d2' : '#edcc96', ink, 6);
      if (Math.abs(progress - i) > 0.1) {
        if (i < progress) sprite(ctx, star, x, y, 4);
        else label(ctx, i + 1, x, y, 46);
      }
    });
    const [px, py] = position(progress, count);
    const x = Math.round(px * 12), y = Math.round(py * 6.75 - Math.abs(Math.sin(progress * Math.PI * 2)) * 32);
    sprite(ctx, litchi, x, y - 43, 7);
    const chipY = y - 175;
    box(ctx, x - 77, chipY, 154, 56, cream, ink, 5);
    label(ctx, stops[index].day.slice(5).replace('-', '/'), x, chipY + 28, 38, ink, 'center', 132);
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#fffa9e';
      ctx.fillRect(x + side * 70 - 4, y - 74, 8, 31);
      ctx.fillRect(x + side * 70 - 14, y - 63, 28, 9);
    }
  }

  // 海报与成就文档共用同一口径：按权重取最多三项高光，再按日期排。
  function top(trip) {
    return trip.highlights.slice().sort((a, b) => b.rank - a.rank).slice(0, 3)
      .sort((a, b) => a.day.localeCompare(b.day));
  }

  function frame(ctx, image, trip, index, progress, video) {
    ctx.save();
    ctx.scale(ctx.canvas.width / 1200, ctx.canvas.width / 1200);
    ctx.fillStyle = '#fff6df';
    ctx.fillRect(0, 0, 1200, 1600);
    map(ctx, image, trip.range, trip.highlights, index, progress, '我的成就历程');
    ctx.fillStyle = ink;
    ctx.fillRect(0, 675, 1200, 12);
    const stop = trip.highlights[index];
    const summary = video ? stop.totals : trip.stats;
    label(ctx, video ? `走到 ${stop.day.replaceAll('-', '.')}` : '这一路，我走过', 600, 763, 51, pine);
    summary.forEach(([name, value], i) => {
      const x = 177 + i * 282;
      label(ctx, value, x, 864, 67, ink, 'center', 260);
      label(ctx, name, x, 942, 40, '#825034');
    });
    box(ctx, 62, 1020, 1076, 399, '#ffebbd', '#9d6337', 7);
    if (video) {
      sprite(ctx, star, 600, 1100, 6);
      label(ctx, stop.headline, 600, 1222, 74, pine, 'center', 990);
      label(ctx, stop.detail, 600, 1336, 43, ink, 'center', 980);
    } else {
      const rows = top(trip);
      rows.forEach((item, i) => {
        const y = 1218 + (i - (rows.length - 1) / 2) * 109;
        sprite(ctx, star, 142, y, 4);
        label(ctx, item.day.slice(5).replace('-', '/'), 204, y, 46, '#805934', 'left');
        label(ctx, item.headline, 406, y, 54, pine, 'left', 675);
      });
    }
    sprite(ctx, litchi, 425, 1510, 6);
    label(ctx, '荔程碑', 511, 1513, 62, ink, 'left');
    ctx.restore();
  }

  function format() {
    if (!window.MediaRecorder?.isTypeSupported || !HTMLCanvasElement.prototype.captureStream) return null;
    return ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp8', 'video/webm']
      .find(type => MediaRecorder.isTypeSupported(type));
  }

  function poster(image, trip) {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1440;
    const end = trip.highlights.length - 1;
    frame(canvas.getContext('2d'), image, trip, end, end, false);
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('海报生成失败')), 'image/jpeg', 0.95);
    });
  }

  // 仅在导出期间创建视频轨。关闭、换账号、切后台或主动取消都释放它。
  async function movie(image, trip, mimeType, signal, onProgress) {
    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 960;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(24);
    const parts = [];
    let recorder, timer;
    try {
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4500000 });
      await new Promise((resolve, reject) => {
        recorder.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
        recorder.onstop = resolve;
        recorder.onerror = e => reject(e.error);
        signal.addEventListener('abort', () => {
          if (recorder.state !== 'inactive') recorder.stop();
        }, { once: true });
        const n = trip.highlights.length;
        const step = n === 1 ? 3600 : 2100;
        const start = performance.now();
        recorder.start();
        function draw() {
          if (recorder.state !== 'recording') return;
          const t = (performance.now() - start) / step;
          if (t >= n) { recorder.stop(); return; }
          const i = Math.floor(t);
          const jump = i === 0 ? 1 : Math.min(1, (t - i) * 3);
          frame(ctx, image, trip, i, i - 1 + jump, true);
          onProgress(Math.floor(100 * t / n));
          timer = setTimeout(draw, 1000 / 24);
        }
        draw();
      });
      if (signal.aborted) return null;
      if (!parts.length) throw new Error('视频编码失败');
      return new Blob(parts, { type: recorder.mimeType.split(';')[0] });
    } finally {
      clearTimeout(timer);
      stream.getTracks().forEach(track => track.stop());
    }
  }

  return { position, map, poster, format, movie, top };
})();
