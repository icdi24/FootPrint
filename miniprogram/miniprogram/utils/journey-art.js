  const CANVAS_W = 1200, CANVAS_H = 675, ZOOM_SCALE = 1.6;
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

  function clampPan(panX, panY, frameW = 366, frameH = 205.875, scale = 1) {
    const s = Math.max(1, Number(scale) || 1);
    if (s <= 1) return { panX: 0, panY: 0, maxX: 0, maxY: 0 };
    const w = Math.max(1, Number(frameW) || 366);
    const h = Math.max(1, Number(frameH) || (w * CANVAS_H / CANVAS_W));
    const maxX = Math.max(0, (w * (s - 1)) / 2);
    const maxY = Math.max(0, (h * (s - 1)) / 2);
    const clamp = (v, lim) => Math.round(Math.max(-lim, Math.min(lim, Number(v) || 0)) * 100) / 100;
    return { panX: clamp(panX, maxX), panY: clamp(panY, maxY), maxX, maxY };
  }

  function projectPin(xPct, yPct, frameW = 366, frameH = 205.875, scale = 1, panX = 0, panY = 0) {
    const s = Math.max(1, Number(scale) || 1);
    const w = Math.max(1, Number(frameW) || 366);
    const h = Math.max(1, Number(frameH) || (w * CANVAS_H / CANVAS_W));
    const clamped = clampPan(panX, panY, w, h, s);
    const x = 50 + (xPct - 50) * s + (clamped.panX / w) * 100;
    const y = 50 + (yPct - 50) * s + (clamped.panY / h) * 100;
    return {
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      visible: x >= 0 && x <= 100 && y >= 0 && y <= 100,
    };
  }

  // 固定画布 1200 × 675，缩放和平移全部在 Canvas 2D 视口内裁剪绘制，绝不用 CSS scale 撑破 world-frame。
  function map(ctx, image, range, stops, index, progress, title = '荔枝山谷', view = null) {
    const scale = Math.max(1, Number(view && view.scale) || 1);
    const frameW = Math.max(1, Number(view && view.frameW) || 366);
    const frameH = Math.max(1, Number(view && view.frameH) || (frameW * CANVAS_H / CANVAS_W));
    const clamped = clampPan(view && view.panX, view && view.panY, frameW, frameH, scale);
    const tx = clamped.panX * (CANVAS_W / frameW);
    const ty = clamped.panY * (CANVAS_H / frameH);

    ctx.save();
    if (typeof ctx.clearRect === 'function') ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    if (typeof ctx.beginPath === 'function' && typeof ctx.rect === 'function' && typeof ctx.clip === 'function') {
      ctx.beginPath();
      ctx.rect(0, 0, CANVAS_W, CANVAS_H);
      ctx.clip();
    }
    if (scale > 1 && typeof ctx.scale === 'function') {
      ctx.translate(CANVAS_W / 2 + tx, CANVAS_H / 2 + ty);
      ctx.scale(scale, scale);
      ctx.translate(-CANVAS_W / 2, -CANVAS_H / 2);
    }

    ctx.drawImage(image, 0, 0, CANVAS_W, CANVAS_H);
    label(ctx, title, 55, 87, 80, cream, 'left', 800, '#184968');
    box(ctx, 50, 148, 407, 52, '#185577', '#185577');
    label(ctx, range, 254, 174, 34, '#ffffff', 'center', 375);

    const count = stops.length;
    if (!count) {
      ctx.restore();
      return;
    }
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
    const chipW = 154, chipH = 56;
    const chipX = Math.max(12, Math.min(CANVAS_W - chipW - 12, x - chipW / 2));
    const chipY = Math.max(212, y - 175);
    box(ctx, chipX, chipY, chipW, chipH, cream, ink, 5);
    label(ctx, stops[index].day.slice(5).replace('-', '/'), chipX + chipW / 2, chipY + 28, 38, ink, 'center', 132);
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#fffa9e';
      ctx.fillRect(x + side * 70 - 4, y - 74, 8, 31);
      ctx.fillRect(x + side * 70 - 14, y - 63, 28, 9);
    }
    ctx.restore();
  }


module.exports={CANVAS_W,CANVAS_H,ZOOM_SCALE,position,clampPan,projectPin,map};
