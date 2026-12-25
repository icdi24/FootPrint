// Targeted offline regression for schedule/orchard-banner/lizi-float overlays
// and Lixing embedded groups-panel isolation, dock clearance and role chip styles.
// Uses local synthetic fixtures only; does not touch network, DB, DevTools or emulators.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const mpRoot = path.resolve(__dirname, '../miniprogram');
const readMp = rel => fs.readFileSync(path.join(mpRoot, rel), 'utf8');

function cssSpecificity(selector) {
  let clean = selector.trim();
  let ids = 0, classes = 0, tags = 0;
  // Expand :not(...) arguments since :not itself has 0 specificity
  clean = clean.replace(/:not\(([^)]+)\)/g, (_, inner) => ' ' + inner + ' ');
  // Strip pseudo-elements before pseudo-classes
  clean = clean.replace(/::[a-zA-Z0-9_-]+/g, () => { tags++; return ''; });
  clean = clean.replace(/:(?:after|before|first-line|first-letter)\b/g, () => { tags++; return ''; });
  // Attribute selectors
  clean = clean.replace(/\[[^\]]+\]/g, () => { classes++; return ''; });
  // ID selectors
  clean = clean.replace(/#[a-zA-Z0-9_-]+/g, () => { ids++; return ''; });
  // Class selectors and pseudo-classes
  clean = clean.replace(/\.[a-zA-Z0-9_-]+/g, () => { classes++; return ''; });
  clean = clean.replace(/:[a-zA-Z0-9_-]+(?:\([^)]*\))?/g, () => { classes++; return ''; });
  // Remaining tag names
  for (const tok of clean.split(/[\s>+~]+/).filter(Boolean)) {
    if (tok !== '*') tags++;
  }
  return [ids, classes, tags];
}

