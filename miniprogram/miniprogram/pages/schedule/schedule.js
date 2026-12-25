const tabbar=require('../../utils/tabbar');
const api = require('../../utils/api');
const auth = require('../../utils/auth');
const ui = require('../../utils/page');
const sch = require('../../utils/schedule');
const geo = require('../../utils/timeline');
const gestures = require('../../utils/schedule-gestures');
const TAP_MS = sch.TAP_MS || 280;
Page({
  data: { showReminders:false,liziOverlay:false,harvestStats:{done:0,total:0,pending:0},gridHeight:568,gridOffset:0,zoomCenter:null,folds:[],weekTicks:Array.from({length:18},(_,i)=>({hour:i+7,label:String(i+7).padStart(2,'0')+':00',top:12+i*32})),date: '', dateLabel: '', guest: true, viewMode:'day', weekDays:[], ticks: Array.from({length:18}, (_, i) => ({hour: i+7, label: String(i+7).padStart(2,'0')+':00', top:12+i*32})), blocks: [], pool: [], loading: true, error: '', busy: false, editor: null },
  onShow() { tabbar.sync(this,0);
    const date = this.data.date || sch.today(), d = new Date(date+'T12:00:00');
    const guest = !auth.getToken();
    this.setData({ date, guest, liziOverlay: false, dateLabel: (d.getMonth()+1)+'月'+d.getDate()+'日 周'+'日一二三四五六'[d.getDay()] });
    this.updateClock();
    if(this.clockTimer)clearTimeout(this.clockTimer);
    this.clockTimer=setTimeout(()=>this.tickClock(),60000);
    if (guest) { this.accountChanged(); this.setData({loading:false,blocks:[],pool:[],editor:null,showReminders:false,harvestStats:{done:0,total:0,pending:0}});this.repaintTimeline(); return; }
    this.load();
  },
  login(e) { wx.navigateTo({url:'/pages/login/login?mode='+(e.currentTarget.dataset.mode || 'login')}); },
  updateClock() { const now=new Date(Date.now()+8*3600000);this.setData({nowTop:this.data.date===sch.today()&&now.getUTCHours()*60+now.getUTCMinutes()>=420?geo.toY(now.getUTCHours()*60+now.getUTCMinutes(),this.segments||geo.segments(this.data.blocks))+(this.data.gridOffset||0):-1}); },
  tickClock() {this.updateClock();this.clockTimer=setTimeout(()=>this.tickClock(),60000);},
  onHide() { this.setData({showReminders:false,liziOverlay:false}); this.clearTapTimer(); this.cancelDrag(); clearTimeout(this.clockTimer); },
  onUnload() { this.onHide(); },
  changeView(e){this.cancelDrag();this.setData({viewMode:e.currentTarget.dataset.mode});this.load();},
  stepDate(e){this.cancelDrag();this.setData({zoomCenter:null,gridOffset:0});const d=new Date(this.data.date+'T12:00:00+08:00');d.setUTCDate(d.getUTCDate()+Number(e.currentTarget.dataset.step)*(this.data.viewMode==='week'?7:1));this.setData({date:sch.today(d.getTime())});this.onShow();},
  openDay(e){this.cancelDrag();this.setData({zoomCenter:null,gridOffset:0});this.setData({date:e.currentTarget.dataset.date,viewMode:'day'});this.onShow();},
  importDaily(){return this.mutate(()=>api.post('/api/schedule/import-daily',{date:this.data.date}));},
  ...gestures,
  noop(){},
  clearTapTimer() {
    if (this.tapTimer) {
      if (typeof clearTimeout === 'function') clearTimeout(this.tapTimer);
      this.tapTimer = null;
    }
    this.lastTap = null;
  },
  accountChanged() {
    const token = auth.getToken();
    if (this.pageToken === undefined) { this.pageToken = token; return false; }
    if (this.pageToken === token) return false;
    this.pageToken = token;
    this.seq = (this.seq || 0) + 1;
    this.opSeq = (this.opSeq || 0) + 1;
    this.setData({ loading: false, busy: false, error: '', blocks: [], pool: [], editor: null });
    return true;
  },
  async load() {
    const seq = this.seq = (this.seq || 0) + 1, token = auth.getToken(), date = this.data.date;
    if (this.pageToken !== token) {
      this.pageToken = token;
      this.opSeq = (this.opSeq || 0) + 1;
      this.setData({ busy: false, blocks: [], pool: [] });
    }
    this.setData({ loading: true, error: '' });
    try {
      const days=[];
      if(this.data.viewMode==='week'){
        const first=new Date(date+'T12:00:00+08:00');first.setUTCDate(first.getUTCDate()-(first.getUTCDay()+6)%7);
        for(let i=0;i<7;i++){const d=new Date(first.getTime()+i*86400000);days.push({date:sch.today(d.getTime()),label:'一二三四五六日'[i],day:d.getUTCDate(),today:sch.today(d.getTime())===sch.today()});}
      }
      const r = await api.get('/api/schedule?from=' + (days.length?days[0].date:date) + '&to=' + (days.length?days[6].date:date));
      if (seq !== this.seq || token !== auth.getToken()) return;
      const mapped=(r.blocks || []).map(b => ({ ...b, top: 12+(b.startMin-420)*32/60, height: Math.max(8,b.durationMin*32/60), time: sch.time(b.startMin) + '–' + sch.time(b.startMin + b.durationMin), canUndo: sch.canUndo(b.id) }));
      const dayBlocks=mapped.filter(b=>!days.length||(b.date||b.blockDate)===date),doneCount=dayBlocks.filter(b=>b.done).length,harvestStats={done:doneCount,total:dayBlocks.length,pending:Math.max(0,dayBlocks.length-doneCount)};
      this.setData({ blocks: mapped,harvestStats,weekDays:days.map(d=>({...d,blocks:mapped.filter(b=>(b.date||b.blockDate)===d.date)})), pool: r.pool || [] });this.repaintTimeline();
    } catch (e) { if (seq === this.seq && token === auth.getToken()) this.setData({ error: e.message }); }
    finally { if (seq === this.seq && token === auth.getToken()) this.setData({ loading: false }); }
  },
  changeDate(e) { this.cancelDrag();this.setData({zoomCenter:null,gridOffset:0});this.setData({ date: e.detail.value }); this.clearTapTimer(); this.onShow(); },
  tapBlock(e) {
    if(this.data.dragging || Date.now()<(this.suppressTapUntil||0))return;
    const id = Number(e.currentTarget.dataset.id), now = Date.now();
    if (this.lastTap && this.lastTap.id === id && now - this.lastTap.at < TAP_MS) {
      this.clearTapTimer();
      const b = this.data.blocks.find(x => x.id === id);
      if (!b || (b.done && !sch.canUndo(b.id))) return;
      return this.toggle(e);
    }
    this.clearTapTimer();
    this.lastTap = { id, at: now };
    this.tapTimer = setTimeout(() => {
      this.tapTimer = null;
      this.lastTap = null;
      this.edit({ currentTarget: { dataset: { id } } });
    }, TAP_MS);
  },
  async mutate(action) {
    if (this.accountChanged() || this.data.busy) return;
    const token = auth.getToken();
    const op = this.opSeq = (this.opSeq || 0) + 1;
    this.setData({ busy: true, error: '' });
    try {
      await action();
      if (token !== auth.getToken() || this.opSeq !== op) return;
      await this.load();
      if (this.data.editor && this.data.editor.id) {
        const id = this.data.editor.id;
        if (this.data.blocks.some(b => b.id === id)) this.edit({currentTarget:{dataset:{id}}});
        else this.closeEditor();
      }
    } catch (e) {
      if (token === auth.getToken() && this.opSeq === op) this.setData({ error: e.message || '操作失败' });
    } finally {
      if (this.opSeq === op) this.setData({ busy: false });
    }
  },
  toggle(e) {
    const b = this.data.blocks.find(x => x.id === Number(e.currentTarget.dataset.id));
    if (b) return this.mutate(() => b.done ? sch.undo(b) : sch.complete(b));
  },
  async remove(e) {
    const token=auth.getToken(),date=this.data.date;
    const b = this.data.blocks.find(x => x.id === Number(e.currentTarget.dataset.id));
    if (!b || !await ui.confirm('移除日程', '来源任务会保留，确认移回手牌或删除自定义日程？')) return;
    if(token!==auth.getToken()||date!==this.data.date)return;
    return this.mutate(() => b.sourceType === 'custom'
      ? api.del('/api/schedule/blocks/' + b.id + '?revision=' + b.revision)
      : api.post('/api/schedule/blocks/' + b.id + '/unschedule', { revision: b.revision }));
  },
  add(e) {
    if(Date.now()<(this.suppressTapUntil||0))return;
    const p = this.data.pool.find(x => String(x.uid) === String(e.currentTarget.dataset.uid));
    if (!p) return;
    this.setData({ editor: { title: p.title, source_type: p.sourceType, source_id: p.id, time: '09:00', duration_min: Math.max(15, Math.min(p.remainingMinutes || p.estimatedMinutes || 30, 120)) } });
  },
  custom() { this.setData({ editor: { title: '', source_type: 'custom', time: '09:00', duration_min: 30 } }); },
  edit(e) {
    const b = this.data.blocks.find(x => x.id === Number(e.currentTarget.dataset.id));
    if (b) this.setData({ editor: { id: b.id, revision: b.revision, date:b.blockDate||b.date||this.data.date,title: b.title, note: b.note, time: sch.time(b.startMin), duration_min: b.durationMin, remind: b.remind, done: b.done, canUndo: sch.canUndo(b.id), sourceType: b.sourceType } });
  },
  field(e) { this.setData({ ['editor.' + e.currentTarget.dataset.field]: e.detail.value }); },
  closeEditor() { this.setData({ editor: null }); },
  async save() {
    const f = this.data.editor,token=auth.getToken();if(!f||!/^([01]\d|2[0-3]):[0-5]\d$/.test(f.time))return this.setData({error:'请选择有效的开始时间'});const parts = f.time.split(':').map(Number);
    const body = { title: f.title.trim(), block_date: f.date||this.data.date, start_min: parts[0] * 60 + parts[1], duration_min: Number(f.duration_min), note: f.note, remind: !!f.remind };
    if (!body.title || !Number.isInteger(body.duration_min) || body.duration_min < 15 || body.start_min + body.duration_min > 1440) return this.setData({ error: '请填写名称及合法时段（至少15分钟，不跨日）' });
    return this.mutate(async () => {
      if (f.id) await api.patch('/api/schedule/blocks/' + f.id, { ...body, revision: f.revision });
      else await api.post('/api/schedule/blocks', { ...body, source_type: f.source_type, source_id: f.source_id });
      if(token===auth.getToken()&&this.data.editor===f)this.closeEditor();
    });
  },
  openPlanner(){this.setData({plannerOpen:true});},
  closePlanner(){this.setData({plannerOpen:false});this.load();},
  reminders() { this.setData({showReminders:true}); },
  closeReminders(){this.setData({showReminders:false});},
  onLiziOverlay(e){const open=!!(e&&e.detail&&e.detail.open);if(this.data.liziOverlay!==open)this.setData({liziOverlay:open});},
  orchard() { wx.navigateTo({ url: '/pages/orchard/orchard?date=' + this.data.date }); },
});
