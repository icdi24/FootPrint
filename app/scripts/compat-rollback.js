const assert=require('node:assert/strict');
const {fence}=require('./rollback-fence');
const {maintenanceServer}=require('./maintenance-server');
module.exports=async({db,old,oldRoot,url,out,start,stop,snapshot,tableNames,check})=>{
  // Stop all application writers before installing this fence in deployment.
  const fixture=await db.run("INSERT INTO verifications(goal_id,submitter_id,reviewer_id,created_at) VALUES(2,1,2,'2026-01-01T00:00:00Z') RETURNING id");
  const before=await snapshot(db,tableNames);
  await fence(db.pool,true);
  const maintenance=maintenanceServer();await new Promise(r=>maintenance.listen(34587,'127.0.0.1',r));
  try {
    for(const method of ['GET','POST','PATCH','DELETE']) {
      const r=await fetch('http://127.0.0.1:34587/api/schedule/blocks/1',{method});assert.equal(r.status,503);
    }
    check('maintenance endpoint blocks old read/write traffic with 503',()=>{});
    const legacy=old.makeDb(db.pool);
    for(const sql of ['UPDATE schedule_blocks SET done=0','DELETE FROM sessions','INSERT INTO schedule_blocks(user_id) VALUES(1)','TRUNCATE schedule_blocks'])
      await assert.rejects(legacy.run(sql),e=>e.code==='55000');
    check('persistent DB fence rejects legacy DML and TRUNCATE',()=>{});
    const logs=[];
    await require(require('node:path').join(oldRoot,'src/verify-auto')).autoApproveOverdue(legacy,{log:(kind,message)=>logs.push({kind,message})});
    assert.ok(logs.some(x=>x.kind==='verify_auto_fail'&&x.message.includes('maintenance write fence')));
    check('actual legacy auto-approval background task is fenced',()=>{});
    // A real old process must fail startup closed, not become a writable rollback site.
    await assert.rejects(start(oldRoot,url,34586,'fenced-old-start'),/exited/);
    check('actual old service startup fails closed under persistent fence',()=>{});
    assert.deepEqual(await snapshot(db,tableNames),before);
    check('fenced legacy startup and background writes preserve all rows',()=>{});
  } finally {await new Promise(r=>maintenance.close(r));await fence(db.pool,false);await db.run('DELETE FROM verifications WHERE id=?',[fixture.id]);}
};
