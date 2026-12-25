const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const art = require('../miniprogram/utils/journey-art');
const itinerary = require('../miniprogram/utils/journey-trip');

// 1. Itinerary & art geometry checks
const sampleDays = Array.from({ length: 8 }, (_, i) => ({
  day: `2026-12-${String(16 + i).padStart(2, '0')}`,
  checks: i % 2 ? 2 : 1,
  minutes: 30 + i * 10,
  points: 20 + i * 5,
  stages: i === 3 ? 1 : 0,
  wishes: i === 5 ? 1 : 0,
  bonuses: i === 2 ? 1 : 0,
  todos: i === 4 ? 2 : 0,
  title: i === 3 ? '阶段验收' : '阅读',
}));

const trip30 = itinerary({ today: '2026-12-23', days: sampleDays }, 30);
assert.equal(trip30.days.length, 8);
assert.equal(trip30.highlights.length, 6, 'highlights caps at 6 stops');
assert.equal(trip30.highlights[0].day, '2026-12-16', 'keeps first stop');
assert.equal(trip30.highlights.at(-1).day, '2026-12-23', 'keeps last stop');
assert.ok(trip30.highlights.some(d => d.emblem === 'bullseye'), 'stage verification highlight included');

const [px, py] = art.position(0, 6);
assert.equal(px, 9);
assert.ok(py > 60 && py < 90);

const draws = [];
const fakeCtx = {
  drawImage(...a) { draws.push(['img', a.length]); },
  save() { draws.push(['save']); }, restore() { draws.push(['restore']); },
  clearRect(...a) { draws.push(['clear', a]); },
  beginPath() { draws.push(['beginPath']); },
  rect(...a) { draws.push(['rectClip', a]); },
  clip() { draws.push(['clip']); },
  translate(...a) { draws.push(['translate', a]); },
  scale(...a) { draws.push(['scale', a]); },
  fillRect() { draws.push(['rect']); },
  strokeText() {}, fillText(t) { draws.push(['text', t]); },
};
art.map(fakeCtx, {}, trip30.range, trip30.highlights, 0, 0);
assert.ok(draws.some(d => d[0] === 'img'));
assert.ok(draws.some(d => d[0] === 'text' && d[1] === '荔枝山谷'));
assert.ok(draws.some(d => d[0] === 'clip'), 'canvas map clips to 1200x675 viewport');

// 1b. Zoom/pan clamping & pin projection keep 1.6x inside canvas viewport
const clampedMax = art.clampPan(999, -999, 366, 205.875, 1.6);
assert.equal(clampedMax.panX, 109.8);
assert.equal(clampedMax.panY, -61.76);
const pinCenter = art.projectPin(50, 50, 366, 205.875, 1.6, 0, 0);
assert.equal(pinCenter.x, 50);
assert.equal(pinCenter.y, 50);
assert.equal(pinCenter.visible, true);
const pinOff = art.projectPin(9, 78, 366, 205.875, 1.6, 0, 0);
assert.equal(pinOff.visible, false, 'off-viewport pin hidden while zoomed at center');
draws.length = 0;
art.map(fakeCtx, {}, trip30.range, trip30.highlights, 0, 0, '荔枝山谷', { scale: 1.6, frameW: 366, frameH: 205.875, panX: 40, panY: -20 });
assert.ok(draws.some(d => d[0] === 'scale' && d[1][0] === 1.6 && d[1][1] === 1.6), 'zoom 1.6x applies inside Canvas 2D transform');

// 1c. WXML/WXSS must NOT apply CSS scale to <canvas> container
const jWxml = fs.readFileSync(require.resolve('../miniprogram/pages/journey/journey.wxml'), 'utf8');
const jWxss = fs.readFileSync(require.resolve('../miniprogram/pages/journey/journey.wxss'), 'utf8');
assert.ok(!/scale\s*\(/.test(jWxml), 'journey.wxml must not CSS-scale .world/canvas');
assert.match(jWxss, /\.world-frame\{[^}]*overflow:hidden/);
assert.match(jWxss, /\.world\{[^}]*padding-top:56\.25%[^}]*overflow:hidden/);

// 2. Journey page controller checks (simulates wx:if="{{!loading && stops.length}}" canvas mounting)
let page, token = 't1', intervalFn = null, canvasMountedCount = 0;
let pageDraws = 0;
const pageCtx = {
  drawImage() { pageDraws++; },
  save() {}, restore() {}, translate() {}, scale() {},
  clearRect() {}, beginPath() {}, rect() {}, clip() {},
  fillRect() { pageDraws++; },
  strokeText() {}, fillText() { pageDraws++; },
};
let activeCanvasNode = null;
const wx = {
  nextTick(fn) { Promise.resolve().then(fn); },
  createSelectorQuery: () => ({
    in() { return this; },
    select() { return this; },
    fields() { return this; },
    exec(cb) {
      // Mirrors <block wx:if="{{!loading && stops.length}}"><canvas id="valley"/></block>
      if (!page || page.data.loading || !page.data.stops.length) {
        activeCanvasNode = null;
        cb([null]);
        return;
      }
      if (!activeCanvasNode) {
        canvasMountedCount++;
        const nodeId = canvasMountedCount;
        activeCanvasNode = {
          nodeId,
          width: 0, height: 0,
          getContext: () => pageCtx,
          createImage: () => ({
            set src(v) { this._src = v; this.onload && this.onload(); },
            get src() { return this._src; },
          }),
        };
      }
      cb([{ node: activeCanvasNode }]);
    },
  }),
  navigateBack() {},
  switchTab() {},
};

