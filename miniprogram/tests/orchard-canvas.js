const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const { paintOrchard } = require('../miniprogram/utils/orchard-art');

// 1. Orchard pixel art painting (empty, partial, full sparkles, drop animation)
function capturePaint(count, total, dropProgress = 1) {
  const rects = [];
  const ctx = {
    fillStyle: '',
    fillRect(x, y, w, h) { rects.push({ x, y, w, h, c: this.fillStyle }); },
  };
  paintOrchard(ctx, 260, 56, count, total, dropProgress);
  return rects;
}

const emptyRects = capturePaint(0, 3);
const partialRects = capturePaint(2, 3);
const fullRects = capturePaint(3, 3);
const dropRects = capturePaint(2, 3, 0.2);

assert.ok(emptyRects.length > 1000, 'draws sunset sky, mountains, trees, basket and mascot');
assert.ok(partialRects.length > emptyRects.length, 'completed items draw harvested litchis in basket');
assert.ok(fullRects.filter(r => r.c === '#fff39d').length >= 30, 'full basket draws golden sparkles');
assert.equal(emptyRects.filter(r => r.c === '#fff39d').length, 0, 'empty basket has no sparkles');
assert.ok(dropRects.some(r => r.c === '#ed4947' && r.y < 25), 'drop animation places newest litchi above basket mid-flight');

// 2. <orchard-banner> component animation & cleanup
let compDef, timers = [], tid = 0, paintCount = 0;
const fakeCtx = { fillStyle: '', fillRect() { paintCount++; } };
vm.runInNewContext(fs.readFileSync(require.resolve('../miniprogram/components/orchard-banner/index.js'), 'utf8'), {
  Component: d => { compDef = d; },
  require: n => ({ '../../utils/orchard-art': { paintOrchard } }[n]),
  wx: {
    createSelectorQuery: () => ({
      in() { return this; },
      select() { return this; },
      fields() { return this; },
      exec(cb) {
        cb([{ width: 366, node: { width: 0, height: 0, getContext: () => fakeCtx } }]);
      },
    }),
  },
  setTimeout: (fn, ms) => { timers.push({ id: ++tid, fn, ms }); return tid; },
  clearTimeout: id => { timers = timers.filter(t => t.id !== id); },
});

const inst = {
  data: { done: 0, total: 2, pending: 2, dateLabel: '12月23日', interactive: true, full: false },
  setData(u) { Object.assign(this.data, u); },
  triggerEvent(name) { this.lastEvent = name; },
  ...compDef.methods,
};
compDef.lifetimes.attached.call(inst);
compDef.lifetimes.ready.call(inst);
assert.ok(paintCount > 0, 'ready paints initial canvas');
const beforeDrop = paintCount;
inst.data.done = 1;
compDef.observers['done, total'].call(inst, 1, 2);
assert.ok(paintCount > beforeDrop, 'increasing done starts drop animation');
assert.equal(timers.length, 1, 'schedules next drop frame');
compDef.lifetimes.detached.call(inst);
assert.equal(timers.length, 0, 'detached clears animation timer');

// 3. Schedule template embeds inline orchard banner when signed in
const tpl = fs.readFileSync(require.resolve('../miniprogram/pages/schedule/schedule.wxml'), 'utf8');
assert.match(tpl, /<orchard-banner wx:if="{{!guest}}"/, 'schedule mounts inline orchard banner');

// 4. Orchard page separates time/status text row from action buttons row so buttons never overlap time text
const orchardWxml = fs.readFileSync(require.resolve('../miniprogram/pages/orchard/orchard.wxml'), 'utf8');
const orchardWxss = fs.readFileSync(require.resolve('../miniprogram/pages/orchard/orchard.wxss'), 'utf8');
assert.match(orchardWxml, /<view class="meta-time">\{\{item\.time\}/, 'items time sits in dedicated block row');
assert.match(orchardWxml, /<view wx:if="\{\{!item\.done \|\| item\.canUndo\}\}" class="card-actions">/, 'item action buttons sit in dedicated flex row');
assert.match(orchardWxml, /<view class="meta-time">\{\{item\.time\}\} · 昨日待处理<\/view>/, 'yesterdayPending time sits in dedicated block row');
assert.match(orchardWxss, /\.meta-time\{[^}]*display:block/);
assert.match(orchardWxss, /\.card-actions\{[^}]*display:flex[^}]*flex-wrap:wrap/);

console.log('PASS orchard pixel canvas, full-basket sparkles, drop animation, detach cleanup, inline schedule mount and non-overlapping card layout');

 // 文字与原生画布（或快照）必须是两个不相交的布局区域，不能只靠 z-index。
const bannerStyle = fs.readFileSync(require.resolve('../miniprogram/components/orchard-banner/index.wxss'), 'utf8');
const art = bannerStyle.match(/\.hv-canvas,\.hv-snapshot\{([^}]+)}/)[1];
assert.doesNotMatch(art, /position:absolute/);
assert.match(art, /order:2;flex:1 1 0%;min-width:100px/);
assert.match(bannerStyle, /\.hv-info\{order:1;[^}]*max-width:calc\(100% - 104px\)/);
assert.match(bannerStyle, /\.hv-done\{flex:none/);
