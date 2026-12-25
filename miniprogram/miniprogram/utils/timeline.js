const PAD=12, COMPACT=32, ZOOM=112, FOLD=21;
const clamp=(n,a,b)=>Math.max(a,Math.min(n,b));
const snap=n=>Math.round(n/15)*15;
function segments(blocks=[],center=null){
 const from=Math.min(420,...blocks.map(b=>Math.max(0,Math.floor(b.startMin/60)*60))),to=1440;
 const specs=[];
 if(center==null)specs.push({from,to,scale:COMPACT});
 else{
  let start=Math.max(from,Math.floor((center-120)/15)*15),end=Math.min(to,Math.ceil((center+120)/15)*15);
  // A fold must not bisect a visible block. Extend the window across every
  // intersecting block, including chains crossing a newly extended boundary.
  let changed=true;
  while(changed){changed=false;for(const b of blocks){const a=Math.max(from,b.startMin),z=Math.min(to,b.startMin+b.durationMin);if(a<end&&z>start){if(a<start){start=a;changed=true;}if(z>end){end=z;changed=true;}}}}
  if(start-from<15)start=from;if(to-end<15)end=to;
  if(start>from)specs.push({from,to:start,fold:true});specs.push({from:start,to:end,scale:ZOOM});if(end<to)specs.push({from:end,to,fold:true});
 }
 let y=PAD;return specs.map(s=>{const h=s.fold?FOLD:(s.to-s.from)*s.scale/60,r={...s,y,h};y+=h;return r;});
}
function height(segs){const last=segs[segs.length-1];return last.y+last.h+PAD;}
function toY(min,segs){for(const s of segs){if(min<=s.to)return s.y+clamp((min-s.from)/(s.to-s.from),0,1)*s.h;}return height(segs)-PAD;}
function toMinute(y,segs,strict=false){if(y<PAD||y>height(segs)-PAD)return null;const s=segs.find((s,i)=>y<s.y+s.h||i===segs.length-1);return strict&&s.fold?null:s.from+(y-s.y)/s.h*(s.to-s.from);}
function ticks(segs){const result=[];for(const s of segs){if(s.fold)continue;const step=s.scale===ZOOM?15:60;for(let m=Math.ceil(s.from/step)*step;m<=s.to;m+=step){result.push({minute:m,hour:m/60,label:String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0'),top:toY(m,segs),showLabel:s.scale===ZOOM?m%60===0:(m-420)%120===0||m===1440,edge:m===segs[0].from?'first':m===1440?'last':''});}}return result;}
function layout(blocks,segs){const mapped=blocks.map(b=>{const top=toY(b.startMin,segs),h=Math.max(8,toY(b.startMin+b.durationMin,segs)-top);return {...b,top,height:h,hitTop:Math.max(PAD,top-(Math.max(24,h)-h)/2),hitHeight:Math.max(24,h),folded:segs.some(s=>s.fold&&b.startMin>=s.from&&b.startMin+b.durationMin<=s.to)};});
 // Expanded hit regions must not cover an adjacent block's visible face.
 return mapped.map(b=>{let start=b.hitTop,end=Math.min(height(segs)-PAD,start+b.hitHeight);for(const other of mapped){if(other===b||other.folded)continue;if(other.startMin+other.durationMin<=b.startMin)start=Math.max(start,(other.top+other.height+b.top)/2);if(b.startMin+b.durationMin<=other.startMin)end=Math.min(end,(b.top+b.height+other.top)/2);}return {...b,hitTop:start,hitHeight:Math.max(b.height,end-start)};});}
function proposal(mode,original,pick,current){const delta=current-pick;if(mode==='resize-top'){const end=original.startMin+original.durationMin,start=clamp(snap(original.startMin+delta),0,end-15);return {startMin:start,durationMin:end-start};}if(mode==='resize-bottom')return {startMin:original.startMin,durationMin:clamp(snap(original.durationMin+delta),15,1440-original.startMin)};return {startMin:clamp(snap(original.startMin+delta),0,1440-original.durationMin),durationMin:original.durationMin};}
module.exports={PAD,COMPACT,ZOOM,FOLD,segments,height,toY,toMinute,ticks,layout,proposal,snap,clamp};
