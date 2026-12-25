// Tracks keyboard height, visualViewport inset, and bottom safe area so chat
// composers stay visible above Gboard + suggestion strip and system gesture bars.
function getWindowInfoSafe() {
  try {
    if (typeof wx !== 'undefined' && typeof wx.getWindowInfo === 'function') {
      return wx.getWindowInfo() || {};
    }
    if (typeof wx !== 'undefined' && typeof wx.getSystemInfoSync === 'function') {
      return wx.getSystemInfoSync() || {};
    }
  } catch (_) {}
  return {};
}

function readSafeBottom(info) {
  if (!info || typeof info !== 'object') return 0;
  if (info.safeArea && Number.isFinite(info.safeArea.bottom)) {
    const refH = Number.isFinite(info.screenHeight) && info.screenHeight > 0
      ? info.screenHeight
      : (Number.isFinite(info.windowHeight) ? info.windowHeight : 0);
    if (refH > 0) return Math.max(0, Math.round(refH - info.safeArea.bottom));
  }
  return 0;
}

function readVisualViewport() {
  try {
    const g = typeof globalThis !== 'undefined' ? globalThis : null;
    const vv = g && g.visualViewport;
    if (!vv || !Number.isFinite(vv.height) || vv.height <= 0) return null;
    const innerH = Number.isFinite(g.innerHeight) && g.innerHeight > 0 ? g.innerHeight : vv.height;
    const offsetTop = Number.isFinite(vv.offsetTop) ? Math.max(0, vv.offsetTop) : 0;
    const bottomInset = Math.max(0, Math.round(innerH - (vv.height + offsetTop)));
    return {
      height: Math.round(vv.height),
      offsetTop: Math.round(offsetTop),
      innerHeight: Math.round(innerH),
      bottomInset,
    };
  } catch (_) {
    return null;
  }
}

function computeViewportState(opts) {
  const {
    rawKeyboardHeight = 0,
    windowHeight = 0,
    baselineWindowHeight = 0,
    safeBottom = 0,
    visual = null,
  } = opts || {};

  const wxKb = Math.max(0, Math.round(Number(rawKeyboardHeight) || 0));
  const winH = Math.max(0, Math.round(Number(windowHeight) || 0));
  const baseH = Math.max(winH, Math.round(Number(baselineWindowHeight) || 0));
  const shrunkBy = winH > 0 && baseH > winH ? (baseH - winH) : 0;

  // Avoid double-offsetting when Android already shrinks windowHeight for the IME.
  const effectiveWxKb = Math.max(0, wxKb - shrunkBy);
  const vvInset = visual && Number.isFinite(visual.bottomInset) ? Math.max(0, visual.bottomInset) : 0;
  const keyboardInset = Math.max(effectiveWxKb, vvInset);
  const keyboardOpen = wxKb > 0 || vvInset > 0 || shrunkBy >= 120;
  const safeInset = Math.max(0, Math.round(Number(safeBottom) || 0));

  const pageStyles = [];
  if (visual && visual.height > 0 && visual.innerHeight > 0 && visual.height < visual.innerHeight) {
    pageStyles.push(`height:${visual.height}px`);
    if (visual.offsetTop > 0) pageStyles.push(`transform:translateY(${visual.offsetTop}px)`);
  } else if (keyboardInset > 0) {
    pageStyles.push(`padding-bottom:${keyboardInset}px`);
  }

  const composerPadBottom = keyboardOpen ? 8 : (safeInset > 0 ? 8 + safeInset : 0);
  const composerStyle = composerPadBottom > 0 ? `padding-bottom:${composerPadBottom}px;` : '';
  const panelBottom = visual && visual.height > 0 && visual.innerHeight > 0 && visual.height < visual.innerHeight
    ? visual.bottomInset
    : keyboardInset;
  const panelMaxHeight = visual && visual.height > 0
    ? `${Math.max(220, visual.height - 16)}px`
    : (panelBottom > 0 ? `calc(100vh - ${panelBottom + 16}px)` : 'calc(100vh - 16px)');

  return {
    keyboardHeight: wxKb,
    keyboardInset,
    keyboardOpen,
    safeBottom: safeInset,
    visualHeight: visual ? visual.height : 0,
    visualOffsetTop: visual ? visual.offsetTop : 0,
    viewportStyle: pageStyles.join(';'),
    composerStyle,
    panelBottom,
    panelMaxHeight,
  };
}

