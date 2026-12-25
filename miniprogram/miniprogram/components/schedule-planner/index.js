const api=require('../../utils/api'),auth=require('../../utils/auth'),ui=require('../../utils/page');
const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const slot=s=>s?s.date+' '+clock(s.start)+'–'+clock(s.start+s.minutes):'未安排';
Component({
 data:{items:[],selected:[],preview:null,latest:null,busy:false,error:'',maxSelection:20},
 lifetimes:{attached(){this.load();},detached(){this.seq=(this.seq||0)+1;}},
 methods:{
  close(){this.triggerEvent('close');},
  async run(action){if(this.data.busy)return;const token=auth.getToken(),seq=this.seq=(this.seq||0)+1;this.setData({busy:true,error:''});try{const update=await action();if(token===auth.getToken()&&seq===this.seq)this.setData(update||{});}catch(e){if(token===auth.getToken()&&seq===this.seq)this.setData({error:e.message,...(e.status===409?{preview:null}: {})});}finally{if(token===auth.getToken()&&seq===this.seq)this.setData({busy:false});}},
  load(){return this.run(async()=>{const r=await api.get('/api/schedule/assistant');return {...r,items:(r.items||[]).map(i=>({...i,fromText:slot(i.from)})),selected:[],preview:null};});},
  select(e){if(this.data.busy)return;const id=Number(e.currentTarget.dataset.id),item=this.data.items.find(i=>i.id===id);if(!item||item.reason)return;let selected=this.data.selected.filter(x=>x!==id);if(selected.length===this.data.selected.length){if(selected.length>=this.data.maxSelection)return this.setData({error:'最多选择 '+this.data.maxSelection+' 条待办'});selected.push(id);}this.setData({selected,items:this.data.items.map(i=>({...i,checked:selected.includes(i.id)})),preview:null,error:''});},
  preview(){if(!this.data.selected.length)return this.setData({error:'请选择自己的待办'});return this.run(async()=>{const p=await api.post('/api/schedule/assistant/previews',{todoIds:this.data.selected});return {preview:{...p,expiresText:Number.isFinite(Date.parse(p.expiresAt))?new Date(Date.parse(p.expiresAt)+8*3600000).toISOString().slice(0,16).replace('T',' '):p.expiresAt,options:p.options.map(o=>({...o,changes:o.changes.map(c=>({...c,fromText:slot(c.from),toText:c.deferredUntil?'暂缓至 '+c.deferredUntil:slot(c.to)}))}))}};});},
  async confirm(e){const p=this.data.preview,key=e.currentTarget.dataset.key;if(this.data.busy||!p)return;const option=p.options.find(o=>o.key===key);if(!option||!option.changes.length)return;if(Date.parse(p.expiresAt)<=Date.now())return this.setData({preview:null,error:'预览已过期，请重新生成'});const token=auth.getToken();if(!await ui.confirm('确认排程',option.label+'：确认应用以上 '+option.changes.length+' 项变更？')||token!==auth.getToken()||this.data.preview!==p)return;return this.run(async()=>{const latest=await api.post('/api/schedule/assistant/previews/'+encodeURIComponent(p.id)+'/confirm',{option:key});return {latest,preview:null};});},
  async undo(){const latest=this.data.latest,token=auth.getToken();if(this.data.busy||latest?.status!=='applied')return;if(!await ui.confirm('撤销排程','撤销上次方案？已被修改的待办或时间块由服务端拒绝撤销。')||token!==auth.getToken()||this.data.latest!==latest)return;return this.run(async()=>({latest:await api.post('/api/schedule/assistant/previews/'+encodeURIComponent(latest.id)+'/undo',{}),preview:null}));}
 }
});