let fakeNow = 1000;
const FakeDate = class extends Date { static now() { return fakeNow; } };
vm.runInNewContext(fs.readFileSync(require.resolve('../miniprogram/pages/journey/journey.js'), 'utf8'), {
  Page: p => { page = p; },
  require: n => ({
    '../../utils/api': { get: async () => ({ today: '2026-12-23', days: sampleDays }) },
    '../../utils/auth': { getToken: () => token },
    '../../utils/journey-art': art,
    '../../utils/journey-trip': itinerary,
  }[n]),
  wx, Date: FakeDate,
  setInterval: (fn) => { intervalFn = fn; return 1; },
  clearInterval: () => { intervalFn = null; },
  setTimeout: (fn, ms = 32) => { fakeNow += ms; fn(); return 1; },
  clearTimeout: () => {},
});
page.setData = (u, cb) => {
  Object.assign(page.data, u);
  if (page.data.loading || !page.data.stops.length) activeCanvasNode = null;
  if (typeof cb === 'function') cb();
};

(async () => {
  // First entry: onReady fires while loading=true (canvas not yet mounted by wx:if)
  page.onReady();
  assert.equal(pageDraws, 0, 'canvas cannot draw before wx:if mounts');
  await page.load();
  assert.equal(page.data.loading, false);
  assert.equal(page.data.stops.length, 6);
  assert.equal(page.data.current, 5, 'defaults to latest stop');
  assert.equal(page.data.pins.length, 6);
  assert.equal(page.data.stats.length, 4);
  assert.ok(pageDraws > 0, 'first entry initializes canvas and draws after loading completes');
  assert.equal(canvasMountedCount, 1);

  // Switch to all mode (8 days -> 2 pages, opens on last page)
  page.mode({ currentTarget: { dataset: { mode: 'all' } } });
  assert.equal(page.data.pages, 2);
  assert.equal(page.data.page, 1);
  assert.equal(page.data.stops.length, 6);
  page.turn({ currentTarget: { dataset: { step: -1 } } });
  assert.equal(page.data.page, 0);
  assert.equal(page.data.stops.length, 2);

  // Playback from end restarts at 0 and advances
  page.play();
  assert.equal(page.data.playing, true);
  assert.equal(page.data.current, 0);
  intervalFn();
  assert.equal(page.data.current, 1);
  assert.equal(page.data.playing, false, 'auto stops at last stop');

  // Zoom & pan (redraws canvas inside 1200x675 viewport and clamps to frame bounds)
  const drawsBeforeZoom = pageDraws;
  page.toggleZoom();
  assert.equal(page.data.zoomed, true);
  assert.ok(pageDraws > drawsBeforeZoom, 'toggleZoom redraws canvas with 1.6x viewport');
  page.panStart({ touches: [{ clientX: 100, clientY: 100 }] });
  page.panMove({ touches: [{ clientX: 140, clientY: 80 }] });
  assert.equal(page.data.panX, 40);
  assert.equal(page.data.panY, -20);
  page.panMove({ touches: [{ clientX: 500, clientY: -400 }] });
  assert.ok(page.data.panX <= 109.8 && page.data.panY >= -61.76, 'pan clamps inside zoomed image bounds');
  page.toggleZoom();
  assert.equal(page.data.panX, 0);

  // Older empty state unmounts canvas, switching back to all remounts & redraws on fresh node
  page.snapshot = { today: '2026-12-23', days: [{ ...sampleDays[0], day: '2026-11-01' }] };
  page.span({ currentTarget: { dataset: { span: 7 } } });
  assert.equal(page.data.stops.length, 0);
  assert.equal(page.data.hasOlder, true);
  assert.equal(page.canvas, null, 'unmounted canvas cleared');
  const drawsBeforeRemount = pageDraws;
  page.span({ currentTarget: { dataset: { span: 0 } } });
  assert.equal(page.data.stops.length, 1);
  assert.equal(canvasMountedCount, 2, 'remounted canvas acquires fresh node');
  assert.ok(pageDraws > drawsBeforeRemount, 'remounted canvas draws immediately');

  // Guest / no-token guard
  token = '';
  page.onShow();
  assert.equal(page.data.stops.length, 0);
  assert.equal(page.data.loading, false);

  console.log('PASS journey valley map, wx:if canvas init/remount, itinerary highlights, pagination, playback, zoom/pan, older-empty and guest guards');
})().catch(e => { console.error(e); process.exitCode = 1; });
