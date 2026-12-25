const api = require('../../utils/api');
const auth = require('../../utils/auth');
const art = require('../../utils/journey-art');
const itinerary = require('../../utils/journey-trip');

const EMBLEM_ICON = {
  bullseye: '/assets/badge-bullseye.png',
  giftbox: '/assets/badge-purse.png',
  hourglass: '/assets/badge-hourglass.png',
  chest: '/assets/badge-score.png',
  score: '/assets/badge-score.png',
  sun: '/assets/badge-flame.png',
  scroll: '/assets/badge-scroll.png',
  flame: '/assets/badge-flame.png',
  calendar: '/assets/badge-calendar.png',
};

const STAT_ICONS = [
  '/assets/badge-calendar.png',
  '/assets/badge-flame.png',
  '/assets/badge-hourglass.png',
  '/assets/badge-score.png',
];

Page({
  data: {
    loading: true,
    error: '',
    span: 30,
    mode: 'best',
    page: 0,
    pages: 1,
    stops: [],
    stats: [],
    current: 0,
    playing: false,
    range: '',
    selected: null,
    pins: [],
    hasOlder: false,
    zoomed: false,
    panX: 0,
    panY: 0,
  },

  onShow() {
    this.closed = false;
    // A tab page is cached between visits. Do not carry a zoom pan from the
    // previous visit into a freshly mounted native canvas. That stale pan was
    // visible as an approximately 115px upward jump on return on Android.
    this.setData({ zoomed: false, panX: 0, panY: 0 });
    if (!auth.getToken()) {
      this.stop();
      this.cancelAnim();
      this.resetCanvas();
      this.setData({ loading: false, error: '', stops: [], stats: [], pins: [], selected: null, hasOlder: false });
      return;
    }
    this.load();
  },

  onReady() {
    this.ensureCanvas();
  },

  onHide() {
    this.stop();
    this.cancelAnim();
    if (this.canvasRetryTimer) {
      clearTimeout(this.canvasRetryTimer);
      this.canvasRetryTimer = null;
    }
  },

  onUnload() {
    this.closed = true;
    this.stop();
    this.cancelAnim();
    this.resetCanvas();
  },

  async load() {
    const token = auth.getToken();
    const seq = (this.seq = (this.seq || 0) + 1);
    this.resetCanvas();
    this.setData({ loading: true, error: '' });
    try {
      const data = await api.get('/api/me/journey');
      if (this.closed || seq !== this.seq || token !== auth.getToken()) return;
      this.snapshot = {
        ...data,
        today: data.today || new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10),
        days: Array.isArray(data.days) ? data.days : [],
      };
      this.renderTrip(false, { loading: false });
    } catch (e) {
      if (!this.closed && seq === this.seq && token === auth.getToken()) {
        this.setData({ loading: false, error: e.message || '加载失败' });
      }
    } finally {
      if (!this.closed && seq === this.seq && this.data.loading) {
        this.setData({ loading: false });
      }
    }
  },

  resetCanvas() {
    this.canvasInitSeq = (this.canvasInitSeq || 0) + 1;
    if (this.canvasRetryTimer) {
      clearTimeout(this.canvasRetryTimer);
      this.canvasRetryTimer = null;
    }
    this.canvas = null;
    this.ctx = null;
    this.image = null;
    this.frameW = 0;
    this.frameH = 0;
  },

  commitView(patch, afterRender) {
    let ran = false;
    const done = () => {
      if (ran || this.closed) return;
      ran = true;
      if (afterRender) afterRender();
    };
    this.setData(patch, done);
    if (!ran && (typeof wx === 'undefined' || typeof wx.nextTick !== 'function')) {
      done();
    }
  },

  ensureCanvas() {
    if (this.closed || this.data.loading || !this.data.stops.length) return;
    if (this.canvas && this.ctx) {
      if (this.image) this.draw(this.cursor ?? this.data.current);
      return;
    }
    this.initCanvas(0);
  },

  initCanvas(attempt = 0) {
    if (this.closed || this.data.loading || !this.data.stops.length) return;
    if (typeof wx === 'undefined' || typeof wx.createSelectorQuery !== 'function') return;
    if (this.canvasRetryTimer) {
      clearTimeout(this.canvasRetryTimer);
      this.canvasRetryTimer = null;
    }
    const initSeq = (this.canvasInitSeq = (this.canvasInitSeq || 0) + 1);
    const q = wx.createSelectorQuery().in(this);
    q.select('#valley').fields({ node: true, size: true }).exec((r) => {
      if (this.closed || initSeq !== this.canvasInitSeq) return;
      if (this.data.loading || !this.data.stops.length) return;
      const entry = r && r[0];
      const node = entry && entry.node;
      if (entry && entry.width > 0) {
        this.frameW = entry.width;
        // The native node can report its backing-store height (150px) while
        // the CSS world frame is 16:9. Keep one geometry for pins and redraws.
        this.frameH = entry.width * 675 / 1200;
      }
      if (!node) {
        if (attempt < 5) {
          this.canvasRetryTimer = setTimeout(() => {
            this.canvasRetryTimer = null;
            this.initCanvas(attempt + 1);
          }, 50);
        }
        return;
      }
      if (this.canvas === node && this.ctx) {
        if (this.image) this.draw(this.cursor ?? this.data.current);
        return;
      }
      this.canvas = node;
      node.width = 1200;
      node.height = 675;
      this.ctx = node.getContext('2d');
      this.image = null;
      this.syncPins();
      const image = node.createImage();
      image.onload = () => {
        if (this.closed || this.canvas !== node) return;
        this.image = image;
        this.draw(this.cursor ?? this.data.current);
      };
      image.src = '/assets/journey-valley.webp';
    });
  },

  cancelAnim() {
    if (this.animId) {
      if (this.canvas && typeof this.canvas.cancelAnimationFrame === 'function') {
        this.canvas.cancelAnimationFrame(this.animId);
      } else {
        clearTimeout(this.animId);
      }
      this.animId = null;
    }
  },

  renderTrip(resetPage = false, extra = null) {
    if (!this.snapshot) return;
    this.stop();
    this.cancelAnim();
    const trip = (this.trip = itinerary(this.snapshot, this.data.span));
    const totalDays = trip.days.length;
    if (!totalDays) {
      this.cursor = 0;
      this.resetCanvas();
      this.setData({
        ...(extra || {}),
        page: 0,
        pages: 1,
        stops: [],
        pins: [],
        stats: [],
        range: trip.range,
        current: 0,
        selected: null,
        hasOlder: this.snapshot.days.length > 0,
      });
      return;
    }
    const pages = Math.max(1, Math.ceil(totalDays / 6));
    const page = resetPage
      ? (this.data.mode === 'all' ? pages - 1 : 0)
      : Math.max(0, Math.min(pages - 1, this.data.page));
    const end = totalDays - (pages - 1 - page) * 6;
    const rawStops = this.data.mode === 'all'
      ? trip.days.slice(Math.max(0, end - 6), end)
      : (trip.highlights || []);
    const stops = rawStops.map((d) => ({
      ...d,
      dayText: d.day.replaceAll('-', '.'),
      shortDay: d.day.slice(5).replace('-', '.'),
      icon: EMBLEM_ICON[d.emblem] || '/assets/badge-score.png',
      summaryNote: d.title ? `${d.stages ? '通过验收' : '投入最多'} · ${d.title}` : d.detail,
    }));
    if (!stops.length) {
      this.cursor = 0;
      this.resetCanvas();
      this.setData({
        ...(extra || {}),
        page,
        pages,
        stops: [],
        pins: [],
        stats: [],
        range: trip.range,
        current: 0,
        selected: null,
        hasOlder: this.snapshot.days.length > 0,
      });
      return;
    }
    const lastIdx = Math.max(0, stops.length - 1);
    this.cursor = lastIdx;
    this.commitView({
      ...(extra || {}),
      page,
      pages,
      stops,
      range: trip.range,
      hasOlder: false,
      stats: (trip.stats || []).map(([label, value], i) => ({
        label,
        value,
        icon: STAT_ICONS[i] || '/assets/badge-score.png',
      })),
      current: lastIdx,
      selected: stops[lastIdx] || null,
      pins: this.buildPins(stops),
    }, () => {
      this.ensureCanvas();
    });
  },

  getViewport() {
    const scale = this.data.zoomed ? (art.ZOOM_SCALE || 1.6) : 1;
    const frameW = this.frameW || 366;
    const frameH = this.frameH || (frameW * 675 / 1200);
    const clamped = art.clampPan(this.data.panX, this.data.panY, frameW, frameH, scale);
    return { scale, frameW, frameH, panX: clamped.panX, panY: clamped.panY };
  },

  buildPins(stops, view) {
    const v = view || this.getViewport();
    const list = stops || this.data.stops || [];
    return list.map((d, i) => {
      const [bx, by] = art.position(i, list.length);
      const projected = art.projectPin(bx, by, v.frameW, v.frameH, v.scale, v.panX, v.panY);
      return { day: d.day, headline: d.headline, x: projected.x, y: projected.y, visible: projected.visible };
    });
  },

  syncPins() {
    if (!this.data.stops.length) return;
    this.setData({ pins: this.buildPins(this.data.stops) });
  },

  draw(progress = this.data.current) {
    if (!this.ctx || !this.image) {
      if (!this.closed && !this.data.loading && this.data.stops.length && !this.canvas) {
        this.ensureCanvas();
      }
      return;
    }
    art.map(this.ctx, this.image, this.data.range, this.data.stops, this.data.current, progress, '荔枝山谷', this.getViewport());
  },

  span(e) {
    this.setData({ span: Number(e.currentTarget.dataset.span), mode: 'best', page: 0 });
    this.renderTrip(true);
  },

  mode(e) {
    const mode = e.currentTarget.dataset.mode;
    this.setData({ mode });
    this.renderTrip(true);
  },

  turn(e) {
    const step = Number(e.currentTarget.dataset.step);
    const page = Math.max(0, Math.min(this.data.pages - 1, this.data.page + step));
    if (page === this.data.page) return;
    this.setData({ page });
    this.renderTrip(false);
  },

  choose(e) {
    this.stop();
    this.select(Number(e.currentTarget.dataset.index), true);
  },

  select(index, animate = true) {
    const count = this.data.stops.length;
    if (!count) return;
    const current = Math.max(0, Math.min(count - 1, index));
    const from = Number.isFinite(this.cursor) ? this.cursor : current;
    this.cancelAnim();
    this.setData({ current, selected: this.data.stops[current] || null });
    const duration = animate ? Math.min(880, Math.abs(from - current) * 440) : 0;
    if (!duration || !this.ctx || !this.image) {
      this.cursor = current;
      this.draw(current);
      return;
    }
    const start = Date.now();
    const stepFrame = () => {
      if (this.closed) return;
      const t = Math.min(1, (Date.now() - start) / duration);
      this.cursor = from + (current - from) * t;
      this.draw(this.cursor);
      if (t < 1) {
        if (this.canvas && typeof this.canvas.requestAnimationFrame === 'function') {
          this.animId = this.canvas.requestAnimationFrame(stepFrame);
        } else {
          this.animId = setTimeout(stepFrame, 32);
        }
      } else {
        this.animId = null;
      }
    };
    stepFrame();
  },

  step(e) {
    this.stop();
    this.select(this.data.current + Number(e.currentTarget.dataset.step), true);
  },

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    if (this.data.playing) this.setData({ playing: false });
  },

  play() {
    if (this.data.playing) return this.stop();
    if (this.data.stops.length <= 1) return;
    if (this.data.current >= this.data.stops.length - 1) this.select(0, false);
    this.setData({ playing: true });
    this.timer = setInterval(() => {
      if (this.closed || this.data.current >= this.data.stops.length - 1) return this.stop();
      this.select(this.data.current + 1, true);
      if (this.data.current >= this.data.stops.length - 1) this.stop();
    }, 2100);
  },

  toggleZoom() {
    const zoomed = !this.data.zoomed;
    const scale = zoomed ? (art.ZOOM_SCALE || 1.6) : 1;
    const frameW = this.frameW || 366;
    const frameH = this.frameH || (frameW * 675 / 1200);
    const pins = this.buildPins(this.data.stops, { scale, frameW, frameH, panX: 0, panY: 0 });
    this.setData({ zoomed, panX: 0, panY: 0, pins }, () => this.draw(this.cursor ?? this.data.current));
    if (typeof wx === 'undefined' || typeof wx.nextTick !== 'function') {
      this.draw(this.cursor ?? this.data.current);
    }
  },

  panStart(e) {
    if (!this.data.zoomed || !e.touches || !e.touches.length) return;
    const t = e.touches[0];
    this.panOrigin = { x: t.clientX, y: t.clientY, px: this.data.panX, py: this.data.panY };
  },

  panMove(e) {
    if (!this.data.zoomed || !this.panOrigin || !e.touches || !e.touches.length) return;
    const t = e.touches[0];
    const scale = art.ZOOM_SCALE || 1.6;
    const frameW = this.frameW || 366;
    const frameH = this.frameH || (frameW * 675 / 1200);
    const clamped = art.clampPan(
      this.panOrigin.px + (t.clientX - this.panOrigin.x),
      this.panOrigin.py + (t.clientY - this.panOrigin.y),
      frameW,
      frameH,
      scale,
    );
    const pins = this.buildPins(this.data.stops, { scale, frameW, frameH, panX: clamped.panX, panY: clamped.panY });
    this.setData({ panX: clamped.panX, panY: clamped.panY, pins });
    this.draw(this.cursor ?? this.data.current);
  },

  panEnd() {
    this.panOrigin = null;
  },

  goBack() {
    wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/me/me' }) });
  },
});
