// Targeted regression for tasks inputs/time-chip, standalone & embedded wish
// margins/swipe-tip, goals qbtn, goal-detail calendar 20/27, journey stop count
// and standalone partner margins across 320 / 390 / 411 viewports.
// Offline synthetic fixtures only: no network, no DevTools, no real accounts.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const mpRoot = path.resolve(__dirname, '../miniprogram');
const readMp = (rel) => fs.readFileSync(path.join(mpRoot, rel), 'utf8');

function extractRule(css, selectorRegex) {
  const m = css.match(new RegExp(selectorRegex.source + '\\{([^}]+)\\}'));
  assert.ok(m, `missing rule ${selectorRegex}`);
  return m[1];
}

function pxProp(body, prop) {
  const m = body.match(new RegExp(`(?:^|;)${prop}:(\\d+(?:\\.\\d+)?)px`));
  assert.ok(m, `missing ${prop} in "${body}"`);
  return Number(m[1]);
}

function boxFour(body, prop) {
  const m = body.match(new RegExp(`(?:^|;)${prop}:([^;]+)`));
  assert.ok(m, `missing ${prop} in "${body}"`);
  const parts = m[1].trim().split(/\s+/);
  const toNum = (tok) => {
    const num = tok.match(/^(\d+(?:\.\d+)?)px$/);
    return num ? Number(num[1]) : tok;
  };
  if (parts.length === 1) return [toNum(parts[0]), toNum(parts[0]), toNum(parts[0]), toNum(parts[0])];
  if (parts.length === 2) return [toNum(parts[0]), toNum(parts[1]), toNum(parts[0]), toNum(parts[1])];
  if (parts.length === 3) return [toNum(parts[0]), toNum(parts[1]), toNum(parts[2]), toNum(parts[1])];
  return parts.slice(0, 4).map(toNum);
}

// Parse Lizi dock geometry directly from lizi-float/index.wxss
const dockCss = readMp('components/lizi-float/index.wxss');
const dockRule = extractRule(dockCss, /\.dock/);
const fabRule = extractRule(dockCss, /\.fab/);
const peekRule = extractRule(dockCss, /\.peek/);
const dockRightOffset = Number(dockCss.match(/\.dock\{[^}]*right:(-?\d+)px/)?.[1]);
const fabWidth = pxProp(fabRule, 'width');
const peekWidth = pxProp(peekRule, 'width');
const haloOutset = 6; // .fab:after { inset: -6px }
assert.equal(dockRightOffset, -14);
assert.equal(fabWidth, 58);
assert.equal(peekWidth, 12);

const WIDTHS = [320, 390, 411];
const DOCK_STATES = [
  { name: 'expanded', leftOf: (w) => w - (fabWidth + dockRightOffset), haloLeftOf: (w) => w - (fabWidth + dockRightOffset) - haloOutset },
  { name: 'collapsed', leftOf: (w) => w - peekWidth, haloLeftOf: (w) => w - peekWidth },
];

function assertClearsDock(label, rightEdgeOf) {
  for (const w of WIDTHS) {
    const rightEdge = rightEdgeOf(w);
    assert.ok(rightEdge > 0 && rightEdge <= w, `${label} stays within viewport at ${w}px`);
    for (const st of DOCK_STATES) {
      const dockLeft = st.leftOf(w);
      const haloLeft = st.haloLeftOf(w);
      assert.ok(rightEdge < dockLeft, `${label} (${rightEdge}px) must clear ${st.name} dock (${dockLeft}px) at ${w}px`);
      assert.ok(rightEdge < haloLeft, `${label} (${rightEdge}px) must clear ${st.name} halo (${haloLeft}px) at ${w}px`);
    }
  }
}

function assertSafeAreaPage(file, css) {
  const pageRule = extractRule(css, /\.page/);
  assert.match(pageRule, /padding:18px 12px calc\(110px \+ env\(safe-area-inset-bottom\)\)/, `${file} .page needs 12px horizontal margins and safe-area bottom`);
  assert.match(pageRule, /box-sizing:border-box/, `${file} .page needs border-box`);
}

