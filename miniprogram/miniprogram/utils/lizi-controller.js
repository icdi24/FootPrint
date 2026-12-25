const api=require('./api'),auth=require('./auth'),ui=require('./page');
const requestId=()=> 'mp-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2);
function assistant(r){return {role:'assistant',content:r.reply||'',cards:r.cards||[],failed:!!r.failed,degraded:!!r.degraded,reason:r.reason||'',report:r.report||null,tools:r.toolCalls||r.tools||[],profileChanges:r.profileChanges||[]};}
function metadata(m){return {...m,toolNames:(m.tools||m.toolCalls||[]).map(t=>typeof t==='string'?t:t.name||t.summary||'').filter(Boolean).join('、'),profileSummary:(m.profileChanges||[]).map(p=>typeof p==='string'?p:p.summary||'').filter(Boolean).join('；'),durationSeconds:Math.round((m.report?.durationMs||0)/1000)};}
function present(messages){
 const accepted=new Set(),drafts=new Map();for(const m of messages)for(const c of m.cards||[]){if(c.offerId!=null&&['plan_draft','profile_applied','goal_applied'].includes(c.type))accepted.add(String(c.offerId));if(c.draft){const prev=drafts.get(String(c.draft.id));if(!prev||prev.revision<c.draft.revision||(prev.revision===c.draft.revision&&prev.status!=='applied'))drafts.set(String(c.draft.id),c.draft);}}
 return messages.map(m=>({...metadata(m),cards:(m.cards||[]).map(c=>({...c,draft:c.draft?{...c.draft,steps:(c.draft.steps||[]).map(step=>({...step,dependencies:(step.dependsOn||[]).map(id=>(c.draft.steps||[]).find(s=>s.id===id)?.title||id).join('、')}))}:null,accepted:accepted.has(String(c.id))||c.status==='accepted',latest:!c.draft||drafts.get(String(c.draft.id))===c.draft,offer:['plan_offer','profile_offer','goal_offer'].includes(c.type),label:c.type==='profile_offer'?'同意更新画像':c.type==='goal_offer'?'确认创建':'同意出草案'}))}));
}
module.exports = () => ({
 data:{messages:[],text:'',busy:false,loading:true,error:'',activeRequest:''},
 onShow(){if(!ui.signedIn())return;const token=auth.getToken();if(token!==this.pageToken){this.pageToken=token;this.operation=(this.operation||0)+1;this.setData({messages:[],text:'',busy:false,activeRequest:''});}if(!this.data.busy)this.load();},
 onUnload(){this.operation=(this.operation||0)+1;this.loadSeq=(this.loadSeq||0)+1;},
 async load(){const token=auth.getToken(),seq=this.loadSeq=(this.loadSeq||0)+1;this.setData({loading:true,error:''});try{const r=await api.get('/api/zoowy/messages?limit=40');if(token===auth.getToken()&&seq===this.loadSeq)this.setData({messages:present(r.messages||[])});}catch(e){if(token===auth.getToken()&&seq===this.loadSeq)this.setData({error:e.message});}finally{if(token===auth.getToken()&&seq===this.loadSeq)this.setData({loading:false});}},
 toggleReport(e){const index=Number(e.currentTarget.dataset.index);this.setData({messages:this.data.messages.map((m,i)=>i===index?{...m,reportOpen:!m.reportOpen}:m)});},
 input(e){this.setData({text:e.detail.value});},
 async clear(){if(this.data.busy)return;const token=auth.getToken();if(!await ui.confirm('清空聊天','清空本人 AI 聊天与摘要？未确认提议会失效，已确认目标和画像仍保留。')||token!==auth.getToken()||this.data.busy)return;this.loadSeq=(this.loadSeq||0)+1;const op=this.operation=(this.operation||0)+1;this.setData({busy:true,loading:false,error:''});try{await api.del('/api/zoowy/history');if(token===auth.getToken()&&op===this.operation)this.setData({messages:[]});}catch(e){if(token===auth.getToken()&&op===this.operation)this.setData({error:e.message});}finally{if(token===auth.getToken()&&op===this.operation)this.setData({busy:false});}},
 async run(action,id=''){
  if(this.data.busy)return;const token=auth.getToken(),op=this.operation=(this.operation||0)+1,current=()=>token===auth.getToken()&&op===this.operation;
  this.setData({busy:true,error:'',status:'',activeRequest:id});
  try{const m=await action();if(current())this.setData({messages:present([...this.data.messages,m])});}
  catch(e){if(!current())return;
   if(e.code==='turn_cancelled'||(e.status===409&&/停止/.test(e.message)))this.setData({status:'已停止本轮。'});
   else if(id&&(!e.status||e.code==='outcome_unknown')){
    try{const turn=await api.get('/api/zoowy/turns/'+encodeURIComponent(id));if(!current())return;
     if(turn.state==='done'&&turn.result){const r=turn.result,m=r.reply!==undefined?assistant(r):{role:'assistant',content:'',cards:[r.card||r],report:turn.report};this.setData({messages:present([...this.data.messages,m]),status:'已取回本轮结果。'});}
     else this.setData({error:'本轮结果尚未确认，请稍后重新打开聊天查看。'});
    }catch(_){if(current())this.setData({error:'本轮结果尚未确认，请稍后重新打开聊天查看。'});}
   }else this.setData({error:e.message});
  }finally{if(current())this.setData({busy:false,activeRequest:''});}
 },
 send(){const message=this.data.text.trim();if(!message||this.data.busy||this.data.loading)return;const id=requestId();this.setData({messages:[...this.data.messages,{role:'user',content:message}],text:''});return this.run(async()=>{const r=await api.post('/api/zoowy/chat',{message,requestId:id},180000);return assistant(r);},id);},
 async stop(){const id=this.data.activeRequest;if(!id||this.data.stopping)return;const token=auth.getToken(),op=this.operation;const current=()=>token===auth.getToken()&&op===this.operation;this.setData({stopping:true,status:'正在停止，请等待服务端确认…'});try{let result=await api.post('/api/zoowy/turns/'+encodeURIComponent(id)+'/cancel',{});for(let i=0;i<120&&['running','cancelling'].includes(result.state);i++){await new Promise(resolve=>setTimeout(resolve,500));if(!current())return;result=await api.get('/api/zoowy/turns/'+encodeURIComponent(id));}if(!current())return;this.setData({status:result.state==='cancelled'?'已停止本轮，已提交的变更保留在记录中。':result.state==='done'?'本轮已完成，可查看结果。':['failed','expired'].includes(result.state)?'本轮已结束，可查看运行详情。':'停止结果尚未确认，请稍后查看。'});if(['cancelled','done','failed','expired'].includes(result.state)){this.operation++;this.setData({busy:false,activeRequest:''});await this.load();}}catch(e){if(current())this.setData({error:e.message});}finally{if(token===auth.getToken())this.setData({stopping:false});}},
 apply(e){const {message,card}=e.currentTarget.dataset,c=this.data.messages[Number(message)]?.cards[Number(card)];if(!c||this.data.busy)return;if(c.offer&&!c.accepted){const id=requestId();return this.run(async()=>{const r=await api.post('/api/zoowy/offers/'+encodeURIComponent(c.id)+'/accept',{requestId:id,revision:c.revision},180000);if(!r?.card)throw new Error('服务没有返回操作状态，请重新打开聊天查看');return {role:'assistant',content:'',cards:[r.card]};},id);}if(c.draft&&c.latest&&c.draft.status==='ready'&&Number.isInteger(c.draft.revision))return this.run(async()=>{const r=await api.post('/api/zoowy/drafts/'+encodeURIComponent(c.draft.id)+'/confirm',{revision:c.draft.revision});return {role:'assistant',content:'',cards:[r.card]};});},
 schedule(){this.setData({plannerOpen:true});}, closePlanner(){this.setData({plannerOpen:false});}
});
