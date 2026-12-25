const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const kv = require('../miniprogram/utils/keyboard-viewport');

// 1. Pure viewport & safe-area calculations
assert.equal(kv.readSafeBottom({ screenHeight: 915, safeArea: { bottom: 891 } }), 24);
assert.equal(kv.readSafeBottom({ screenHeight: 844, safeArea: { bottom: 810 } }), 34);

// Closed keyboard with Android 17 edge-to-edge bottom safe area
const closed = kv.computeViewportState({
  rawKeyboardHeight: 0,
  windowHeight: 891,
  baselineWindowHeight: 891,
  safeBottom: 24,
  visual: null,
});
assert.equal(closed.keyboardOpen, false);
assert.equal(closed.keyboardInset, 0);
assert.equal(closed.composerStyle, 'padding-bottom:32px;');

// Gboard + suggestion bar opens in WeChat without shrinking windowHeight
const gboard = kv.computeViewportState({
  rawKeyboardHeight: 342,
  windowHeight: 891,
  baselineWindowHeight: 891,
  safeBottom: 24,
  visual: null,
});
assert.equal(gboard.keyboardOpen, true);
assert.equal(gboard.keyboardInset, 342);
assert.equal(gboard.viewportStyle, 'padding-bottom:342px');
assert.equal(gboard.composerStyle, 'padding-bottom:8px;');

// A candidate strip can add roughly 12px after the keyboard event. Prefer the
// measured visualViewport inset when it exceeds raw keyboard height.
const gboardCandidate = kv.computeViewportState({
  rawKeyboardHeight: 292,
  windowHeight: 915,
  baselineWindowHeight: 915,
  safeBottom: 34,
  visual: { height: 611, offsetTop: 0, innerHeight: 915, bottomInset: 304 },
});
assert.equal(gboardCandidate.keyboardOpen, true);
assert.equal(gboardCandidate.keyboardInset, 304);
assert.equal(gboardCandidate.viewportStyle, 'height:611px');
assert.equal(gboardCandidate.composerStyle, 'padding-bottom:8px;');

// Android IME shrinks windowHeight itself -> avoid double offset
const shrunk = kv.computeViewportState({
  rawKeyboardHeight: 342,
  windowHeight: 549,
  baselineWindowHeight: 891,
  safeBottom: 24,
  visual: null,
});
assert.equal(shrunk.keyboardOpen, true);
assert.equal(shrunk.keyboardInset, 0);

// Chromium / Android 17 visualViewport shrinks when Gboard + suggestion strip appears
const vvOpen = kv.computeViewportState({
  rawKeyboardHeight: 0,
  windowHeight: 915,
  baselineWindowHeight: 915,
  safeBottom: 24,
  visual: { height: 556, offsetTop: 0, innerHeight: 915, bottomInset: 359 },
});
assert.equal(vvOpen.keyboardOpen, true);
assert.equal(vvOpen.keyboardInset, 359);
assert.equal(vvOpen.viewportStyle, 'height:556px');
assert.equal(vvOpen.panelBottom, 359);
assert.equal(vvOpen.panelMaxHeight, '540px');

// 2. Chat page lifecycle + dynamic Gboard suggestion bar height changes + visualViewport
let kbHandler = null;
let winHandler = null;
let kbOff = false;
let winOff = false;
let vvResize = null;
let vvScroll = null;
let vvRemoved = 0;

const fakeVv = {
  height: 915,
  offsetTop: 0,
  addEventListener(ev, fn) { if (ev === 'resize') vvResize = fn; if (ev === 'scroll') vvScroll = fn; },
  removeEventListener() { vvRemoved++; },
};

