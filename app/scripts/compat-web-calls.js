// Executes shipped browser API adapters, drag commit and detail actions in a DOM stub.
// No visible browser, no synthetic replacement of request-building code.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const assert = require('node:assert/strict');
module.exports = async function run(root, add, db) {
  const read = p => fs.readFileSync(path.join(root,'..','public',p),'utf8');
  for (const desktop of [false,true]) {
    const requests=[], errors=[], handlers={};let sheet;
    const element=()=>({classList:{add(){},remove(){}},addEventListener(){},remove(){},
      querySelector:s=>({addEventListener:(event,fn)=>handlers[s]=fn})});
    const context={console,AbortController,setTimeout:fn=>0,clearTimeout(){},requestAnimationFrame:fn=>fn(),
      confirm:()=>true,FP:{url:s=>s,cred:'same-origin'},document:{addEventListener(){},createElement:element,getElementById:()=>({appendChild(){}}),querySelector:()=>null},
      UI:{esc:x=>x,toast:msg=>errors.push(msg),confirm:async()=>true,sheet:s=>{sheet=s;}},
      fetch:async(url,opt={})=>{ requests.push({url,method:opt.method,body:opt.body});
        return fetch('http://127.0.0.1:34584'+url,{...opt,headers:{...opt.headers,Authorization:'Bearer '+'1'.repeat(32)}}); },
      dust(){},window:{addEventListener(){},innerWidth:1000,innerHeight:800,SCH_ENGINE:{minToHHMM:String}}};
    vm.createContext(context);
    vm.runInContext(read(desktop?'web/api.js':'js/api.js')+(desktop?'\nglobalThis.adapter=window.FP_API;':'\nglobalThis.adapter=api;'),context);
    const api=context.adapter;
    let b=await add(desktop?840:780,'custom',null,'2026-12-17');
    const pageSource=read(desktop?'web/schedule-panel.js':'js/pages/home.js');
    const mapped=pageSource.match(/(?:range|rangeRes)\.blocks \|\| \[\]\)\.map\(\(b\) => \(\{([\s\S]*?)\}\)\)/);
    assert.ok(mapped,'shipped range-to-view mapper');
    context.loaded=b;b=vm.runInContext('((b)=>({'+mapped[1]+'}))(loaded)',context);assert.equal(b.revision,0);
    context.container={isConnected:true};
    context.inst={api,onChange(){},onError:err=>errors.push(err.message)};
    const engine=read('js/schedule-engine.js');
    assert.ok(engine.includes('const patch = { revision: b.revision };'), 'shipped drag patch must carry block revision');
    assert.ok(engine.includes('api.unscheduleBlock(b.id, b.revision)'), 'shipped unschedule must carry block revision');
    assert.ok(engine.includes('api.harvestSegment(b.id, b.revision)'), 'shipped harvest must carry block revision');
    const commit=engine.slice(engine.indexOf('    async function commit(write, notice)'),engine.indexOf('    function onKey(e)'));
    assert.ok(commit.includes('async function commit(write, notice)'), 'shipped schedule-engine commit helper');
    vm.runInContext(commit+'\nglobalThis.commit=commit;',context);
    await context.commit(async()=>{ const r=await api.updateBlock(b.id,{start_min:b.startMin+5,revision:b.revision}); b.revision=r.block.revision; });assert.equal(b.revision,1);
    await context.commit(async()=>{ const r=await api.updateBlock(b.id,{duration_min:20,revision:b.revision}); b.revision=r.block.revision; });assert.equal(b.revision,2);
    if(desktop){
      let panel=read('web/schedule-panel.js');
      panel=panel.replace('  let toastTimer = null;', '  window.testDetail = openDetail;\n  refresh = async () => {};\n  let toastTimer = null;');
      // Determine the shipped detail function name, without rewriting its body.
      const name=panel.match(/function (\w+)\(block\) \{\s*\n\s*const E = window.SCH_ENGINE; const A = window.FP_API;/)?.[1];
      assert.ok(name,'desktop detail function');panel=panel.replace('window.testDetail = openDetail','window.testDetail = '+name);
      vm.runInContext(panel,context);context.window.testDetail(b);await handlers['[data-toggle]']();
    }else{
      vm.runInContext(read('js/pages/home.js')+'\nglobalThis.home=HomePage;',context);
      context.home.refresh=async()=>{};context.home.openDetail(b);await sheet.actions.find(x=>x.label==='标记完成').onClick(()=>{});
    }
    let row=await db.get('SELECT * FROM schedule_blocks WHERE id=?',[b.id]);assert.equal(row.done,1);assert.equal(row.revision,3);
    // The stale view is not silently retried after another save.
    const count=requests.length;await context.commit(()=>api.updateBlock(b.id,{title:'stale overwrite',revision:b.revision}));
    assert.equal(requests.length,count+1);assert.ok(errors.length);assert.equal((await db.get('SELECT title FROM schedule_blocks WHERE id=?',[b.id])).title,row.title);
    b={...b,revision:row.revision,done:true};
    if(desktop){context.window.testDetail(b);await handlers['[data-del]']();}
    else {context.home.openDetail(b);await sheet.actions.find(x=>x.label==='删除').onClick(()=>{});}
    assert.ok((await db.get('SELECT deleted_at FROM schedule_blocks WHERE id=?',[b.id])).deleted_at);
    assert.ok(requests.some(x=>x.method==='DELETE'&&x.url.endsWith('revision=3')));
    for(const r of requests.filter(x=>x.method==='PATCH'))assert.equal(typeof JSON.parse(r.body).revision,'number');
    // Old cached payload has no version and must remain rejected, with no state mutation.
    const fresh=await add(desktop?940:900,'custom',null,'2026-12-17');
    const cachedBefore=await db.get('SELECT * FROM schedule_blocks WHERE id=?',[fresh.id]);
    for(const patch of [{start_min:fresh.startMin+5},{duration_min:45},{done:true}])
      await assert.rejects(api.updateBlock(fresh.id,patch),e=>e.status===409);
    await assert.rejects(api.deleteBlock(fresh.id),e=>e.status===409);
    assert.deepEqual(await db.get('SELECT * FROM schedule_blocks WHERE id=?',[fresh.id]),cachedBefore);
    if(process.env.COMPAT_REPORT_DIR)fs.writeFileSync(path.join(process.env.COMPAT_REPORT_DIR,desktop?'desktop-requests.json':'mobile-requests.json'),JSON.stringify(requests,null,2));
  }
};