function assertInputFieldNoClip(file, css, selectorRegex) {
  const rule = extractRule(css, selectorRegex);
  const h = pxProp(rule, 'height');
  const minH = pxProp(rule, 'min-height');
  const lh = pxProp(rule, 'line-height');
  const fs = pxProp(rule, 'font-size');
  const [pt, , pb] = boxFour(rule, 'padding');
  const border = 2 * 2; // .field border: 2px solid #d8c9a6
  assert.match(rule, /width:100%/, `${file} input fills modal width without overflow`);
  assert.match(rule, /box-sizing:border-box/, `${file} input uses border-box`);
  assert.ok(h >= 44 && minH >= 44, `${file} input height (${h}/${minH}) prevents native 1.4rem vertical clipping`);
  const innerHeight = h - border - pt - pb;
  assert.ok(innerHeight >= lh && lh >= fs, `${file} input inner box (${innerHeight}px) fits line-height (${lh}px) and font-size (${fs}px)`);
}

// 1. tasks: 3 todo inputs vertical clip + time chip dock clearance + safe area
{
  const css = readMp('pages/tasks/tasks.wxss');
  const wxml = readMp('pages/tasks/tasks.wxml');
  const mobilePaper = readMp('assets/mobile-paper.wxss');
  assertSafeAreaPage('tasks.wxss', css);
  assert.match(mobilePaper, /\.sheet\{[^}]*max-height:85vh[^}]*overflow-y:auto[^}]*env\(safe-area-inset-bottom\)/);
  assertInputFieldNoClip('tasks.wxss', css, /input\.field/);
  const areaRule = extractRule(css, /\.field--area/);
  assert.ok(pxProp(areaRule, 'height') >= 80);
  // Confirm all 3 todo editor inputs use class="field"
  const todoInputs = wxml.match(/<input class="field"[^>]*data-field="(title|estimated_minutes|big_goal_id)"/g) || [];
  assert.equal(todoInputs.length, 3, 'all 3 todo editor inputs match input.field');

  const cardRule = extractRule(css, /\.item-card/);
  const cardPadRight = pxProp(cardRule, 'padding-right');
  // .page(12) + .paper-card border(3) + .item-card padding-right
  assertClearsDock('tasks .item-top .chip & .item-actions', (w) => w - 12 - 3 - cardPadRight);
  assert.match(extractRule(css, /\.item-top \.chip/), /flex:none;white-space:nowrap/);
  assert.match(extractRule(css, /\.item-title/), /min-width:0;overflow-wrap:anywhere/);
  for (const w of WIDTHS) {
    const cardInner = w - 24 - 6 - 14 - cardPadRight;
    const titleWidth = cardInner - 8 - 34; // gap 8 + chip ~34
    const btnWidth = (cardInner - 12) / 3; // 3 buttons, 2x6px gap
    assert.ok(titleWidth >= 180, `tasks title width ${titleWidth}px fits at ${w}px`);
    assert.ok(btnWidth >= 70, `tasks 3 action buttons width ${btnWidth}px fit at ${w}px`);
  }
}

// 2. Standalone wish & embedded wish-panel: margins, swipe-tip dock clearance, wish-card, inputs
{
  const pageCss = readMp('pages/wish/wish.wxss');
  const compCss = readMp('components/wish-panel/index.wxss');
  assertSafeAreaPage('wish.wxss', pageCss);
  assert.doesNotMatch(pageCss, /\.page\{padding:0 0 20px\}/, 'standalone wish must not zero out horizontal margins');
  assert.match(compCss, /\.page\{padding:0 0 20px\}/, 'embedded wish-panel keeps zero side padding inside lixing .page');

  // The partner retry button can sit at the same height as the Lixing dock.
  const paper = readMp('assets/mobile-paper.wxss');
  const [, pageRight] = boxFour(extractRule(paper, /\.page/), 'padding');
  const card = extractRule(paper, /\.paper-card/);
  const errorMargin = pxProp(extractRule(compCss, /\.wish-load-error/), 'margin-right');
  const cardRight = w => w - pageRight - errorMargin;
  const retryRight = w => cardRight(w) - pxProp(card, 'border') - pxProp(card, 'padding');
  assertClearsDock('embedded wish error card', cardRight);
  for (const w of WIDTHS) {
    for (const dock of DOCK_STATES) {
      assert.ok(dock.leftOf(w) - retryRight(w) >= 16, `retry button clears ${dock.name} dock by 16px at ${w}px`);
    }
  }

  for (const [name, css] of [['pages/wish/wish.wxss', pageCss], ['components/wish-panel/index.wxss', compCss]]) {
    assertInputFieldNoClip(name, css, /\.field/);
    const areaRule = extractRule(css, /\.field--area/);
    assert.ok(pxProp(areaRule, 'height') >= 80);

    const tipRule = extractRule(css, /\.swipe-tip/);
    const [, tipMarginRight] = boxFour(tipRule, 'margin');
    assert.equal(typeof tipMarginRight, 'number');
    // Both standalone wish .page and lixing .page have 12px horizontal padding.
    assertClearsDock(`${name} .swipe-tip`, (w) => w - 12 - tipMarginRight);
    for (const w of WIDTHS) {
      const tipBoxWidth = w - 24 - tipMarginRight;
      assert.ok(tipBoxWidth >= 220, `${name} .swipe-tip (${tipBoxWidth}px) fits one line at ${w}px without overflow`);
    }

    const secRule = extractRule(css, /\.section-title/);
    const secMarginRight = pxProp(secRule, 'margin-right');
    assertClearsDock(`${name} .section-title .count`, (w) => w - 12 - secMarginRight);

    const cardRule = extractRule(css, /\.wish-card/);
    const cardPadRight = pxProp(cardRule, 'padding-right');
    assertClearsDock(`${name} .wish-card button.redeem`, (w) => w - 12 - 3 - cardPadRight);
    for (const w of WIDTHS) {
      const cardInner = w - 24 - 6 - 14 - cardPadRight;
      const mainWidth = cardInner - 46 - 10 - 10 - 68;
      assert.ok(mainWidth >= 90, `${name} .wish-main (${mainWidth}px) fits cleanly at ${w}px`);
    }
  }
}