let chatPage;
const sandbox = {
  Page: p => { chatPage = p; },
  require: n => ({
    '../../utils/api': { get: async () => ({ partner: { id: 2, username: 'B' }, messages: [] }), post: async () => ({}) },
    '../../utils/auth': { getToken: () => 't1' },
    '../../utils/page': { signedIn: () => true },
    '../../utils/schedule': { formatShanghaiTime: x => x },
    '../../utils/keyboard-viewport': vm.runInNewContext(
      fs.readFileSync(require.resolve('../miniprogram/utils/keyboard-viewport.js'), 'utf8'),
      {
        module: { exports: {} },
        wx: {
          getWindowInfo: () => ({ windowWidth: 412, windowHeight: 915, screenHeight: 915, safeArea: { bottom: 891 } }),
          onKeyboardHeightChange: fn => { kbHandler = fn; },
          offKeyboardHeightChange: () => { kbOff = true; },
          onWindowResize: fn => { winHandler = fn; },
          offWindowResize: () => { winOff = true; },
        },
        globalThis: { innerHeight: 915, visualViewport: fakeVv },
      }
    ),
  }[n]),
  wx: {},
  Date,
  Promise,
};

vm.runInNewContext(fs.readFileSync(require.resolve('../miniprogram/pages/chat/chat.js'), 'utf8'), sandbox);
chatPage.setData = u => Object.assign(chatPage.data, u);
chatPage.onShow();
assert.equal(chatPage.data.safeBottom, 24);
assert.equal(chatPage.data.keyboardOpen, false);

// Gboard opens at 292px, then suggestion strip expands to 348px
kbHandler({ height: 292 });
assert.equal(chatPage.data.keyboardInset, 292);
assert.equal(chatPage.data.keyboardOpen, true);
assert.equal(chatPage.data.anchor, 'chat-bottom');
kbHandler({ height: 348 });
assert.equal(chatPage.data.keyboardInset, 348);

// visualViewport shrinks further (e.g. Android 17 Chrome Gboard suggestion strip)
fakeVv.height = 540;
vvResize();
assert.equal(chatPage.data.viewportStyle, 'height:540px');
assert.equal(chatPage.data.keyboardInset, 375);

// Closing keyboard restores layout & safe area
fakeVv.height = 915;
vvResize();
chatPage.onInputBlur();
assert.equal(chatPage.data.keyboardOpen, false);
assert.equal(chatPage.data.keyboardInset, 0);
assert.equal(chatPage.data.composerStyle, 'padding-bottom:32px;');

// Unload detaches all listeners cleanly
chatPage.onUnload();
assert.equal(kbOff, true);
assert.equal(winOff, true);
assert.equal(vvRemoved, 2);

// 3. Template assertions for chat & lizi-chat / lizi-float
const chatWxml = fs.readFileSync(require.resolve('../miniprogram/pages/chat/chat.wxml'), 'utf8');
const liziChatWxml = fs.readFileSync(require.resolve('../miniprogram/components/lizi-chat/index.wxml'), 'utf8');
const liziFloatWxml = fs.readFileSync(require.resolve('../miniprogram/components/lizi-float/index.wxml'), 'utf8');
assert.match(chatWxml, /adjust-position="\{\{false\}\}"/);
assert.match(chatWxml, /bindkeyboardheightchange="onKeyboardHeightChange"/);
assert.match(liziChatWxml, /adjust-position="\{\{false\}\}"/);
assert.match(liziChatWxml, /bindkeyboardheightchange="onKeyboardHeightChange"/);
assert.match(liziFloatWxml, /bind:keyboardchange="onChatKeyboard"/);

// 4. attached precedes the first page show. Later returns reuse the same instance.
const liziCss = fs.readFileSync(require.resolve('../miniprogram/components/lizi-chat/index.wxss'), 'utf8');
assert.match(liziCss, /\.composer\{[^}]*padding-bottom:calc\(8px \+ env\(safe-area-inset-bottom\)\)/);
// The standalone page must not add its top gap outside the translated viewport.
const pageCss = fs.readFileSync(require.resolve('../miniprogram/pages/lizi/lizi.wxss'), 'utf8');
assert.match(pageCss, /page\{[^}]*padding:0 12px;/);
assert.match(liziChatWxml, /class="chat-body \{\{embedded \? '' : 'standalone'\}\}" style="\{\{viewportStyle\}\}"/);
assert.match(liziCss, /\.chat-body\{[^}]*box-sizing:border-box/);
assert.match(liziCss, /\.chat-body\.standalone\{padding-top:12px\}/);
const shifted = vm.runInNewContext(fs.readFileSync(require.resolve('../miniprogram/utils/keyboard-viewport.js'), 'utf8'), {
  module: { exports: {} }, innerHeight: 810, visualViewport: { height: 497.9, offsetTop: 230.86 },
});
const visual = shifted.readVisualViewport();
const translated = shifted.computeViewportState({ visual });
assert.equal(translated.keyboardInset, 81);
assert.equal(translated.viewportStyle, 'height:498px;transform:translateY(231px)');
assert.equal(translated.composerStyle, 'padding-bottom:8px;');