function cmpSpec(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

// ---------------------------------------------------------------------------
// 1. Integrated schedule + lizi-float + orchard-banner lifecycle (292/300/320)
// ---------------------------------------------------------------------------
(async () => {
  const { paintOrchard } = require('../miniprogram/utils/orchard-art');
  const kv = require('../miniprogram/utils/keyboard-viewport');

  // Load schedule page
  let scheduleDef;
  let token = 'synthetic-token';
  const scheduleTimers = [];
  const authMock = { getToken: () => token };
  vm.runInNewContext(readMp('pages/schedule/schedule.js'), {
    Page: d => { scheduleDef = d; },
    require: name => ({
      '../../utils/tabbar': { sync() {} },
      '../../utils/api': {
        get: async () => ({
          blocks: [
            { id: 1, title: '阅读', startMin: 540, durationMin: 30, done: false, revision: 1, sourceType: 'daily' },
            { id: 2, title: '散步', startMin: 660, durationMin: 30, done: true, revision: 1, sourceType: 'todo' },
          ],
          pool: [],
        }),
      },
      '../../utils/auth': authMock,
      '../../utils/page': { confirm: async () => true },
      '../../utils/schedule': { today: () => '2026-12-25', time: m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, canUndo: () => false, TAP_MS: 280 },
      '../../utils/timeline': require('../miniprogram/utils/timeline'),
      '../../utils/schedule-gestures': { repaintTimeline() {}, cancelDrag() {} },
    }[name]),
    wx: { navigateTo() {} },
    Date,
    Promise,
    setTimeout: fn => { scheduleTimers.push(fn); return scheduleTimers.length; },
    clearTimeout() {},
  });
  scheduleDef.data = JSON.parse(JSON.stringify(scheduleDef.data));
  scheduleDef.setData = function (patch) { Object.assign(this.data, patch); };

  // Load lizi-float component
  let floatDef;
  const storage = new Map();
  const overlayEvents = [];
  vm.runInNewContext(readMp('components/lizi-float/index.js'), {
    Component: d => { floatDef = d; },
    require: () => authMock,
    wx: {
      getWindowInfo: () => ({ windowWidth: 390, windowHeight: 753, screenHeight: 844, safeArea: { bottom: 810 } }),
      getStorageSync: k => storage.get(k),
      setStorageSync: (k, v) => storage.set(k, v),
      removeStorageSync: k => storage.delete(k),
      navigateTo() {},
    },
    Date,
  });
  const floatInst = {
    data: JSON.parse(JSON.stringify(floatDef.data)),
    ...floatDef.methods,
    setData(patch) { Object.assign(this.data, patch); },
    triggerEvent(name, detail) {
      if (name === 'overlaychange') {
        overlayEvents.push(detail);
        scheduleDef.onLiziOverlay({ detail });
        syncOrchardSuspended();
      }
    },
  };

  // Load orchard-banner component with retry + snapshot simulation
  let orchardDef;
  let orchardTimers = [], tid = 0, nextTicks = [];
  let canvasNodeAvailable = true;
  let paintCalls = [];
  let snapshotCounter = 0;
  vm.runInNewContext(readMp('components/orchard-banner/index.js'), {
    Component: d => { orchardDef = d; },
    require: n => ({ '../../utils/orchard-art': { paintOrchard: (ctx, w, h, done, total, p) => { paintCalls.push({ w, h, done, total, p }); paintOrchard(ctx, w, h, done, total, p); } } }[n]),
    wx: {
      nextTick: fn => { nextTicks.push(fn); },
      createSelectorQuery: () => ({
        in() { return this; },
        select(sel) { assert.equal(sel, '#orchard-cv'); return this; },
        fields() { return this; },
        exec(cb) {
          if (!canvasNodeAvailable) { cb([null]); return; }
          const ctx = { fillStyle: '', fillRect() {} };
          cb([{
            width: 366,
            node: {
              width: 0,
              height: 0,
              getContext: () => ctx,
              toDataURL: () => `data:image/png;base64,SYNTHETIC_${++snapshotCounter}`,
            },
          }]);
        },
      }),
    },
    setTimeout: (fn, ms) => { const id = ++tid; orchardTimers.push({ id, fn, ms }); return id; },
    clearTimeout: id => { orchardTimers = orchardTimers.filter(t => t.id !== id); },
  });

  const orchardInst = {
    data: { done: 1, total: 2, pending: 1, dateLabel: '12月25日 周五', interactive: true, suspended: false, full: false, snapshot: '' },
    ...orchardDef.methods,
    setData(patch) { Object.assign(this.data, patch); },
    triggerEvent(name) { this.lastEvent = name; },
  };

  function isOverlayActive() {
    return !!(scheduleDef.data.liziOverlay || scheduleDef.data.editor || scheduleDef.data.plannerOpen || scheduleDef.data.showReminders);
  }
  function syncOrchardSuspended() {
    const next = isOverlayActive();
    orchardInst.data.suspended = next;
    orchardDef.observers.suspended.call(orchardInst, next);
  }
  function flushNextTicks() {
    while (nextTicks.length) nextTicks.shift()();
  }
  function flushOrchardTimers() {
    while (orchardTimers.length) orchardTimers.shift().fn();
  }

  // Initial mount
  scheduleDef.onShow();
  await new Promise(r => setImmediate(r));
  assert.equal(scheduleDef.data.liziOverlay, false);
  assert.equal(isOverlayActive(), false, 'scroll unlocked on initial show');

  floatDef.lifetimes.attached.call(floatInst);
  orchardDef.lifetimes.attached.call(orchardInst);
  orchardDef.lifetimes.ready.call(orchardInst);
  assert.ok(orchardInst.ctx, 'initial canvas context bound');
  assert.equal(orchardInst.data.suspended, false);
  assert.equal(paintCalls.length, 1);

  // Open Lizi float panel -> canvas suspends, snapshot captured, scroll locked
  floatInst.open();
  assert.equal(floatInst.data.chatOpen, true);
  assert.equal(scheduleDef.data.liziOverlay, true);
  assert.equal(isOverlayActive(), true, 'scroll locked while float panel open');
  assert.equal(orchardInst.data.suspended, true, 'native canvas unmounted while float open');
  assert.equal(orchardInst.ctx, null, 'live canvas context released while suspended');
  assert.match(orchardInst.data.snapshot, /^data:image\/png;base64,SYNTHETIC_/);

  // Keyboard heights 300 -> 0 -> 320 -> 292 (computed via keyboard-viewport, no hardcoded displacement)
  for (const h of [300, 0, 320, 292]) {
    const state = kv.computeViewportState({
      rawKeyboardHeight: h,
      windowHeight: 753,
      baselineWindowHeight: 753,
      safeBottom: 34,
      visual: null,
    });
    floatInst.onChatKeyboard({ detail: state });
    assert.equal(floatInst.data.panelBottom, h);
    assert.equal(floatInst.data.keyboardOpen, h > 0);
    assert.equal(floatInst.data.panelMaxHeight, h > 0 ? `calc(100vh - ${h + 16}px)` : 'calc(100vh - 16px)');
    assert.equal(orchardInst.data.suspended, true, `canvas remains suspended at kb=${h}px`);
    assert.equal(orchardInst.ctx, null, `no live native canvas bleed at kb=${h}px`);
  }

  // Update harvest stats while suspended -> no crash, repaints latest state on restore
  orchardInst.data.done = 2;
  orchardInst.data.pending = 0;
  orchardDef.observers['done, total'].call(orchardInst, 2, 2);
  assert.equal(orchardInst.data.full, true);
  assert.equal(orchardTimers.length, 0, 'no drop animation timers scheduled while suspended');

  // Close float panel while simulating 1-tick delayed <canvas> remount -> retry recovers cleanly
  canvasNodeAvailable = false;
  floatInst.closeChat();
  assert.equal(floatInst.data.chatOpen, false);
  assert.equal(floatInst.data.panelBottom, 0);
  assert.equal(floatInst.data.panelMaxHeight, 'calc(100vh - 16px)');
  assert.equal(floatInst.data.keyboardOpen, false);
  assert.equal(scheduleDef.data.liziOverlay, false, 'schedule unlocks scroll on close');
  assert.equal(orchardInst.data.suspended, false);
  flushNextTicks();
  assert.equal(orchardInst.ctx, null);
  assert.equal(orchardTimers.length, 1, 'schedules retry when canvas node mounts asynchronously');
  canvasNodeAvailable = true;
  flushOrchardTimers();
  assert.ok(orchardInst.ctx, 'canvas restored after retry');
  assert.equal(orchardInst.data.snapshot, '', 'snapshot cleared after live canvas repaints');
  assert.equal(paintCalls.at(-1).done, 2, 'repainted with latest done count');
  assert.equal(paintCalls.at(-1).total, 2, 'repainted with latest total count');

  // Reopen with keyboard 320 -> navigate away (hide) -> return (show) -> canvas & scroll restored
  floatInst.open();
  floatInst.onChatKeyboard({ detail: kv.computeViewportState({ rawKeyboardHeight: 320, windowHeight: 753, baselineWindowHeight: 753, safeBottom: 34 }) });
  assert.equal(floatInst.data.panelBottom, 320);
  assert.equal(orchardInst.ctx, null);

  orchardDef.pageLifetimes.hide.call(orchardInst);
  floatDef.pageLifetimes.hide.call(floatInst);
  scheduleDef.onHide();
  syncOrchardSuspended();
  assert.equal(floatInst.data.chatOpen, false);
  assert.equal(floatInst.data.panelBottom, 0);
  assert.equal(floatInst.data.panelMaxHeight, 'calc(100vh - 16px)');
  assert.equal(floatInst.data.keyboardOpen, false);
  assert.equal(scheduleDef.data.liziOverlay, false);
  assert.equal(nextTicks.length, 0, 'does not query canvas while page is hidden');

  // Return to schedule page
  scheduleDef.onShow();
  floatDef.pageLifetimes.show.call(floatInst);
  orchardDef.pageLifetimes.show.call(orchardInst);
  flushNextTicks();
  assert.equal(scheduleDef.data.liziOverlay, false, 'scroll remains unlocked on return');
  assert.ok(orchardInst.ctx, 'canvas re-bound on page return');
  assert.equal(orchardInst.data.snapshot, '');

  // Reopen again after return and test keyboard 292
  floatInst.open();
  floatInst.onChatKeyboard({ detail: kv.computeViewportState({ rawKeyboardHeight: 292, windowHeight: 753, baselineWindowHeight: 753, safeBottom: 34 }) });
  assert.equal(floatInst.data.panelBottom, 292);
  assert.equal(orchardInst.data.suspended, true);
  assert.equal(orchardInst.ctx, null);
  floatInst.closeChat();
  flushNextTicks();
  assert.ok(orchardInst.ctx, 'canvas restored after second open/close cycle');

  // Guest gate also locks/unlocks scroll cleanly
  token = '';
  floatInst.open();
  assert.equal(floatInst.data.guestGate, true);
  assert.equal(scheduleDef.data.liziOverlay, true);
  floatInst.closeGate();
  assert.equal(floatInst.data.guestGate, false);
  assert.equal(scheduleDef.data.liziOverlay, false);

  // Clean detach
  orchardDef.lifetimes.detached.call(orchardInst);
  floatDef.lifetimes.detached.call(floatInst);
  assert.equal(orchardTimers.length, 0);

  // -------------------------------------------------------------------------
  // 2. Templates & styles: no canvas bleed, panel-foot non-overlap, scoped button
  // -------------------------------------------------------------------------
  const schedWxml = readMp('pages/schedule/schedule.wxml');
  const schedWxss = readMp('pages/schedule/schedule.wxss');
  const orchardWxml = readMp('components/orchard-banner/index.wxml');
  const orchardWxss = readMp('components/orchard-banner/index.wxss');
  const floatWxml = readMp('components/lizi-float/index.wxml');
  const floatWxss = readMp('components/lizi-float/index.wxss');

  assert.match(schedWxml.split('\n')[0], /liziOverlay/, 'page-meta locks/restores scroll for liziOverlay');
  assert.ok(!schedWxml.split('\n')[0].includes('dragging'), 'page-meta stays unlocked for drag auto-scroll');
  assert.match(schedWxml, /<orchard-banner[^>]*suspended="\{\{!!\(liziOverlay \|\| editor \|\| plannerOpen \|\| showReminders\)\}\}"/);
  assert.match(schedWxml, /<lizi-float\s+bind:overlaychange="onLiziOverlay"\s*\/>/);
  assert.match(orchardWxml, /<canvas\s+wx:if="\{\{!suspended\}\}"\s+type="2d"\s+id="orchard-cv"/);
  assert.match(orchardWxml, /<image\s+wx:elif="\{\{snapshot\}\}"\s+src="\{\{snapshot\}\}"\s+class="hv-snapshot"/);
  assert.match(orchardWxss, /\.hv-snapshot\{[^}]*image-rendering:pixelated/);

  // No bare `button{` selector in schedule.wxss leaking into sibling <lizi-float>
  assert.doesNotMatch(schedWxss, /(?:^|[\r\n}])button(?::after|\.primary|:active)?\{/, 'schedule.wxss button rules must be scoped inside .page');
  assert.match(schedWxss, /\.page button\{/);

  // panel-foot uses native 12px FootprintPixel grid with positive local letter-spacing
  // and 2 semantic lines so dense CJK glyphs (划/都/能/聊, 发送, 换行) never glue together
  // under 1px DirectWrite stem bleed, while keeping Enter & Shift+Enter readable on 320/390/411
  // without clipping or compressing the composer/safe-area.
  assert.match(
    floatWxml,
    /<view wx:if="\{\{!keyboardOpen\}\}" class="panel-foot"><view class="panel-foot-line">目标 \/ 进展 \/ 计划都能聊<\/view><view class="panel-foot-line"><text class="panel-foot-key">Enter<\/text> 发送，<text class="panel-foot-key">Shift\+Enter<\/text> 换行<\/view><\/view>/
  );
  const footRule = floatWxss.match(/\.panel-foot\{([^}]+)\}/);
  assert.ok(footRule, 'panel-foot rule exists');
  const footKeyRule = floatWxss.match(/\.panel-foot-key\{([^}]+)\}/);
  assert.ok(footKeyRule, 'panel-foot-key rule exists');
  const footFontSize = Number((footRule[1].match(/font-size:(\d+)px/) || [])[1]);
  const footLineHeight = Number((footRule[1].match(/line-height:(\d+)px/) || [])[1]);
  const footCjkLs = Number((footRule[1].match(/letter-spacing:(\d+(?:\.\d+)?)px/) || [])[1]);
  const footKeyLs = Number((footKeyRule[1].match(/letter-spacing:(\d+(?:\.\d+)?)px/) || [])[1]);
  const footGap = Number((footRule[1].match(/gap:(\d+)px/) || [])[1]);
  assert.ok(footFontSize >= 12, `panel-foot font-size (${footFontSize}px) must match native >=12px pixel font grid`);
  assert.ok(footLineHeight >= footFontSize + 4, `panel-foot line-height (${footLineHeight}px) must prevent multi-line vertical overlap`);
  // FootprintPixel full-width CJK glyphs occupy 1100/1200 UPM (1px sidebearing at 12px);
  // >=2px letter-spacing ensures >=3px total gap (>=2px clear space after 1px DirectWrite bleed).
  assert.ok(footCjkLs >= 2, `panel-foot CJK letter-spacing (${footCjkLs}px) must be >= 2px to prevent 划都能聊 glyph fusion`);
  assert.ok(footKeyLs >= 1, `panel-foot keycap letter-spacing (${footKeyLs}px) must be >= 1px for Enter/Shift+Enter legibility`);
  assert.match(footRule[1], /flex:none/);
  assert.match(footRule[1], /env\(safe-area-inset-bottom\)/);
  assert.match(footRule[1], /white-space:normal/);
  assert.match(footRule[1], /word-break:break-word/);

  // Exact FootprintPixel advance widths at 12px: CJK/fullwidth = 12px, ASCII/space = 6px
  const measureLineWidth = (segments) => {
    let total = 0;
    for (const [text, ls] of segments) {
      for (const ch of text) {
        total += (ch.charCodeAt(0) > 127 ? footFontSize : footFontSize / 2) + ls;
      }
    }
    return total;
  };
  const topicLineW = measureLineWidth([['目标 / 进展 / 计划都能聊', footCjkLs]]);
  const keysLineW = measureLineWidth([
    ['Enter', footKeyLs],
    [' 发送，', footCjkLs],
    ['Shift+Enter', footKeyLs],
    [' 换行', footCjkLs],
  ]);
  const footBaseH = 2 + 5 + footLineHeight * 2 + footGap + 6; // border + padTop + 2 lines + gap + padBottom
  for (const vp of [
    { vw: 320, vh: 568, safeBottom: 0 },
    { vw: 320, vh: 568, safeBottom: 34 },
    { vw: 390, vh: 753, safeBottom: 34 },
    { vw: 411, vh: 800, safeBottom: 24 },
  ]) {
    const innerW = vp.vw - 20; // 10px left/right padding
    assert.ok(topicLineW <= innerW, `vw=${vp.vw}: topic line (${topicLineW}px) fits inside ${innerW}px without wrap/clip`);
    assert.ok(keysLineW <= innerW, `vw=${vp.vw}: keys line (${keysLineW}px) fits inside ${innerW}px without breaking Enter/Shift+Enter`);
    const panelH = Math.min(Math.round(vp.vh * 0.72), 560);
    const panelHeadH = 43;
    const footH = footBaseH + vp.safeBottom;
    const hostH = panelH - panelHeadH - footH;
    // host padding (12px) + toolbar (72px) + composer (62px) = 146px; history must keep >= 120px
    assert.ok(hostH - 146 >= 120, `vw=${vp.vw}/vh=${vp.vh}/safe=${vp.safeBottom}: panel-foot (${footH}px) must not crowd composer/history (host=${hostH}px)`);
  }

  // -------------------------------------------------------------------------
  // 3. Embedded groups-panel: isolation, selector specificity, role chip, 320/390/411 dock geometry
  // -------------------------------------------------------------------------
  const gpJs = readMp('components/groups-panel/index.js');
  const gpWxml = readMp('components/groups-panel/index.wxml');
  const gpWxss = readMp('components/groups-panel/index.wxss');
  const lixingWxml = readMp('pages/lixing/lixing.wxml');
  const paperWxss = readMp('assets/mobile-paper.wxss');

  // Explicit isolated component prevents lixing.wxss .page padding & app.wxss rounded .card leakage
  assert.match(gpJs, /styleIsolation\s*:\s*['"]isolated['"]/, 'groups-panel declares explicit isolated styleIsolation');
  // Lizi float stays present on Lixing
  assert.match(lixingWxml, /<lizi-float\b/, 'Lixing retains lizi-float');

  // Leaking host selector from mobile-paper.wxss imported by pages/lixing/lixing.wxss
  assert.match(paperWxss, /button:not\(\[size='mini'\]\)/);
  const hostButtonSpec = cssSpecificity("wx-button:not([size='mini'])");
  assert.deepEqual(hostButtonSpec, [0, 1, 1]);

  // Embedded groups-panel must override create-group & join-code width using pure-class selector
  // with strictly higher specificity than wx-button:not([size='mini']) (0,1,1)
  const actionRule = gpWxss.match(/(\.page\s+\.create-group\s*,\s*\.page\s+\.join-code)\{([^}]+)\}/);
  assert.ok(actionRule, 'groups-panel must define pure-class .page .create-group,.page .join-code rule');
  for (const sel of actionRule[1].split(',')) {
    const spec = cssSpecificity(sel);
    assert.equal(spec[2], 0, `${sel} uses no tag selector`);
    assert.ok(cmpSpec(spec, hostButtonSpec) > 0, `${sel} specificity ${spec} must beat host ${hostButtonSpec}`);
  }
  const gutterMatch = actionRule[2].match(/width:calc\(100% - (\d+)px\)/);
  assert.ok(gutterMatch, 'action rule constrains width to calc(100% - gutter)');
  const gutter = Number(gutterMatch[1]);
  assert.equal(gutter, 58);
  assert.match(actionRule[2], /max-width:calc\(100% - 58px\)/);
  assert.match(actionRule[2], /margin:8px 58px 8px 0/);
  assert.match(actionRule[2], /box-sizing:border-box/);

  // Row button/chip flex-shrink protection also strictly beats (0,1,1)
  const rowProtect = gpWxss.match(/(\.page\s+\.g-row>\.chip\s*,\s*\.page\s+\.g-row>button)\{([^}]+)\}/);
  assert.ok(rowProtect, 'groups-panel protects row chip/button from host button flex-shrink:1');
  assert.ok(cmpSpec(cssSpecificity('.page .g-row>wx-button'), hostButtonSpec) > 0);
  assert.match(rowProtect[2], /flex:0 0 auto/);
  assert.match(rowProtect[2], /white-space:nowrap/);

  // Local .chip style restores green role badge under styleIsolation: 'isolated'
  const chipRule = gpWxss.match(/(?:^|[\r\n])\.chip\{([^}]+)\}/);
  assert.ok(chipRule, 'groups-panel defines local .chip badge style');
  assert.match(chipRule[1], /display:inline-block/);
  assert.match(chipRule[1], /background:#e2efda/i);
  assert.match(chipRule[1], /color:#2e6228/i);
  assert.match(chipRule[1], /border-radius:8rpx/);
  assert.match(chipRule[1], /padding:4rpx 14rpx/);
  assert.match(chipRule[1], /font-size:22rpx/);
  assert.match(gpWxml, /<text class="chip">\{\{item\.myRole==='owner'\?'组长':'成员'\}\}<\/text>/);

  // Long name wrapping preserved (Chinese + unbroken ASCII)
  assert.match(gpWxss, /\.title\{[^}]*flex:1 1 0[^}]*width:0[^}]*min-width:0[^}]*white-space:normal[^}]*overflow-wrap:anywhere[^}]*word-break:break-all/);
  assert.doesNotMatch(gpWxss, /\.title\{[^}]*text-overflow/);

  // Geometry checks at 320 / 390 / 411 for expanded (44px visible) and collapsed (12px visible) dock
  for (const vw of [320, 390, 411]) {
    const pagePadX = 12;
    const panelWidth = vw - pagePadX * 2; // inside lixing .page
    const actionBtnWidth = panelWidth - gutter;
    const actionBtnRight = pagePadX + actionBtnWidth;

    const cardInnerPadX = 2 + 12; // 2px border + 12px padding
    const rowContentRight = pagePadX + panelWidth - cardInnerPadX - gutter;
    const searchRowRight = pagePadX + panelWidth - gutter;

    const docks = [
      { state: 'expanded', left: vw - (58 - 14), width: 58 },
      { state: 'collapsed', left: vw - 12, width: 12 },
    ];
    for (const dock of docks) {
      const actionGap = dock.left - actionBtnRight;
      const rowGap = dock.left - rowContentRight;
      const searchGap = dock.left - searchRowRight;
      assert.ok(actionGap >= 26, `vw=${vw} ${dock.state}: create/join gap ${actionGap}px must be >= 26px (no 32x38 overlap)`);
      assert.ok(rowGap >= 40, `vw=${vw} ${dock.state}: role/apply gap ${rowGap}px must be >= 40px`);
      assert.ok(searchGap >= 26, `vw=${vw} ${dock.state}: search gap ${searchGap}px must be >= 26px`);
    }

    // Verify 390px matches standalone groups width (308px, gap +26 / +58)
    if (vw === 390) {
      assert.equal(actionBtnWidth, 308, 'at 390px embedded create/join buttons match standalone 308px width');
      assert.equal((390 - 44) - actionBtnRight, 26);
      assert.equal((390 - 12) - actionBtnRight, 58);
    }

    // Long title column stays readable on 320 / 390 / 411 even next to 72px '申请加入' button
    const cardInnerWidth = panelWidth - cardInnerPadX * 2;
    const titleColForApply = cardInnerWidth - gutter - 8 - 72;
    assert.ok(titleColForApply >= 120, `vw=${vw}: long-name title column (${titleColForApply}px) stays readable`);
  }

  console.log('PASS overlay-panel-fixes: schedule/orchard-banner/lizi-float 292/300/320 non-bleed + restore, panel-foot 12px non-overlap, embedded groups-panel isolation/specificity/chip/320-390-411 clearance');
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
