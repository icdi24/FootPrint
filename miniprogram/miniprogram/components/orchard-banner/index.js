const { paintOrchard } = require('../../utils/orchard-art');

Component({
  properties: {
    done: { type: Number, value: 0 },
    total: { type: Number, value: 0 },
    pending: { type: Number, value: 0 },
    dateLabel: { type: String, value: '' },
    interactive: { type: Boolean, value: false },
    suspended: { type: Boolean, value: false },
  },

  data: {
    full: false,
    snapshot: '',
  },

  observers: {
    'done, total'(done, total) {
      const prev = this.prevDone;
      this.prevDone = done;
      const full = done > 0 && total > 0 && done >= total;
      this.setData({ full });
      if (this.data.suspended) return;
      if (prev !== undefined && done > prev) {
        this.animateDrop();
      } else {
        this.paint(1);
      }
    },
    suspended(next) {
      const flag = !!next;
      if (flag === this.wasSuspended) return;
      this.wasSuspended = flag;
      if (flag) {
        this.suspendCanvas();
      } else if (this.isReady) {
        this.scheduleInitCanvas();
      }
    },
  },

  lifetimes: {
    attached() {
      this.closed = false;
      this.isReady = false;
      this.pageHidden = false;
      this.initSeq = 0;
      this.wasSuspended = !!this.data.suspended;
      this.prevDone = this.data.done;
    },
    ready() {
      this.isReady = true;
      if (!this.data.suspended) this.initCanvas();
    },
    detached() {
      this.closed = true;
      this.initSeq = (this.initSeq || 0) + 1;
      this.stopAnim();
      this.clearRetry();
      this.canvas = null;
      this.ctx = null;
    },
  },

  pageLifetimes: {
    show() {
      this.pageHidden = false;
      if (this.closed || !this.isReady || this.data.suspended) return;
      if (this.ctx) this.paint(1);
      else this.scheduleInitCanvas();
    },
    hide() {
      this.pageHidden = true;
      this.stopAnim();
      this.clearRetry();
    },
  },

  methods: {
    clearRetry() {
      if (this.retryTimer) {
        clearTimeout(this.retryTimer);
        this.retryTimer = null;
      }
    },

    captureSnapshot() {
      if (!this.canvas || typeof this.canvas.toDataURL !== 'function') return this.cachedSnapshot || '';
      try {
        const url = this.canvas.toDataURL('image/png');
        if (typeof url === 'string' && url.startsWith('data:image/')) {
          this.cachedSnapshot = url;
          return url;
        }
      } catch (_) {}
      return this.cachedSnapshot || '';
    },

    suspendCanvas() {
      this.stopAnim();
      this.clearRetry();
      this.initSeq = (this.initSeq || 0) + 1;
      let snap = this.cachedSnapshot || '';
      if (this.canvas && this.ctx) {
        paintOrchard(this.ctx, this.cw || 260, this.ch || 56, this.data.done, this.data.total, 1);
        snap = this.captureSnapshot() || snap;
      }
      this.canvas = null;
      this.ctx = null;
      if (snap !== this.data.snapshot) this.setData({ snapshot: snap });
    },

    scheduleInitCanvas() {
      this.clearRetry();
      if (this.closed || this.pageHidden || this.data.suspended) return;
      const run = () => {
        if (this.closed || this.pageHidden || this.data.suspended) return;
        this.initCanvas(0);
      };
      if (typeof wx !== 'undefined' && typeof wx.nextTick === 'function') {
        wx.nextTick(run);
      } else {
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          run();
        }, 0);
      }
    },

    initCanvas(attempt = 0) {
      if (this.closed || this.pageHidden || this.data.suspended) return;
      const seq = (this.initSeq = (this.initSeq || 0) + 1);
      const q = wx.createSelectorQuery().in(this);
      q.select('#orchard-cv').fields({ node: true, size: true }).exec((r) => {
        if (this.closed || this.pageHidden || this.data.suspended || seq !== this.initSeq) return;
        if (!r || !r[0] || !r[0].node) {
          if (attempt < 3) {
            this.retryTimer = setTimeout(() => {
              this.retryTimer = null;
              this.initCanvas(attempt + 1);
            }, 32);
          }
          return;
        }
        const canvas = (this.canvas = r[0].node);
        const w = Math.max(122, Math.round((r[0].width || 366) / 1.4));
        const h = 56;
        canvas.width = w;
        canvas.height = h;
        this.cw = w;
        this.ch = h;
        this.ctx = canvas.getContext('2d');
        this.paint(1);
        if (this.data.snapshot) this.setData({ snapshot: '' });
      });
    },

    stopAnim() {
      if (this.animTimer) {
        clearTimeout(this.animTimer);
        this.animTimer = null;
      }
    },

    animateDrop() {
      this.stopAnim();
      if (!this.ctx || this.closed || this.data.suspended) return;
      let step = 0;
      const totalSteps = 8;
      const tick = () => {
        if (this.closed || this.data.suspended) return;
        step++;
        this.paint(step / totalSteps);
        if (step < totalSteps) {
          this.animTimer = setTimeout(tick, 36);
        } else {
          this.animTimer = null;
        }
      };
      tick();
    },

    paint(dropProgress = 1) {
      if (!this.ctx || this.closed || this.data.suspended) return;
      paintOrchard(this.ctx, this.cw || 260, this.ch || 56, this.data.done, this.data.total, dropProgress);
      if (dropProgress >= 1) this.captureSnapshot();
    },

    onTapBanner() {
      if (this.data.interactive) this.triggerEvent('open');
    },
  },
});