// 3. goals (WXSS-only): .quest qbtn, .zone-foot, .cal-card, .goal__top, inputs, safe-area
{
  const css = readMp('pages/goals/goals.wxss');
  assertSafeAreaPage('goals.wxss', css);
  assertInputFieldNoClip('goals.wxss', css, /input\.field/);
  const [, headRight] = boxFour(extractRule(css, /\.zone-head/), 'padding');
  assertClearsDock('goals .zone-head .enter', w => w - 12 - 2 - headRight);
  const questRule = extractRule(css, /\.quest/);
  const [, questPadRight, , questPadLeft] = boxFour(questRule, 'padding');
  // .page(12) + .zone border(2) + .zone-body(8) + .quest border(2) + .quest pad-right
  assertClearsDock('goals .quest .qbtn', (w) => w - 12 - 2 - 8 - 2 - questPadRight);
  assert.match(extractRule(css, /button\.qbtn/), /white-space:nowrap/);
  for (const w of WIDTHS) {
    const questInner = w - (12 + 2 + 8 + 2 + questPadLeft) - (12 + 2 + 8 + 2 + questPadRight);
    // Daily quest has 排(26) + gap(4) + 打卡(38) = 68px actions + 8px gap
    const mainWidth = questInner - 8 - 68;
    assert.ok(mainWidth >= 135, `goals .quest-main (${mainWidth}px) fits at ${w}px`);
  }

  const calRule = extractRule(css, /\.cal-card/);
  const [, calPadRight, , calPadLeft] = boxFour(calRule, 'padding');
  assertClearsDock('goals .cal-card', (w) => w - 12 - 3 - calPadRight);
  for (const w of WIDTHS) {
    const gridW = w - 24 - 6 - calPadLeft - calPadRight;
    const cellW = (gridW - 6 * 3) / 7;
    assert.ok(cellW >= 30, `goals month cell (${cellW.toFixed(2)}px) fits 2-digit day at ${w}px`);
  }

  const goalTopRule = extractRule(css, /\.goal__top/);
  const goalTopPadRight = pxProp(goalTopRule, 'padding-right');
  assertClearsDock('goals .goal__top .qbtn', (w) => w - 12 - 2 - 12 - goalTopPadRight);
}