const keyboard = new Set(), resize = new Set();
const tracker = vm.runInNewContext(fs.readFileSync(require.resolve('../miniprogram/utils/keyboard-viewport.js'), 'utf8'), {
  module: { exports: {} },
  wx: {
    getWindowInfo: () => ({ windowWidth: 390, windowHeight: 753, screenHeight: 844, safeArea: { bottom: 810 } }),
    onKeyboardHeightChange: fn => keyboard.add(fn),
    offKeyboardHeightChange: fn => assert.ok(keyboard.delete(fn)),
    onWindowResize: fn => resize.add(fn),
    offWindowResize: fn => assert.ok(resize.delete(fn)),
  },
});
let lizi;
vm.runInNewContext(fs.readFileSync(require.resolve('../miniprogram/components/lizi-chat/index.js'), 'utf8'), {
  Component: definition => { lizi = definition; },
  require: name => ({
    '../../utils/lizi-controller': () => ({ data: {}, onShow() {}, onUnload() {} }),
    '../../utils/keyboard-viewport': tracker,
  }[name]),
});
for (const embedded of [false, true]) {
  const chat = {
    ...lizi.methods, data: { ...lizi.data, embedded },
    setData(patch) { Object.assign(this.data, patch); },
    triggerEvent(name, state) { this.panelBottom = state.panelBottom; },
  };
  const checkClosed = () => {
    assert.equal(keyboard.size, 1);
    assert.equal(resize.size, 1);
    assert.equal(chat.data.keyboardInset, 0);
    assert.equal(chat.data.keyboardOpen, false);
    assert.equal(chat.data.viewportStyle, '');
    assert.equal(chat.data.composerStyle, embedded ? 'padding-bottom:6px;' : 'padding-bottom:42px;');
    assert.equal(chat.panelBottom, 0);
  };
  lizi.lifetimes.attached.call(chat);
  checkClosed();
  lizi.pageLifetimes.show.call(chat);
  checkClosed();
  for (const height of [292, 348, 320]) {
    const [notify] = keyboard;
    notify({ height });
    assert.equal(chat.data.keyboardInset, height);
    chat.onKeyboardHeightChange({ detail: { height } });
    lizi.pageLifetimes.show.call(chat);
    assert.equal(keyboard.size, 1);
    assert.equal(chat.data.keyboardInset, height);
    assert.equal(chat.data.keyboardOpen, true);
    assert.equal(chat.data.viewportStyle, embedded ? '' : 'padding-bottom:' + height + 'px');
    assert.equal(chat.data.composerStyle, 'padding-bottom:8px;');
    assert.equal(chat.panelBottom, height);
    lizi.pageLifetimes.hide.call(chat);
    assert.equal(keyboard.size + resize.size, 0);
    assert.equal(chat.data.viewportStyle, '');
    assert.equal(chat.data.composerStyle, '');
    assert.equal(chat.panelBottom, 0);
    lizi.pageLifetimes.show.call(chat);
    notify({ height: 280 }); // A late callback from the previous tracker must be inert.
    checkClosed();
  }
  chat.onInputFocus({ detail: { height: 280 } });
  assert.equal(chat.data.keyboardInset, 280);
  chat.onInputBlur();
  checkClosed();
  lizi.lifetimes.detached.call(chat);
  assert.equal(keyboard.size + resize.size, 0);
}
console.log('PASS chat & lizi viewport, safe area, 292/348/320px returns, embedded panel and listener cleanup');
