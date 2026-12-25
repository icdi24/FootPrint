const create = require('../../utils/lizi-controller');
const kbViewport = require('../../utils/keyboard-viewport');
const definition = create();
const { data, onShow, onUnload, ...methods } = definition;

Component({
  properties: {
    embedded: { type: Boolean, value: false },
  },
  data: {
    ...data,
    keyboardInset: 0,
    keyboardOpen: false,
    viewportStyle: '',
    composerStyle: '',
  },
  methods: {
    ...methods,
    bindViewport() {
      if (this.viewportTracker || !kbViewport || typeof kbViewport.createViewportTracker !== 'function') return;
      this.viewportTracker = kbViewport.createViewportTracker((state) => {
        const embedded = !!this.data.embedded;
        this.setData({
          keyboardInset: state.keyboardInset,
          keyboardOpen: state.keyboardOpen,
          viewportStyle: embedded ? '' : state.viewportStyle,
          composerStyle: embedded ? (state.keyboardOpen ? 'padding-bottom:8px;' : 'padding-bottom:6px;') : state.composerStyle,
        });
        this.triggerEvent('keyboardchange', state);
      });
    },
    unbindViewport() {
      if (this.viewportTracker) {
        this.viewportTracker.destroy();
        this.viewportTracker = null;
      }
      // pageLifetimes.hide can leave a component instance alive. Clear the
      // inline offsets before the page is shown again so a stale IME height
      // cannot move the composer by the previous keyboard height.
      this.setData({
        keyboardInset: 0,
        keyboardOpen: false,
        viewportStyle: '',
        composerStyle: '',
      });
      this.triggerEvent('keyboardchange', {
        keyboardHeight: 0,
        keyboardInset: 0,
        keyboardOpen: false,
        panelBottom: 0,
        panelMaxHeight: 'calc(100vh - 16px)',
      });
    },
    onInputFocus(e) {
      const h = Number(e && e.detail && e.detail.height) || 0;
      if (this.viewportTracker) {
        if (h > 0) this.viewportTracker.setKeyboardHeight(h);
        else this.viewportTracker.refresh();
      }
    },
    onInputBlur() {
      if (this.viewportTracker) this.viewportTracker.setKeyboardHeight(0);
    },
    onKeyboardHeightChange(e) {
      const h = Number(e && e.detail && e.detail.height) || 0;
      if (this.viewportTracker) this.viewportTracker.setKeyboardHeight(h);
    },
  },
  lifetimes: {
    attached() {
      this.bindViewport();
      onShow.call(this);
    },
    detached() {
      this.unbindViewport();
      onUnload.call(this);
    },
  },
  pageLifetimes: {
    show() {
      // attached already measured the first viewport. Only hide invalidates it.
      if (this.viewportTracker) return;
      this.bindViewport();
      onShow.call(this);
    },
    hide() {
      this.unbindViewport();
      onUnload.call(this);
    },
  },
});