// 4. goal-detail (WXSS-only): calendar Sunday column 20/27 dock clearance + safe-area + inputs
{
  const css = readMp('pages/goal-detail/goal-detail.wxss');
  assertSafeAreaPage('goal-detail.wxss', css);
  assertInputFieldNoClip('goal-detail.wxss', css, /input\.field/);
  const calRule = extractRule(css, /\.cal-card/);
  const [, calPadRight, , calPadLeft] = boxFour(calRule, 'padding');
  const gridRule = extractRule(css, /\.mo-week,\.mo-grid/);
  const gridGap = pxProp(gridRule, 'gap');
  // Sunday column (days 6, 13, 20, 27) right edge = W - .page(12) - .paper-card border(3) - calPadRight
  assertClearsDock('goal-detail .mo-cell Sunday 20/27', (w) => w - 12 - 3 - calPadRight);
  for (const w of WIDTHS) {
    const gridW = w - 24 - 6 - calPadLeft - calPadRight;
    const cellW = (gridW - 6 * gridGap) / 7;
    assert.ok(cellW >= 30, `goal-detail calendar cell (${cellW.toFixed(2)}px) tappable and fits 20/27 at ${w}px`);
    assert.ok(gridW <= w - 24, `goal-detail calendar has no horizontal overflow at ${w}px`);
  }
  const ciRule = extractRule(css, /\.ci/);
  assertClearsDock('goal-detail .ci', (w) => w - 12 - 3 - pxProp(ciRule, 'padding-right'));
}

// 5. journey: station counter .player / .jr-count + .station dock clearance + safe-area
{
  const css = readMp('pages/journey/journey.wxss');
  assertSafeAreaPage('journey.wxss', css);
  const playerRule = extractRule(css, /\.player/);
  const playerPadRight = pxProp(playerRule, 'padding-right');
  assertClearsDock('journey .player .jr-count', (w) => w - 12 - playerPadRight);
  assert.match(extractRule(css, /\.jr-count/), /white-space:nowrap/);
  for (const w of WIDTHS) {
    const playerInner = w - 24 - playerPadRight;
    // ‹(32) + 回放(48) + ›(32) + 3*8px gaps(24) + "第 10 / 30 站"(78) = 214px
    assert.ok(playerInner >= 240, `journey .player (${playerInner}px) fits controls + counter at ${w}px`);
  }
  const stationRule = extractRule(css, /\.station/);
  assertClearsDock('journey .station .station__day', (w) => w - 12 - 3 - pxProp(stationRule, 'padding-right'));
}

// 6. Partner drawers and verification buttons can scroll past the dock in either view.
{
  const pageCss = readMp('pages/partner/partner.wxss');
  const compCss = readMp('components/partner-panel/index.wxss');
  assertSafeAreaPage('partner.wxss', pageCss);
  assert.doesNotMatch(pageCss, /\.page\{padding:0 0 24px\}/, 'standalone partner must not zero out horizontal margins');
  assert.match(compCss, /\.page\{padding:0 0 24px\}/, 'embedded partner-panel keeps zero side padding inside lixing .page');
  assertInputFieldNoClip('partner.wxss', pageCss, /input\.field/);
  for (const css of [pageCss, compCss]) {
    const [, head] = boxFour(extractRule(css, /\.drawer-head/), 'padding');
    const [, body] = boxFour(extractRule(css, /\.drawer-body/), 'padding');
    const [, row] = boxFour(extractRule(css, /\.row-item/), 'padding');
    const actions = pxProp(extractRule(css, /\.row-actions/), 'margin-right');
    assertClearsDock('partner arrow', w => w - 12 - head);
    assertClearsDock('partner approval', w => w - 12 - body - row - actions);
  }
}

// 7. Interactive click/input regression with local synthetic data
function loadPage(relPath, deps) {
  let def;
  vm.runInNewContext(readMp(relPath), {
    Page: (p) => { def = p; },
    require: (n) => {
      if (n.endsWith('-controller')) {
        const key = n.split('/').pop();
        const mod = { exports: {} };
        const subDeps = {};
        for (const [k, v] of Object.entries(deps)) subDeps[k.replace('../../utils/', './')] = v;
        vm.runInNewContext(readMp('utils/' + key + '.js'), {
          module: mod, exports: mod.exports, require: (s) => subDeps[s],
          wx: { showToast() {}, showModal(o) { o.success && o.success({ confirm: true }); }, setClipboardData() {}, navigateTo() {}, switchTab() {} },
          Date, Promise, setTimeout: (fn) => { fn(); return 1; }, clearTimeout() {},
        });
        return mod.exports;
      }
      return deps[n];
    },
    wx: {
      showToast() {}, navigateTo() {}, switchTab() {}, navigateBack() {},
      showModal(o) { o.success && o.success({ confirm: true }); },
      nextTick(fn) { Promise.resolve().then(fn); },
      createSelectorQuery: () => ({ in() { return this; }, select() { return this; }, fields() { return this; }, exec(cb) { cb([null]); } }),
    },
    Date, Promise, setTimeout: (fn) => { fn(); return 1; }, clearTimeout() {},
    setInterval: () => 1, clearInterval() {},
  });
  def.data = structuredClone(def.data || {});
  def.setData = (u, cb) => {
    for (const [k, v] of Object.entries(u)) {
      const ks = k.split('.');
      let cur = def.data;
      for (const p of ks.slice(0, -1)) cur = cur[p] || (cur[p] = {});
      cur[ks.at(-1)] = v;
    }
    if (typeof cb === 'function') cb();
  };
  return def;
}