function createViewportTracker(onChange) {
  let active = true;
  let rawKeyboardHeight = 0;
  let info = getWindowInfoSafe();
  let windowWidth = Number(info.windowWidth) || 0;
  let windowHeight = Number(info.windowHeight) || 0;
  let baselineWindowHeight = windowHeight;
  let safeBottom = readSafeBottom(info);
  let lastKey = '';

  function emit(force) {
    if (!active) return null;
    const state = computeViewportState({
      rawKeyboardHeight,
      windowHeight,
      baselineWindowHeight,
      safeBottom,
      visual: readVisualViewport(),
    });
    const key = [
      state.keyboardInset,
      state.keyboardOpen ? 1 : 0,
      state.safeBottom,
      state.visualHeight,
      state.visualOffsetTop,
      state.viewportStyle,
      state.composerStyle,
    ].join('|');
    if (force || key !== lastKey) {
      lastKey = key;
      if (typeof onChange === 'function') onChange(state);
    }
    return state;
  }

  const onKbChange = (res) => {
    rawKeyboardHeight = Math.max(0, Math.round(Number(res && res.height) || 0));
    emit(false);
  };

  const onWinResize = (res) => {
    const size = (res && res.size) || {};
    const nextW = Number(size.windowWidth) || 0;
    const nextH = Number(size.windowHeight) || 0;
    if (nextW > 0 && nextW !== windowWidth) {
      windowWidth = nextW;
      baselineWindowHeight = nextH || baselineWindowHeight;
    }
    if (nextH > 0) {
      windowHeight = nextH;
      if (nextH > baselineWindowHeight) baselineWindowHeight = nextH;
    }
    const fresh = getWindowInfoSafe();
    const freshSafe = readSafeBottom(fresh);
    if (freshSafe > 0 || !safeBottom) safeBottom = freshSafe;
    emit(false);
  };

  const onVvChange = () => emit(false);

  if (typeof wx !== 'undefined' && typeof wx.onKeyboardHeightChange === 'function') {
    wx.onKeyboardHeightChange(onKbChange);
  }
  if (typeof wx !== 'undefined' && typeof wx.onWindowResize === 'function') {
    wx.onWindowResize(onWinResize);
  }
  const g = typeof globalThis !== 'undefined' ? globalThis : null;
  const vv = g && g.visualViewport;
  if (vv && typeof vv.addEventListener === 'function') {
    vv.addEventListener('resize', onVvChange);
    vv.addEventListener('scroll', onVvChange);
  }

  emit(true);

  return {
    setKeyboardHeight(h) {
      rawKeyboardHeight = Math.max(0, Math.round(Number(h) || 0));
      return emit(false);
    },
    refresh() {
      info = getWindowInfoSafe();
      if (Number(info.windowHeight) > 0) {
        windowHeight = Number(info.windowHeight);
        if (windowHeight > baselineWindowHeight) baselineWindowHeight = windowHeight;
      }
      safeBottom = readSafeBottom(info);
      return emit(true);
    },
    destroy() {
      active = false;
      if (typeof wx !== 'undefined' && typeof wx.offKeyboardHeightChange === 'function') {
        wx.offKeyboardHeightChange(onKbChange);
      }
      if (typeof wx !== 'undefined' && typeof wx.offWindowResize === 'function') {
        wx.offWindowResize(onWinResize);
      }
      if (vv && typeof vv.removeEventListener === 'function') {
        vv.removeEventListener('resize', onVvChange);
        vv.removeEventListener('scroll', onVvChange);
      }
    },
  };
}

module.exports = {
  readSafeBottom,
  readVisualViewport,
  computeViewportState,
  createViewportTracker,
};
