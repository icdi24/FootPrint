const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
module.exports=async root=>{
  const module={exports:{}};vm.runInNewContext(fs.readFileSync(path.join(root,'miniprogram/utils/schedule.js'),'utf8'),{module,require:()=>({}),Date});
  const sch=module.exports,date='2026-12-20';
  assert.equal(sch.findNextSlot(date,30,[],Date.parse(date+'T10:00:00+08:00')),600);
  assert.equal(sch.findNextSlot(date,30,[],Date.parse(date+'T23:45:00+08:00')),null);
  let page,writes=0;vm.runInNewContext(fs.readFileSync(path.join(root,'miniprogram/pages/orchard/orchard.js'),'utf8'),{Page:p=>page=p,require:n=>n.endsWith('/schedule')?{...sch,findNextSlot:()=>null}:n.endsWith('/api')?{post:async()=>{writes++;}}:{},Date});
  page.data={date,items:[],returned:[{id:1,canQuickPlace:true,remainingMinutes:30,nextStartMin:null}]};page.setData=p=>Object.assign(page.data,p);
  await page.quickPlace({currentTarget:{dataset:{id:1}}});assert.equal(writes,0);assert.ok(page.data.error);
};
