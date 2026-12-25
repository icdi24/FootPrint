// 像素果园画布绘制：复用 606aa78 harvest.js 的夕阳天空、双荔枝树、荔枝角色、三层果篮与满筐碎光
function paintOrchard(ctx, width, height, count = 0, total = 0, dropProgress = 1) {
  if (!ctx) return;
  const W = Math.max(122, Math.round(width || 260));
  const H = Math.max(56, Math.round(height || 56));
  const R = (x, y, w, h, col) => {
    ctx.fillStyle = col;
    ctx.fillRect(Math.floor(x), Math.floor(y), w, h);
  };
  let seed = 818;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const disk = (x, y, r, col) => {
    for (let i = -r; i <= r; i++) {
      const j = Math.round(Math.sqrt(r * r - i * i));
      R(x - j, y + i, 2 * j + 1, 1, col);
    }
  };
  const bands = ['#493d75', '#785184', '#b46587', '#e4837d', '#fca176', '#ffd383', '#ffe6a5'];
  bands.forEach((col, i) => R(0, i * 6, W, 7, col));
  disk(W * 0.65, 24, 10, '#ffcd76');
  disk(W * 0.65, 24, 8, '#fff2b3');
  for (let i = 0; i < 25; i++) {
    const x = rnd() * W, y = rnd() * 18;
    R(x, y, 1, 1, '#ffe199');
    if (i % 5 === 0) {
      R(x - 1, y, 3, 1, '#ffedbf');
      R(x, y - 1, 1, 3, '#ffedbf');
    }
  }
  for (let i = 0; i < 9; i++) {
    const x = rnd() * W, y = 10 + rnd() * 17;
    R(x, y, 16, 1, '#ffc499');
    R(x + 4, y - 1, 8, 1, '#ffd79b');
    R(x - 4, y + 2, 7, 1, '#f7a788');
  }
  for (let j = 0; j < 3; j++) {
    for (let x = 0; x < W; x++) {
      const y = 28 + j * 6 + Math.sin(x / 11 + j) * 3 + Math.sin(x / 5) * 1.3 + Math.cos(x / 23) * 3 + (rnd() - 0.5) * 1.5;
      R(x, y, 1, H - 28, ['#a36180', '#724a70', '#3a485c'][j]);
    }
  }
  for (let i = 0; i < W; i++) {
    const y = 42 + Math.cos(i / 17) * 1.4;
    R(i, y, 1, 17, '#23483f');
    R(i, y, 1, 3, '#799949');
    R(i, y, 1, 1, '#e7b554');
    if (rnd() < 0.21) R(i, y + rnd() * 9, 1, 1, '#f6d471');
  }
  const fruit = (x, y) => {
    disk(x, y, 2, '#70203b');
    R(x - 1, y - 2, 3, 3, '#ed4947');
    R(x - 1, y - 2, 1, 1, '#ffd080');
    R(x, y - 3, 2, 1, '#a3bf54');
  };
  const tree = (x, y) => {
    R(x - 2, y, 5, 27, '#452634');
    R(x + 1, y, 1, 22, '#914332');
    for (let j = 0; j < 13; j++) {
      const a = x + rnd() * 28 - 14, b = y + rnd() * 12 - 9;
      disk(a, b, 8, '#1e393c');
      disk(a, b - 2, 7, '#31604a');
      disk(a, b - 4, 5, '#658441');
      R(a - 2, b - 8, 4, 1, '#abc15b');
    }
    for (let j = 0; j < 11; j++) fruit(x + rnd() * 28 - 14, y + rnd() * 10 - 4);
  };
  tree(2, 21);
  tree(W - 6, 19);

  // 果篮与果实（最多堆放 9 颗，最新一颗支持落果动画）
  const X = Math.round(0.76 * W);
  R(X - 10, 42, 21, 10, '#442537');
  R(X - 9, 43, 19, 8, '#c37337');
  R(X - 11, 41, 23, 3, '#522631');
  R(X - 10, 41, 21, 2, '#ffbd58');
  R(X - 8, 46, 17, 1, '#853d2b');
  R(X - 8, 49, 17, 1, '#853d2b');

  const shown = Math.min(Math.max(0, Number(count) || 0), 9);
  for (let i = 0; i < shown; i++) {
    const fx = X - 6 + (i % 3) * 6 + (i >= 3 ? 2 : 0);
    let fy = 39 - Math.floor(i / 3) * 5;
    if (i === shown - 1 && dropProgress < 1) {
      const t = Math.max(0, Math.min(1, dropProgress));
      const eased = 1 - Math.pow(1 - t, 3);
      fy = 12 + (fy - 12) * eased;
    }
    fruit(fx, fy);
  }

  // 荔枝小人
  const a = X - 25;
  R(a - 6, 49, 15, 2, '#203836');
  R(a - 4, 47, 3, 3, '#452130');
  R(a + 3, 47, 3, 3, '#452130');
  disk(a, 41, 8, '#542538');
  disk(a, 41, 7, '#de3d45');
  disk(a + 2, 42, 5, '#ffe2a3');
  R(a - 1, 40, 1, 3, '#461831');
  R(a + 4, 40, 1, 3, '#461831');
  R(a + 1, 44, 2, 1, '#873643');
  R(a - 6, 36, 3, 1, '#ffb999');
  R(a - 1, 31, 2, 5, '#41392f');
  R(a, 30, 6, 3, '#273f39');
  R(a + 2, 29, 5, 2, '#85b84d');
  R(a - 6, 31, 5, 2, '#6d9031');
  R(a + 6, 44, 3, 2, '#ffbb68');

  // 满筐碎光
  if (count > 0 && total > 0 && count >= total) {
    for (let j = 0; j < 15; j++) {
      const x = X - 15 + rnd() * 30, y = 15 + rnd() * 18;
      R(x - 1, y, 3, 1, '#fff39d');
      R(x, y - 1, 1, 3, '#fff39d');
    }
  }
}

module.exports = { paintOrchard };
