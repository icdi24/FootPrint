const geo=require('./timeline'),auth=require('./auth'),api=require('./api');
module.exports={
 repaintTimeline(){const segs=geo.segments(this.data.blocks,this.data.zoomCenter??null),time=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');this.segments=segs;this.setData({blocks:geo.layout(this.data.blocks,segs),ticks:geo.ticks(segs),gridHeight:geo.height(segs),folds:segs.filter(s=>s.fold).map(s=>({...s,center:(s.from+s.to)/2,label:time(s.from)+'–'+time(s.to)}))});this.updateClock();},
 resetZoom(){if(this.dragStart)return;this.setData({zoomCenter:null,gridOffset:0});this.repaintTimeline();},
 zoomFold(e){if(this.data.guest)return;this.setData({zoomCenter:Number(e.currentTarget.dataset.center),gridOffset:0});this.repaintTimeline();},
 onPageScroll(e){const delta=e.scrollTop-(this.scrollTop||0);if(!delta)return;this.scrollTop=e.scrollTop;if(this.dragStart&&!this.dragStart.armed){this.cancelDrag();this.suppressTapUntil=Date.now()+400;return;}if(this.dragStart?.rect){this.dragStart.rect.top-=delta;this.dragStart.rect.bottom-=delta;}if(this.dragStart?.pool){this.dragStart.pool.top-=delta;this.dragStart.pool.bottom-=delta;}},
 cancelDrag(){const d=this.dragStart;clearTimeout(this.dwellTimer);clearTimeout(this.edgeTimer);this.dwellTimer=null;this.edgeTimer=null;this.dragStart=null;if(d?.armed)this.suppressTapUntil=Date.now()+400;this.setData({dragging:null,dropPreview:null});if(d&&d.zoomBefore!==undefined){this.setData({zoomCenter:d.zoomBefore,gridOffset:d.offsetBefore});this.repaintTimeline();this.scrollTop=d.scrollBefore;wx.pageScrollTo({scrollTop:d.scrollBefore,duration:0,success:()=>this.readActualScroll()});}},
 readActualScroll(done){const q=wx.createSelectorQuery().in(this);if(typeof q.selectViewport!=='function'){done?.();return;}q.selectViewport().scrollOffset(r=>{if(r&&Number.isFinite(r.scrollTop))this.onPageScroll({scrollTop:r.scrollTop});done?.();});q.exec();},
 startDrag(e){this.beginGesture(e,'move');},
 startHand(e){this.beginGesture(e,'hand');},
 startResize(e){this.beginGesture(e,e.currentTarget.dataset.mode);},
 beginGesture(e,mode){if(this.data.busy||this.data.guest||!e.touches?.length)return;this.cancelDrag();const ds=e.currentTarget.dataset;
  const item=mode==='hand'?this.data.pool.find(p=>String(p.uid)===String(ds.uid)):this.data.blocks.find(b=>b.id===Number(ds.id));if(!item||item.done)return;
  const t=e.touches[0],d={mode,item:{...item},x:t.clientX,y:t.clientY,last:t,token:auth.getToken(),date:this.data.date,armed:false,zoomBefore:this.data.zoomCenter??null,offsetBefore:this.data.gridOffset||0,scrollBefore:this.scrollTop||0};this.dragStart=d;
  const q=wx.createSelectorQuery().in(this);q.select('.timeline').boundingClientRect(r=>{if(this.dragStart===d&&r){d.rect=r;d.pick=geo.toMinute(d.y-r.top-2-(this.data.gridOffset||0),this.segments||geo.segments(this.data.blocks));}});q.select('.pool-head').boundingClientRect(r=>{if(this.dragStart===d)d.pool=r;});q.exec();
 },
 armDrag(){const d=this.dragStart;if(!d||d.token!==auth.getToken()||d.date!==this.data.date)return;d.armed=true;this.clearTapTimer();this.setData({dragging:{id:d.item.id,title:d.item.title,x:d.last.clientX,y:d.last.clientY}});},
 moveDrag(e){const d=this.dragStart,t=e.touches?.[0];if(!d||!t)return;if(d.token!==auth.getToken()||d.date!==this.data.date){this.cancelDrag();return;}d.last=t;
  if(!d.armed){const dx=t.clientX-d.x,dy=t.clientY-d.y;if(Math.hypot(dx,dy)<6)return;if(Math.abs(dy)>Math.abs(dx)){this.cancelDrag();this.suppressTapUntil=Date.now()+400;return;}this.armDrag();}
  this.setData({dragging:{id:d.item.id,title:d.item.title,x:t.clientX,y:t.clientY}});this.updateDrop(d,t);this.scheduleEdge(d,t);
 },
 updateDrop(d,t){const r=d.rect;if(!r)return;const y=t.clientY-r.top-2-(this.data.gridOffset||0),segs=this.segments||geo.segments(this.data.blocks);const minute=geo.toMinute(y,segs,true);
  const inside=t.clientX>=r.left+48&&t.clientX<=r.right-2&&minute!==null;
  if(!inside){clearTimeout(this.dwellTimer);this.dwellTimer=null;d.dwellAt=null;d.next=null;this.setData({dropPreview:null});return;}
  const original=d.mode==='hand'?{startMin:geo.snap(minute),durationMin:Math.max(15,Math.min(d.item.remainingMinutes||d.item.estimatedMinutes||30,120))}:d.item;
  const next=geo.proposal(d.mode,original,d.mode==='hand'?minute:(d.pick??minute),minute);d.next=next;
  this.setData({dropPreview:{...next,top:geo.toY(next.startMin,segs)+(this.data.gridOffset||0),height:Math.max(8,geo.toY(next.startMin+next.durationMin,segs)-geo.toY(next.startMin,segs)),text:Math.floor(next.startMin/60)+':'+String(next.startMin%60).padStart(2,'0')+' · '+next.durationMin+' 分钟'}});
  if(this.data.zoomCenter!=null)return;
  if(d.dwellAt&&Math.hypot(t.clientX-d.dwellAt.x,t.clientY-d.dwellAt.y)<=12)return;
  clearTimeout(this.dwellTimer);d.dwellAt={x:t.clientX,y:t.clientY};this.dwellTimer=setTimeout(()=>{
   if(this.dragStart!==d||d.token!==auth.getToken())return;const center=geo.toMinute(d.last.clientY-d.rect.top-2,segs,true);if(center==null)return;
   const oldY=geo.toY(center,segs),newSegs=geo.segments(this.data.blocks,center),newY=geo.toY(center,newSegs);const offset=Math.max(0,oldY-newY);
   this.setData({zoomCenter:center,gridOffset:offset});this.repaintTimeline();
   if(newY>oldY){const delta=newY-oldY;this.scrollTop=(this.scrollTop||0)+delta;d.rect.top-=delta;if(d.pool){d.pool.top-=delta;d.pool.bottom-=delta;}wx.pageScrollTo({scrollTop:this.scrollTop,duration:0,success:()=>this.readActualScroll()});}
   d.rect.bottom=d.rect.top+this.data.gridHeight+offset;
   // Keep the finger's minute fixed when density changes.
   d.pick=center;if(d.mode!=='hand'&&d.next)d.item={...d.item,...d.next};this.updateDrop(d,d.last);
  },380);
 },
 scheduleEdge(d,t){clearTimeout(this.edgeTimer);const h=wx.getWindowInfo?wx.getWindowInfo().windowHeight:753,dir=t.clientY<48?-1:t.clientY>h-110?1:0;if(!dir||d.edgePending)return;const target=Math.max(0,(this.scrollTop||0)+dir*12);if(target===(this.scrollTop||0))return;this.edgeTimer=setTimeout(()=>{if(this.dragStart!==d||d.token!==auth.getToken())return;d.edgePending=true;wx.pageScrollTo({scrollTop:target,duration:0,complete:()=>{if(this.dragStart!==d||d.token!==auth.getToken()){d.edgePending=false;return;}this.readActualScroll(()=>{d.edgePending=false;if(this.dragStart!==d||d.token!==auth.getToken())return;this.updateDrop(d,d.last);this.scheduleEdge(d,d.last);});}});},32);},
 async endDrag(e){const d=this.dragStart,t=e.changedTouches?.[0];if(!d)return;const valid=d.armed&&t&&d.token===auth.getToken()&&d.date===this.data.date;
  if(valid)this.updateDrop(d,t);const next=d.next,p=d.pool,inPool=p&&t&&t.clientX>=p.left&&t.clientX<=p.right&&t.clientY>=p.top&&t.clientY<=p.bottom;
  this.cancelDrag();if(!valid)return;
  if(inPool&&d.mode==='move'&&d.item.sourceType!=='custom')return this.remove({currentTarget:{dataset:{id:d.item.id}}});
  if(!next)return;
  if(d.mode==='hand')return this.mutate(()=>api.post('/api/schedule/blocks',{block_date:d.date,start_min:next.startMin,duration_min:next.durationMin,title:d.item.title,source_type:d.item.sourceType,source_id:d.item.id}));
  const current=this.data.blocks.find(b=>b.id===d.item.id);if(!current||current.revision!==d.item.revision)return this.setData({error:'日程已变化，请刷新后重试'});
  if(current.startMin===next.startMin&&current.durationMin===next.durationMin)return;
  return this.mutate(()=>api.patch('/api/schedule/blocks/'+current.id,{block_date:d.date,start_min:next.startMin,duration_min:next.durationMin,revision:current.revision}));
 }
};
