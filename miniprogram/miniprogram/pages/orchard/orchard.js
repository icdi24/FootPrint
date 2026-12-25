const api = require('../../utils/api');
const auth = require('../../utils/auth');
const ui = require('../../utils/page');
const sch = require('../../utils/schedule');
// 与网页端 harvest.js 的退回状态文案一致；returnedInPool 条目用 rescheduled 推导状态，
// returnedHistory 条目直接使用服务端 historyState，避免退回后仍待排的来源立即从列表消失。
const RETURN_STATES = {
  completed: '已完成',
  rescheduled: '已重新安排',
  abandoned: '已放弃',
  archived: '已归档',
  returned: '已退回',
};
function returnedCard(item, inPool, date, items) {
  const historyState = item.historyState || (item.rescheduled ? 'rescheduled' : 'returned');
  const dur = Math.max(15, Number(item.remainingMinutes || item.durationMin || 30));
  const nextStartMin = inPool && typeof sch.findNextSlot === 'function'
    ? sch.findNextSlot(date, dur, items)
    : null;
  const nextSlotText = nextStartMin != null && typeof sch.time === 'function'
    ? sch.time(nextStartMin)
    : '';
  return {
    ...item,
    historyState,
    stateText: RETURN_STATES[historyState] || RETURN_STATES.returned,
    canQuickPlace: !!inPool,
    nextStartMin,
    nextSlotText,
  };
}
Page({
  data: { date: '', loading: true, error: '', items: [], yesterdayPending: [], returned: [], stats: {}, busy: false, canUndoLast: false },
  onLoad(o) { if (/^\d{4}-\d{2}-\d{2}$/.test(o.date || '')) this.setData({ date: o.date }); },
  onShow() { if (ui.signedIn()) this.load(); },
  accountChanged() {
    const token = auth.getToken();
    if (this.pageToken === undefined) { this.pageToken = token; return false; }
    if (this.pageToken === token) return false;
    this.pageToken = token;
    this.seq = (this.seq || 0) + 1;
    this.opSeq = (this.opSeq || 0) + 1;
    this.setData({ loading: false, busy: false, error: '', stats: {}, items: [], yesterdayPending: [], returned: [], canUndoLast: false });
    return true;
  },
  async load() {
    const seq = this.seq = (this.seq || 0) + 1;
    const token = auth.getToken();
    if (this.pageToken !== token) {
      this.pageToken = token;
      this.opSeq = (this.opSeq || 0) + 1;
      this.setData({ busy: false, stats: {}, items: [], yesterdayPending: [], returned: [], canUndoLast: false });
    }
    this.setData({ loading: true, error: '', canUndoLast: sch.canUndoLast() });
    try {
      const r = await api.get('/api/schedule/harvest?date=' + (this.data.date || sch.today()));
      if (seq !== this.seq || token !== auth.getToken()) return;
      const items = [...(r.pending || []), ...(r.others || []), ...(r.done || [])].map(x => ({ ...x, canUndo: sch.canUndo(x.id) }));
      const yesterdayPending = r.isToday !== false ? (r.yesterdayPending || []) : [];
      const returned = [
        ...(r.returnedInPool || []).map(item => returnedCard(item, true, r.date, items)),
        ...(r.returnedHistory || []).map(item => returnedCard(item, false, r.date, items)),
      ];
      this.setData({ date: r.date, stats: r.stats, items, yesterdayPending, returned, canUndoLast: sch.canUndoLast() });
    } catch (e) {
      if (seq === this.seq && token === auth.getToken()) this.setData({ error: e.message });
    } finally {
      if (seq === this.seq && token === auth.getToken()) this.setData({ loading: false });
    }
  },
  async action(e) {
    if (this.accountChanged() || this.data.busy) return;
    const id = Number(e.currentTarget.dataset.id), kind = e.currentTarget.dataset.action;
    const b = this.data.items.find(x => x.id === id) || this.data.yesterdayPending.find(x => x.id === id);
    if (!b) return;
    const token = auth.getToken();
    const op = this.opSeq = (this.opSeq || 0) + 1;
    this.setData({ busy: true, error: '' });
    try {
      if (kind === 'whole' && !await ui.confirm('完成整项待办', '同时完成该待办及全部分段，确认？')) return;
      if (token !== auth.getToken() || this.opSeq !== op) return;
      if (kind === 'undo') await sch.undo(b);
      else if (kind === 'return') await sch.returnBlock(b);
      else await sch.complete(b, kind === 'whole' ? 'whole' : 'segment');
      if (token !== auth.getToken() || this.opSeq !== op) return;
      await this.load();
    } catch (err) {
      if (token === auth.getToken() && this.opSeq === op) {
        this.setData({ error: err.message || '操作失败', canUndoLast: sch.canUndoLast() });
      }
    } finally {
      if (this.opSeq === op) this.setData({ busy: false });
    }
  },
  async undoLast() {
    if (this.accountChanged() || this.data.busy) return;
    const token = auth.getToken();
    const op = this.opSeq = (this.opSeq || 0) + 1;
    this.setData({ busy: true, error: '' });
    try {
      await sch.undoLast();
      if (token !== auth.getToken() || this.opSeq !== op) return;
      await this.load();
    } catch (err) {
      if (token === auth.getToken() && this.opSeq === op) {
        this.setData({ error: err.message || '撤销失败', canUndoLast: sch.canUndoLast() });
      }
    } finally {
      if (this.opSeq === op) this.setData({ busy: false });
    }
  },
  async quickPlace(e) {
    if (this.accountChanged() || this.data.busy) return;
    const item = this.data.returned.find(x => x.id === Number(e.currentTarget.dataset.id));
    if (!item || !item.canQuickPlace) return;
    const dur = Math.max(15, Number(item.remainingMinutes || item.durationMin || 30));
    const startMin = item.nextStartMin != null
      ? item.nextStartMin
      : (typeof sch.findNextSlot === 'function' ? sch.findNextSlot(this.data.date, dur, this.data.items) : null);
    if (startMin == null) return this.setData({ error: '当天暂无合适空档' });
    const token = auth.getToken();
    const op = this.opSeq = (this.opSeq || 0) + 1;
    this.setData({ busy: true, error: '' });
    try {
      await api.post('/api/schedule/blocks', {
        block_date: this.data.date,
        start_min: startMin,
        duration_min: dur,
        source_type: item.sourceType,
        source_id: item.sourceId,
        title: item.title,
      });
      if (token !== auth.getToken() || this.opSeq !== op) return;
      await this.load();
    } catch (err) {
      if (token === auth.getToken() && this.opSeq === op) this.setData({ error: err.message || '排入失败' });
    } finally {
      if (this.opSeq === op) this.setData({ busy: false });
    }
  },
});
