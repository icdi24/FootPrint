const api=require('./api'),auth=require('./auth'),ui=require('./page'),sch=require('./schedule');
function payload(r){return {...r,reminders:(r.reminders||[]).map(x=>({...x,dueAtText:sch.formatShanghaiTime(x.dueAt)})),snoozed:(r.snoozed||[]).map(x=>({...x,snoozedUntilText:sch.formatShanghaiTime(x.snoozedUntil)}))};}
module.exports=()=>({
 data:{enabled:false,reminders:[],snoozed:[],blocks:[],expanded:false,loading:true,busy:false,error:''},
 onShow(){if(ui.signedIn())this.load();},
 onUnload(){this.detached=true;this.seq=(this.seq||0)+1;},
 async load(){const token=auth.getToken(),seq=this.seq=(this.seq||0)+1;this.setData({loading:true,error:''});try{const r=await api.get('/api/schedule/reminders');const settings=r.enabled?await api.get('/api/schedule/assistant'):null;if(seq!==this.seq||token!==auth.getToken())return;this.setData({...payload(r),blocks:(settings?.blocks||[]).map(b=>({...b,slotText:b.slot?b.slot.date+' '+sch.time(b.slot.start)+'–'+sch.time(b.slot.start+b.slot.minutes):''}))});}catch(e){if(seq===this.seq&&token===auth.getToken())this.setData({error:e.message});}finally{if(seq===this.seq&&token===auth.getToken())this.setData({loading:false});}},
 expand(){this.setData({expanded:!this.data.expanded});},
 close(){if(!this.data.busy)this.triggerEvent?.('close');},
 noop(){},
 async change(e){if(this.data.busy||this.detached)return;const{id,action,minutes,revision}=e.currentTarget.dataset,token=auth.getToken(),seq=this.seq;this.setData({busy:true,error:''});try{
  if(action==='toggle')await api.put('/api/schedule/reminders',{enabled:!this.data.enabled});
  else if(action==='block'){const block=this.data.blocks.find(b=>b.id===Number(id));if(!block)return;await api.patch('/api/schedule/blocks/'+block.id,{remind:!block.remind,revision:block.revision});}
  else await api.patch('/api/schedule/reminders/'+id,{action,minutes:Number(minutes),revision:Number(revision)});
  if(seq===this.seq&&token===auth.getToken())await this.load();
 }catch(e){if(seq===this.seq&&token===auth.getToken())this.setData({error:e.message});}finally{if(!this.detached&&token===auth.getToken())this.setData({busy:false});}}
});
