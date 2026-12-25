const assert = require('node:assert/strict');
module.exports = async ({db,call,check,snapshot,protectedTables}) => {
  const tables=['schedule_blocks','todos','schedule_reminders','harvest_actions',...protectedTables];
  const create=async(date,start,type='custom',id=null,duration=30)=>{
    const r=await call('POST','/schedule/blocks',{block_date:date,start_min:start,duration_min:duration,source_type:type,source_id:id,title:'undo regression'});
    assert.equal(r.status,200,JSON.stringify(r));return r.data.block;
  };
  const ret=async b=>{const r=await call('POST','/schedule/harvest/return',{blockId:b.id,revision:b.revision});assert.equal(r.status,200);return r.data.undoToken;};
  const undo=(token,hp=34584)=>call('POST','/schedule/harvest/undo',{token},1,hp);
  const reject=async token=>{const before=await snapshot(db,tables);assert.equal((await undo(token)).status,409);assert.deepEqual(await snapshot(db,tables),before);};
  const historical=await db.get("SELECT * FROM schedule_blocks WHERE block_date='2026-12-13' AND start_min+duration_min>1440");
  let token=await ret(historical);
  const next=await create('2026-12-14',0);
  await reject(token);
  check('legacy import migrate return next-day occupy undo: 409 zero side effects',()=>{});
  assert.equal((await call('DELETE','/schedule/blocks/'+next.id+'?revision='+next.revision)).status,200);
  const adjacent=await create('2026-12-14',45);
  assert.equal((await undo(token)).status,200);
  await reject(token);
  check('cross-midnight exact adjacent interval allowed; receipt replay rejected',()=>{});
  assert.equal((await call('POST','/schedule/blocks',{block_date:'2026-12-14',start_min:0,duration_min:30,source_type:'custom',title:'overlap'})).status,409);
  check('previous-day active legacy block blocks next-day creation',()=>{});
  let h=await db.get('SELECT * FROM schedule_blocks WHERE id=?',[historical.id]);token=await ret(h);
  const race=await Promise.all([undo(token),call('POST','/schedule/blocks',{block_date:'2026-12-14',start_min:0,duration_min:30,source_type:'custom',title:'race'},1,34585)]);
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
  const overlaps=await db.all(`SELECT a.id FROM schedule_blocks a JOIN schedule_blocks b ON a.user_id=b.user_id AND a.id<b.id
    WHERE a.deleted_at IS NULL AND b.deleted_at IS NULL
    AND a.block_date::date+a.start_min*interval '1 minute'<b.block_date::date+(b.start_min+b.duration_min)*interval '1 minute'
    AND b.block_date::date+b.start_min*interval '1 minute'<a.block_date::date+(a.start_min+a.duration_min)*interval '1 minute'`);
  assert.equal(overlaps.length,0);check('two-process cross-day restore versus create serializes without persisted overlaps',()=>{});
  const previous=await db.get("SELECT * FROM schedule_blocks WHERE block_date='2026-12-11' AND start_min+duration_min>1440");
  const previousToken=await ret(previous);
  const nextDay=await create('2026-12-12',0,'daily',1);const nextToken=await ret(nextDay);
  assert.equal((await undo(previousToken)).status,200);await reject(nextToken);
  check('previous-day legacy block crossing into restored day rejects undo atomically',()=>{});
  const todo=(await call('POST','/todos',{title:'siblings',estimated_minutes:90})).data.todo;
  for(const [type,id,date] of [['todo',todo.id,'2026-12-10'],['daily',1,'2026-12-09'],['mini',2,'2026-12-07'],['big',1,'2026-12-06']]) {
    let a=await create(date,600,type,id),b=await create(date,660,type,id);
    token=await ret(a);assert.equal((await undo(token)).status,200);
    a={...a,revision:2};token=await ret(a);
    assert.equal((await call('PATCH','/schedule/blocks/'+b.id,{revision:b.revision,start_min:700})).status,200);
    await reject(token);check(type+' unchanged sibling allowed; modified sibling rejected atomically',()=>{});
  }
  const a=await create('2026-12-08',600,'daily',1);token=await ret(a);await create('2026-12-08',700,'daily',1);await reject(token);
  check('new same-source arrangement blocks undo atomically',()=>{});
  const capacity=(await call('POST','/todos',{title:'capacity',estimated_minutes:60})).data.todo;
  const ca=await create('2026-12-05',600,'todo',capacity.id);await create('2026-12-05',660,'todo',capacity.id);
  token=await ret(ca);assert.equal((await call('PATCH','/todos/'+capacity.id,{estimated_minutes:30})).status,200);await reject(token);
  check('shrunk todo capacity rejects restore without side effects',()=>{});

};
