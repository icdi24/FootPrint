// Runs real mini-program page controllers against an explicitly selected loopback test backend.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const base = process.env.PARITY_TEST_BASE_URL;
assert.ok(base && /^http:\/\/127\.0\.0\.1:\d+$/.test(base), 'Set PARITY_TEST_BASE_URL to the isolated loopback test backend');
assert.equal(process.env.PARITY_ISOLATED_TEST, '1', 'Explicit isolated-data acknowledgement required');
const root = path.resolve(__dirname, '../miniprogram');
let token = '', count = 0;
const storage = new Map(), calls = [];
const auth = { getToken: () => token };
const wx = {
  showToast() {}, showModal: o => o.success({confirm:true,content:'fixture'}),
  reLaunch(){}, navigateTo(){}, switchTab(){}, setClipboardData(){},
  getStorageSync:k=>storage.get(k), setStorageSync:(k,v)=>storage.set(k,v),removeStorageSync:k=>storage.delete(k),
};
async function request(method, url, body) {
 const call = {method,url,body}; calls.push(call);
 const r=await fetch(base+url,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 call.status = r.status;
 const data=await r.json(); if(!r.ok){const e=new Error(data.error);e.status=r.status;throw e;} return data;
}
const api={get:p=>request('GET',p),post:(p,b={})=>request('POST',p,b),put:(p,b)=>request('PUT',p,b),patch:(p,b)=>request('PATCH',p,b),del:p=>request('DELETE',p)};
function load(file,deps={}) {
 let page;const module={exports:{}};
 vm.runInNewContext(fs.readFileSync(path.join(root,file),'utf8'),{module,Page:p=>page=p,Component:c=>page={data:c.data,...c.methods},require:n=>{if(n.endsWith('-controller')){const key=n.split('/').pop();const mapped={};for(const [k,v]of Object.entries(deps))mapped[k.replace('../../utils/','./')]=v;return load('utils/'+key+'.js',mapped);}if(n==='../../utils/timeline')return require('../miniprogram/utils/timeline');if(n==='../../utils/schedule-gestures')return load('utils/schedule-gestures.js',{'./timeline':require('../miniprogram/utils/timeline'),'./api':api,'./auth':auth});assert.ok(n in deps,n);return deps[n];},wx,Date,Promise,setTimeout,clearTimeout,setInterval,clearInterval,encodeURIComponent});
 if(!page)return module.exports;
 page.data=JSON.parse(JSON.stringify(page.data));
 page.setData=function(update,cb){for(const[k,v]of Object.entries(update)){const keys=k.split('.');let target=this.data;for(const name of keys.slice(0,-1))target=target[name]||(target[name]={});target[keys.at(-1)]=v;}if(typeof cb==='function')cb();};
 return page;
}
const ui={signedIn:()=>!!token,confirm:async()=>true,prompt:async()=>null};
const sch=load('utils/schedule.js',{'./api':api,'./auth':auth});
const page=(name,embedded=false)=>load(embedded?'components/'+name+'-panel/index.js':'pages/'+name+'/'+name+'.js',{'../../utils/tabbar':require('../miniprogram/utils/tabbar'),'../../utils/api':api,'../../utils/auth':auth,'../../utils/page':ui,'../../utils/schedule':sch,'../../utils/status-data':require('../miniprogram/utils/status-data'),'../../utils/journey-art':require('../miniprogram/utils/journey-art'),'../../utils/journey-trip':require('../miniprogram/utils/journey-trip')});
const event=(dataset)=>({currentTarget:{dataset}});
function check(name,fn){fn();count++;console.log('PASS '+name);}
async function main(){
 const suffix=Date.now().toString(36);
 for(let i=0;i<2;i++)await api.post('/api/register',{username:'placeholder_'+suffix+i,password:'fixturePass789'});
 const a=await api.post('/api/register',{username:'parity_'+suffix,password:'fixturePass789'});
 token=a.token;
 const home=page('home');await home.load();check('unpaired home suppresses partner card',()=>assert.equal(home.data.partnerToday,null));
 const big=(await api.post('/api/biggoals',{title:'Parity mainline'})).bigGoal;
 const tasks=page('tasks');
 tasks.data.editor={kind:'todo',title:'Parity A',note:'fixture',estimated_minutes:30,big_goal_id:big.id,due_date:''};
 await tasks.save();check('todo creation links big goal',()=>assert.equal(tasks.data.todos[0].bigGoalId,big.id));
 const todo=tasks.data.todos[0];await tasks.toggle(event({id:todo.id}));
 check('todo completes under default open filter',()=>{
  assert.equal(tasks.data.todoFilter,'open');
  assert.equal(tasks.data.todos.some(t=>t.id===todo.id),false);
  assert.equal(tasks.data.allTodos.find(t=>t.id===todo.id).done,true);
 });
 tasks.setTodoFilter(event({filter:'all'}));
 check('todo visible as done under all filter',()=>assert.equal(tasks.data.todos.find(t=>t.id===todo.id).done,true));
 tasks.setTodoFilter(event({filter:'open'}));
 await tasks.toggle(event({id:todo.id}));check('todo restores into open filter',()=>assert.equal(tasks.data.todos.find(t=>t.id===todo.id).done,false));
 const date=sch.today(), schedule=page('schedule');schedule.data.date=date;
 for(const [start,title]of [[600,'Block A'],[720,'Block B']])await api.post('/api/schedule/blocks',{title,block_date:date,start_min:start,duration_min:15,source_type:'todo',source_id:todo.id});
 await schedule.load();check('schedule camelCase/time mapping',()=>assert.equal(schedule.data.blocks[0].time,'10:00–10:15'));
 const [A,B]=schedule.data.blocks;
 // Two tap events exercise per-block double tap dispatch, not just API calls.
 await schedule.tapBlock(event({id:A.id}));await schedule.tapBlock(event({id:A.id}));
 check('double tap completes A',()=>assert.equal(schedule.data.blocks.find(b=>b.id===A.id).done,true));
 {
  const f1Res=await fetch(base+'/api/schedule/blocks/'+A.id,{method:'PATCH',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({done:false})});
  assert.equal(f1Res.status,409);
 }
 check('F1 legacy PATCH done=false rejected with 409',()=>assert.equal(schedule.data.blocks.find(b=>b.id===A.id).done,true));
 await schedule.tapBlock(event({id:B.id}));
 await new Promise(r=>setTimeout(r,320));
 check('single tap opens block editor after 280ms',()=>assert.equal(schedule.data.editor&&schedule.data.editor.id,B.id));
 schedule.closeEditor();
 await schedule.toggle(event({id:B.id}));
 check('complete B',()=>assert.equal(schedule.data.blocks.find(b=>b.id===B.id).done,true));
 await schedule.toggle(event({id:A.id}));
 check('undo A leaves B complete',()=>{assert.equal(schedule.data.blocks.find(b=>b.id===A.id).done,false);assert.equal(schedule.data.blocks.find(b=>b.id===B.id).done,true);});
 await schedule.toggle(event({id:B.id}));
 check('undo B restores both',()=>assert.ok(schedule.data.blocks.every(b=>!b.done)));
 check('no direct done PATCH',()=>assert.ok(!calls.some(c=>c.url.includes('/schedule/blocks/')&&c.method==='PATCH'&&'done'in c.body)));
 await api.patch('/api/schedule/blocks/'+A.id,{note:'remote edit',revision:schedule.data.blocks[0].revision});
 await schedule.toggle(event({id:A.id}));
 check('stale revision displays conflict without success',()=>assert.ok(schedule.data.error));
 await schedule.load();await schedule.toggle(event({id:A.id}));
 const orchard=page('orchard');orchard.data.date=date;await orchard.load();
 check('orchard reads pending/others/done groups',()=>{assert.equal(orchard.data.items.length,2);assert.equal(orchard.data.stats.done,1);});
 await orchard.action(event({id:A.id,action:'undo'}));
 check('receipt shared across pages',()=>assert.equal(orchard.data.stats.done,0));
 // 退回后来源仍在手牌池：记录位于 returnedInPool，页面必须保留并按网页端状态映射。
 const retTodo=(await api.post('/api/todos',{title:'Parity returned',note:'fixture',estimated_minutes:30,date_tag:'anytime'})).todo;
 const retBlock=(await api.post('/api/schedule/blocks',{title:'Block R',block_date:date,start_min:900,duration_min:15,source_type:'todo',source_id:retTodo.id})).block;
 await orchard.load();
 await orchard.action(event({id:retBlock.id,action:'return'}));
 check('returned block stays in orchard list with mapped state',()=>{
  assert.equal(orchard.data.items.some(x=>x.id===retBlock.id),false);
  const card=orchard.data.returned.find(x=>x.sourceType==='todo'&&x.sourceId===retTodo.id);
  assert.ok(card);
  assert.equal(card.historyState,'returned');
  assert.equal(card.stateText,'已退回');
 });
 // 只固定查找空档的参考时间，日期、时段、返回池和写入仍使用服务端真实数据。
 const findSlot = sch.findNextSlot;
 const slotAt = time => (day, minutes, blocks) =>
   findSlot(day, minutes, blocks, Date.parse(date + 'T' + time + ':00+08:00'));
 sch.findNextSlot = slotAt('23:59');
 await orchard.load();
 const late = orchard.data.returned.find(x => x.sourceId === retTodo.id && x.sourceType === 'todo');
 const beforeLate = calls.length;
 await orchard.quickPlace(event({ id: late.id }));
 check('no slot at 23:59, no late write', () => {
   assert.equal(late.nextStartMin, null);
   assert.equal(late.nextSlotText, '');
   assert.equal(orchard.data.error, '当天暂无合适空档');
   assert.equal(calls.length, beforeLate);
 });
 sch.findNextSlot = slotAt('09:00');
 await orchard.load();
 const replCard=orchard.data.returned.find(x=>x.sourceType==='todo'&&x.sourceId===retTodo.id);
 check('returned card computes valid quickPlace slot',()=>{
  assert.ok(replCard&&replCard.canQuickPlace);
  assert.equal(Number.isInteger(replCard.nextStartMin),true);
  assert.match(replCard.nextSlotText,/^\d{2}:\d{2}$/);
 });
 const partial=(await api.post('/api/schedule/blocks',{title:'Block R partial',block_date:date,start_min:900,duration_min:15,source_type:'todo',source_id:retTodo.id})).block;
 await orchard.load();
 check('returnedInPool maps rescheduled state like web',()=>{
  const card=orchard.data.returned.find(x=>x.sourceType==='todo'&&x.sourceId===retTodo.id);
  assert.ok(card);
  assert.equal(card.rescheduled,true);
  assert.equal(card.historyState,'rescheduled');
  assert.equal(card.stateText,'已重新安排');
 });
 await api.del('/api/schedule/blocks/'+partial.id+'?revision='+partial.revision);
 await orchard.load();
 const quickTarget=orchard.data.returned.find(x=>x.sourceType==='todo'&&x.sourceId===retTodo.id);
 await orchard.quickPlace(event({id:quickTarget.id}));
 sch.findNextSlot = findSlot;
 check('returned card quickPlace writes valid start_min and maps rescheduled',()=>{
  const card=orchard.data.returned.find(x=>x.sourceType==='todo'&&x.sourceId===retTodo.id);
  assert.ok(card);
  assert.equal(card.historyState,'rescheduled');
  assert.equal(card.stateText,'已重新安排');
  const placed=orchard.data.items.find(x=>x.sourceType==='todo'&&x.sourceId===retTodo.id);
  assert.ok(placed&&Number.isInteger(placed.startMin)&&placed.startMin>=420&&placed.startMin+placed.durationMin<=1440);
 });
 const repl=orchard.data.items.find(x=>x.sourceType==='todo'&&x.sourceId===retTodo.id);
 await api.del('/api/schedule/blocks/'+repl.id+'?revision='+repl.revision);
 const yestDate=new Date(Date.parse(date+'T00:00:00Z')-86400000).toISOString().slice(0,10);
 const yestBlock=(await api.post('/api/schedule/blocks',{title:'Yesterday pending',block_date:yestDate,start_min:480,duration_min:30,source_type:'custom'})).block;
 await orchard.load();
 check('orchard exposes yesterdayPending when non-empty',()=>assert.ok(orchard.data.yesterdayPending.some(x=>x.id===yestBlock.id)));
 const reminders=page('reminders');await reminders.load();await reminders.change(event({action:'toggle'}));
 check('reminder setting persisted',()=>assert.equal(reminders.data.enabled,true));
 await api.patch('/api/todos/'+todo.id,{date_tag:'date',due_date:'2026-01-01'});
 await reminders.load();check('due reminder materialized',()=>assert.ok(reminders.data.reminders.length));
 const reminder=reminders.data.reminders[0];await reminders.change(event({...reminder,action:'snooze',minutes:15}));
 check('snooze persists with Asia/Shanghai YYYY-MM-DD HH:mm display',()=>{
  assert.ok(reminders.data.snoozed.length);
  assert.match(reminders.data.snoozed[0].snoozedUntilText,/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.ok(!reminders.data.snoozed[0].snoozedUntilText.endsWith('Z'));
 });
 const delayed=reminders.data.snoozed[0];await reminders.change(event({...delayed,action:'cancel'}));
 check('cancel removes reminder',()=>assert.equal(reminders.data.snoozed.length,0));
 const wish=page('wish');await wish.load();
 wish.openForm();wish.onField({currentTarget:{dataset:{field:'title'}},detail:{value:'Parity wish'}});wish.onField({currentTarget:{dataset:{field:'price_cny'}},detail:{value:'20'}});
 await wish.save();
 check('wish create renders in mine list',()=>assert.equal(wish.data.items.length,1));
 const wId=wish.data.items[0].id;
 wish.editWish(event({id:wId}));wish.onField({currentTarget:{dataset:{field:'title'}},detail:{value:'Parity wish edited'}});
 await wish.save();
 check('wish edit updates title',()=>assert.equal(wish.data.items[0].title,'Parity wish edited'));
 wish.deleteWish(event({id:wId}));await new Promise(r=>setTimeout(r,80));
 check('wish delete removes item',()=>assert.equal(wish.data.items.length,0));
 const campusGifts=await api.get('/api/campus/gifts');
 check('campus gifts defaults redeemEnabled=false',()=>assert.equal(campusGifts.redeemEnabled,false));
 await tasks.load();await tasks.toggle(event({id:todo.id}));
 await api.patch('/api/todos/'+retTodo.id,{done:true});
 await orchard.load();
 check('returned history maps completed state',()=>{
  const card=orchard.data.returned.find(x=>x.sourceType==='todo'&&x.sourceId===retTodo.id);
  assert.ok(card);
  assert.equal(card.historyState,'completed');
  assert.equal(card.stateText,'已完成');
 });
 const journey=page('journey');await journey.load();
 check('journey uses actual days schema',()=>{
  assert.ok(Array.isArray(journey.snapshot?.days)&&journey.snapshot.days.some(d=>Number(d.todos)>=1));
  assert.ok(journey.data.stops.length>=1);
  assert.equal(journey.data.stats.length,4);
 });
 const groups=page('groups');const g=await api.post('/api/groups',{name:'Parity group',isPublic:false});await groups.load();
 check('group list uses myRole',()=>assert.equal(groups.data.groups[0].myRole,'owner'));
 await groups.open(event({id:g.id}));check('group detail closed loop',()=>assert.equal(groups.data.detail.id,g.id));
 const goal=await api.post('/api/groups/'+g.id+'/goals',{title:'Group count',metricType:'count',targetValue:2});
 await api.post('/api/groups/'+g.id+'/goals/'+goal.id+'/contribute',{amount:1});await groups.load();
 check('group contribution reload',()=>assert.equal(groups.data.detail.goals[0].progress,1));
 const weekly=(await api.post('/api/goals',{title:'Weekly parity',type:'daily',freq_mode:'weekly',freq_n:3,duration_min:30,difficulty:3})).goal;
 if(weekly.status==='draft')await api.post('/api/goals/'+weekly.id+'/start');
 await home.load();check('weekly goal enters pending',()=>assert.ok(home.data.pending.some(t=>t.goal.id===weekly.id)));
 const detail=page('goal-detail');detail.onLoad({id:weekly.id});const before=calls.length;await detail.load();
 check('detail does not fetch in onLoad',()=>assert.equal(calls.length-before,1));
 const goalsPage=page('goals');await goalsPage.load();
 check('goals overview starts unchecked with 0/3 weekly progress',()=>{
  const gRow=goalsPage.data.daily.find(x=>x.id===weekly.id);
  assert.ok(gRow);
  assert.equal(gRow.checkedToday,false);
  assert.deepEqual(gRow.weeklyProgress,{done:0,need:3});
 });
 goalsPage.openQuickCheckin(event({id:weekly.id}));
 await goalsPage.submitQuickCheckin();
 check('goals checkin updates today state, weekDone and week/month cells',()=>{
  const gRow=goalsPage.data.daily.find(x=>x.id===weekly.id);
  assert.equal(gRow.checkedToday,true);
  assert.deepEqual(gRow.weeklyProgress,{done:1,need:3});
  assert.ok(goalsPage.data.weekDone>=1);
  assert.equal(goalsPage.data.weekRows.find(r=>r.id===weekly.id).cells.find(c=>c.date===date).done,true);
  assert.equal(goalsPage.data.monthCells.find(c=>c.date===date).checked,true);
 });
 const goalsReborn=page('goals');await goalsReborn.load();
 check('goals recreate re-entry preserves checked state',()=>assert.equal(goalsReborn.data.daily.find(x=>x.id===weekly.id).checkedToday,true));
 await detail.load();
 const ciId=detail.data.monthCheckins.find(c=>c.status==='credited')?.id;
 check('goal-detail credits checked record',()=>{assert.ok(ciId);assert.equal(detail.data.creditedCount,1);assert.equal(detail.data.calCells.find(c=>c.date===date).credited,true);});
 await api.post('/api/checkins/'+ciId+'/revoke',{});
 await goalsReborn.load();await detail.load();
 check('revoked checkin clears overview/week/month and unlights detail while keeping history',()=>{
  assert.equal(goalsReborn.data.daily.find(x=>x.id===weekly.id).checkedToday,false);
  assert.equal(goalsReborn.data.weekRows.find(r=>r.id===weekly.id).cells.find(c=>c.date===date).done,false);
  assert.equal(goalsReborn.data.monthCells.find(c=>c.date===date).checked,false);
  assert.equal(detail.data.creditedCount,0);
  assert.equal(detail.data.checkedToday,false);
  assert.equal(detail.data.calCells.find(c=>c.date===date).credited,false);
  assert.ok(detail.data.monthCheckins.some(c=>c.id===ciId&&c.status==='revoked'));
 });
 const partner=page('partner');await partner.load();const oldCode=partner.data.status.myCode.code;await partner.refreshCode();
 check('pair code rotates with revoke API',()=>assert.notEqual(partner.data.status.myCode.code,oldCode));
 const fresh=page('schedule');fresh.data.date=date;await fresh.load();await fresh.toggle(event({id:A.id}));
 const b=await api.post('/api/register',{username:'other_'+suffix,password:'fixturePass789'});token=b.token;
 check('completion receipts isolated by session',()=>assert.equal(sch.canUndo(A.id),false));
 await assert.rejects(()=>api.get('/api/groups/'+g.id),e=>e.status===403);
 check('other account denied group',()=>{});
 const outsider=await api.get('/api/schedule?from='+date+'&to='+date);check('schedule account isolation',()=>assert.equal(outsider.blocks.length,0));
 const ledger=await api.get('/api/ledger');check('no client points written',()=>assert.equal(ledger.ledger.length,0));
 const moveTodo=await api.post('/api/todos',{title:'Gesture contract',estimated_minutes:30});
 const moveId=moveTodo.todo?.id||moveTodo.id;
 await api.post('/api/schedule/blocks',{title:'Gesture contract',block_date:date,start_min:600,duration_min:30,source_type:'todo',source_id:moveId});
 const moving=page('schedule');moving.data.date=date;await moving.load();const initial=moving.data.blocks[0];
 moving.edit(event({id:initial.id}));moving.data.editor.time='11:15';moving.data.editor.duration_min=45;await moving.save();
 check('schedule edit persists snapped move and duration',()=>{assert.equal(moving.data.blocks[0].startMin,675);assert.equal(moving.data.blocks[0].durationMin,45);});
 const tomorrow=sch.today(Date.now()+86400000);moving.edit(event({id:initial.id}));moving.data.editor.date=tomorrow;await moving.save();
 check('schedule date edit removes block from old day',()=>assert.equal(moving.data.blocks.length,0));
 moving.data.date=tomorrow;await moving.load();check('schedule date edit preserves source and title',()=>{assert.equal(moving.data.blocks[0].sourceId,moveId);assert.equal(moving.data.blocks[0].title,'Gesture contract');});
 const latest=moving.data.blocks[0];moving.edit(event({id:latest.id}));moving.data.editor.revision=initial.revision;moving.data.editor.time='12:00';await moving.save();
 check('failed stale edit retains editor and saved block',()=>{assert.ok(moving.data.editor);assert.ok(moving.data.error);assert.equal(moving.data.blocks[0].startMin,675);});
 await moving.remove(event({id:latest.id}));check('return-to-hand preserves source task',()=>assert.equal(moving.data.blocks.length,0));
 const stillTodo=await api.get('/api/todos');check('source survives unschedule',()=>assert.ok(stillTodo.todos.some(t=>t.id===moveId&&!t.done)));
 await checkSocial(a,b,weekly,ciId,suffix);
 console.log('PASS '+count+' client/controller and live contract checks');
}
main().catch(e=>{console.error(e);process.exitCode=1;});

async function checkSocial(a, b, weekly, revokedId, suffix) {
  const as = account => { token = account.token; };
  const panel = name => page(name, true);
  const results = p => p.data.results;
  const socialGroup = async (embedded) => {
    const label = embedded ? '荔行' : '独立';
    as(a);
    const name = label + suffix;
    const { id } = await api.post('/api/groups', { name, isPublic: true });
    as(b);
    const view = embedded ? panel('groups') : page('groups');
    await view.load();
    view.setData({ q: name });
    await view.search();
    const hit = () => results(view).find(g => g.id === id);
    const endpoint = '/api/groups/' + id + '/apply';
    const attempts = () => calls.filter(c => c.url === endpoint);
    const submit = () => view.apply(event({ id }));
    ui.prompt = async () => '一起打卡';
    await Promise.all([submit(), submit()]);
    check(label + '小组双击只发一次申请', () => {
      assert.equal(attempts().length, 1);
      assert.equal(hit()?.pending, true);
    });
    await view.search({ type: 'tap' });
    assert.equal(hit()?.pending, false);
    await submit();
    check(label + '待审重试收到 409，恢复禁用', () => {
      assert.equal(attempts().at(-1).status, 409);
      assert.equal(hit()?.pending, true);
    });
    async function decide(action) {
      as(a);
      const { applications } = await api.get('/api/groups/' + id);
      assert.equal(applications.length, 1);
      await api.post('/api/groups/applications/' + applications[0].id + '/' + action);
      as(b);
    }
    await decide('reject');
    await view.search();
    assert.equal(hit()?.pending, true);
    await view.search({ type: 'tap' });
    assert.equal(hit()?.pending, false);
    await submit();
    check(label + '驳回后手动搜索可再次申请', () => {
      assert.equal(attempts().at(-1).status, 201);
      assert.equal(hit()?.pending, true);
    });
    await decide('approve');
    await view.search({ type: 'tap' });
    check(label + '获批刷新后出现在我的小组', () => {
      assert.equal(hit(), undefined);
      assert.ok(view.data.groups.some(g => g.id === id));
    });
  };
  await socialGroup(false);
  await socialGroup(true);
  as(a);
  const { myCode } = await api.get('/api/pair/status');
  as(b);
  await api.post('/api/pair/join', { code: myCode.code });
  as(a);
  await api.post('/api/pair/request/' + myCode.code + '/approve');
  const checkin = async () => (await api.post('/api/goals/' + weekly.id + '/checkin', { duration_min: 30 })).checkin;
  const views = [page('partner'), panel('partner')];
  const load = async () => {
    as(b);
    for (const view of views) {
      await view.load();
      assert.equal(view.data.error, '');
      assert.equal(view.data.status.paired, true);
    }
  };
  const challenge = (view, id) => view.openReject(event({ kind: 'checkin', id }));
  const row = (view, id) => view.data.partnerToday.find(c => c.id === id);
  const rejected = [];
  for (const reviewer of views) {
    as(a);
    const prior = (await api.get('/api/ledger')).ledger.reduce((n, r) => n + Number(r.delta), 0);
    const credit = await checkin();
    assert.ok(Number(credit.points) > 0);
    await load();
    for (const view of views) {
      check('仅 credited 计入今日，撤销仅保留历史', () => {
        assert.equal(view.data.drawerCounts.today, '1 条打卡');
        assert.equal(row(view, revokedId).status, 'revoked');
        assert.equal(row(view, credit.id).status, 'credited');
        challenge(view, revokedId);
        assert.equal(view.data.rejectModal, null);
        challenge(view, credit.id);
        assert.equal(view.data.rejectModal.id, credit.id);
      });
    }
    const reason = '未附证明' + credit.id;
    reviewer.onRejectReason({ detail: { value: reason } });
    await reviewer.submitReject();
    await load();
    for (const view of views) {
      check('驳回理由按 ID 补取，已驳回不可再质疑', () => {
        assert.equal(row(view, credit.id).status, 'rejected');
        assert.equal(row(view, credit.id).reason, reason);
        assert.equal(view.data.drawerCounts.today, '0 条打卡');
        challenge(view, credit.id);
        assert.equal(view.data.rejectModal, null);
      });
    }
    rejected.push(credit.id);
    as(a);
    const ledger = await api.get('/api/ledger');
    assert.ok(Number.isFinite(prior));
    assert.equal(ledger.ledger.reduce((n, r) => n + Number(r.delta), 0), prior);
    assert.equal(Number(ledger.ledger[0].balance_after), prior);
  }
  // 覆盖第 100、101 条的分界，全部通过真实打卡和撤销生成。
  for (let i = 0; i < 99; i++) {
    const ci = await checkin();
    await api.post('/api/checkins/' + ci.id + '/revoke');
  }
  await load();
  const { checkins } = await api.get('/api/checkins');
  check('理由补取只限最近 100 条，第 101 条不串用其他理由', () => {
    assert.equal(checkins.length, 100);
    assert.equal(checkins.at(-1).id, rejected[1]);
    for (const view of views) {
      assert.equal(row(view, rejected[1]).reason, '未附证明' + rejected[1]);
      assert.equal(row(view, rejected[0]).reason, '');
      assert.equal(view.data.drawerCounts.today, '0 条打卡');
    }
  });
}