(async () => {
  // 7a. tasks: create todo via 3 inputs + toggle click
  const taskPosts = [];
  const tasks = loadPage('pages/tasks/tasks.js', {
    '../../utils/api': {
      get: async (u) => (u.startsWith('/api/todos') ? { todos: [{ id: 1, title: '示例委托', estimatedMinutes: 45, done: false }] } : { bigGoals: [] }),
      post: async (u, b) => { taskPosts.push({ u, b }); return { id: 2 }; },
      patch: async (u, b) => { taskPosts.push({ m: 'PATCH', u, b }); return { ok: true }; },
    },
    '../../utils/page': { signedIn: () => true, confirm: async () => true },
  });
  await tasks.load();
  tasks.create({ currentTarget: { dataset: { kind: 'todo' } } });
  assert.equal(tasks.data.editor.kind, 'todo');
  tasks.field({ currentTarget: { dataset: { field: 'title' } }, detail: { value: '整理卡片' } });
  tasks.field({ currentTarget: { dataset: { field: 'estimated_minutes' } }, detail: { value: '45' } });
  tasks.field({ currentTarget: { dataset: { field: 'big_goal_id' } }, detail: { value: '2' } });
  await tasks.save();
  assert.equal(tasks.data.editor, null);
  assert.deepEqual(JSON.parse(JSON.stringify(taskPosts[0])), {
    u: '/api/todos',
    b: { title: '整理卡片', note: '', estimated_minutes: 45, big_goal_id: '2', date_tag: 'anytime', due_date: '' },
  });
  await tasks.toggle({ currentTarget: { dataset: { id: 1 } } });
  assert.equal(taskPosts.at(-1).u, '/api/todos/1');

  // 7b. goal-detail: click Sunday 20th and 27th calendar cells
  const gd = loadPage('pages/goal-detail/goal-detail.js', {
    '../../utils/api': {
      get: async () => ({
        goal: { id: 1, type: 'daily', status: 'active', title: '每天阅读', duration_min: 30, perCheckinPoints: 23 },
        monthCheckins: [
          { id: 11, check_date: '2026-12-20', status: 'credited', points: 23, duration_min: 30 },
          { id: 12, check_date: '2026-12-27', status: 'credited', points: 23, duration_min: 30 },
        ],
      }),
    },
  });
  gd.onLoad({ id: '1' });
  await gd.load();
  gd.selectDay({ currentTarget: { dataset: { date: '2026-12-20' } } });
  assert.equal(gd.data.selectedDay, '2026-12-20');
  assert.equal(gd.data.selectedItems.length, 1);
  gd.selectDay({ currentTarget: { dataset: { date: '2026-12-27' } } });
  assert.equal(gd.data.selectedDay, '2026-12-27');
  assert.equal(gd.data.selectedItems.length, 1);

  // 7c. wish: form open/input/save + view switch click
  const wishOps = [];
  const wish = loadPage('pages/wish/wish.js', {
    '../../utils/auth': { getToken: () => 't1' },
    '../../utils/schedule': { formatShanghaiTime: (v) => v },
    '../../utils/api': {
      get: async (u) => (u.includes('partner')
        ? { items: [{ id: 2, title: '搭档愿望', points_cost: 50, price_cny: 5 }] }
        : { balance: 100, items: [{ id: 1, title: '桂花茶', emoji: '🍵', points_cost: 80, price_cny: 8, redeemable: true }], redemptions: [] }),
      post: async (u, b) => { wishOps.push({ u, b }); return { ok: true }; },
    },
  });
  await wish.load();
  assert.match(readMp('pages/wish/wish.wxml'), /<lizi-float wx:if="{{!swipeId}}"/);
  const swipe = x => ({ touches: [{ clientX: x, clientY: 30 }], currentTarget: { dataset: { id: wish.data.items[0].id } } });
  wish.swipeStart(swipe(230));
  wish.swipeMove(swipe(66));
  wish.swipeEnd();
  assert.equal(wish.data.swipeId, 1);
  assert.equal(wish.data.swipeOffset, -148);
  wish.swipeStart(swipe(60));
  wish.swipeMove(swipe(220));
  wish.swipeEnd();
  assert.equal(wish.data.swipeId, null);
  // In Lixing the dock belongs to the host page, outside the wish component.
  const host = loadPage('pages/lixing/lixing.js', {
    '../../utils/auth': { getToken: () => 'test' },
    '../../utils/tabbar': { sync() {} },
  });
  const tab = sub => host.tab({ currentTarget: { dataset: { sub } } });
  let panel;
  vm.runInNewContext(readMp('components/wish-panel/index.js'), {
    Component: spec => { panel = spec; },
    require: () => () => wish,
  });
  panel.triggerEvent = (name, detail) => {
    assert.equal(name, 'swipechange');
    host.onWishSwipe({ detail });
  };
  const swipeId = id => panel.observers.swipeId.call(panel, id);
  const tpl = readMp('pages/lixing/lixing.wxml');
  assert.match(tpl, /<wish-panel [^>]*bind:swipechange="onWishSwipe"/);
  assert.match(tpl, /<lizi-float wx:if="{{!wishSwiping}}"/);
  host.onShow();
  tab('wish');
  swipeId(3);
  tab('wish');
  assert.equal(host.data.wishSwiping, true);
  swipeId(null);
  assert.equal(host.data.wishSwiping, false);
  swipeId(3);
  tab('groups');
  assert.equal(host.data.wishSwiping, false);
  wish.openForm();
  wish.onField({ currentTarget: { dataset: { field: 'title' } }, detail: { value: '手账本' } });
  wish.onField({ currentTarget: { dataset: { field: 'price_cny' } }, detail: { value: '25' } });
  await wish.save();
  assert.equal(wishOps[0].u, '/api/wish');
  await wish.switchView({ currentTarget: { dataset: { view: 'partner' } } });
  assert.equal(wish.data.view, 'partner');

  // 7d. journey: step click & zoom toggle
  const jr = loadPage('pages/journey/journey.js', {
    '../../utils/api': {
      get: async () => ({
        today: '2026-12-25',
        days: [
          { day: '2026-12-24', checks: 1, minutes: 20, points: 12, title: '阅读' },
          { day: '2026-12-25', checks: 1, minutes: 30, points: 18, title: '运动' },
        ],
      }),
    },
    '../../utils/auth': { getToken: () => 't1' },
    '../../utils/journey-art': require('../miniprogram/utils/journey-art'),
    '../../utils/journey-trip': require('../miniprogram/utils/journey-trip'),
  });
  await jr.load();
  assert.equal(jr.data.current, 1);
  jr.step({ currentTarget: { dataset: { step: '-1' } } });
  assert.equal(jr.data.current, 0);
  jr.toggleZoom();
  assert.equal(jr.data.zoomed, true);

  // 7e. partner: drawer toggle click
  const pt = loadPage('pages/partner/partner.js', {
    '../../utils/auth': { getToken: () => 't1' },
    '../../utils/status-data': require('../miniprogram/utils/status-data'),
    '../../utils/api': {
      get: async (u) => {
        if (u === '/api/pair/status') return { paired: true };
        if (u === '/api/partner') return { partner: { id: 2, username: '搭档甲' }, partnerStats: { currentStreak: 1, monthPoints: 20 }, today: { checked: 1, expected: 1 }, goals: [], bigGoals: [], recentRedemptions: [] };
        if (u === '/api/verifications/pending') return { verifications: [] };
        return {};
      },
    },
  });
  await pt.load();
  pt.toggleAllDrawers();
  assert.equal(pt.data.allExpanded, true);
  pt.toggleAllDrawers();
  assert.equal(pt.data.allExpanded, false);

  console.log('PASS forms-dock-layout: 320/390/411 expanded & collapsed dock clearance, safe-area, zero horizontal overflow, tasks 3-input vertical height, wish/partner margins, goals qbtn, goal-detail 20/27 cells, journey stop count and click flows');
})().catch((e) => { console.error(e); process.exitCode = 1; });
