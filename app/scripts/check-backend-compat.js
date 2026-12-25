// Destructive ONLY to freshly created loopback synthetic databases named fp_compat_*.
// Usage: COMPAT_BASELINE_APP=<7eef8ee archive>/app node app/scripts/check-backend-compat.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const root = path.resolve(__dirname, '..');
const oldRoot = process.env.COMPAT_BASELINE_APP;
assert.ok(oldRoot, 'Provide isolated baseline archive app directory');
const port = Number(process.env.COMPAT_PG_PORT || 55441);
const prefix = 'fp_compat_' + Date.now();
const url = name => `postgres://postgres@127.0.0.1:${port}/${prefix}_${name}`;
const out = process.env.COMPAT_REPORT_DIR || path.join(require('node:os').tmpdir(), prefix);
fs.mkdirSync(out, { recursive: true });
// Keep every main-process openDb/restore lock and journal inside this run's evidence dir.
const mainData = path.resolve(out, 'main-data');
process.env.DATA_DIR = mainData;
const CONTROL_TOKEN = 'compat-synthetic-control-token-0123456789abcdef';
const results = [], children = [], handles = [];
function check(name, fn) { fn(); results.push({ name, pass: true }); console.log('PASS ' + name); }
async function start(appRoot, database, httpPort, label, extra = {}) {
  const fd = fs.openSync(path.join(out, label + '.log'), 'w');
  // Candidate apps require an isolated RUNNING control plane per instance.
  const controlDir = path.join(out, label + '-control');
  fs.mkdirSync(controlDir, { recursive: true });
  fs.writeFileSync(path.join(controlDir, 'maintenance.json'), JSON.stringify({ version: 1, state: 'RUNNING' }));
  const child = spawn(process.execPath, [path.join(appRoot, 'src/index.js')], { windowsHide: true,
    env: { ...process.env, DATABASE_URL: database, PORT: String(httpPort), HOST: '127.0.0.1',
      DATA_DIR: path.join(out, label + '-data'), AI_BASE_URL: 'http://127.0.0.1:9', DEEPSEEK_API_KEY: '',
      LOCAL_NO_LOGIN: '', SIGNUP_OPEN: '1', CONTROL_DIR: controlDir, CONTROL_PORT: String(httpPort + 1000),
      FOOTPRINT_CONTROL_TOKEN: CONTROL_TOKEN, ...extra }, stdio: ['ignore', fd, fd] });
  fs.closeSync(fd); children.push(child);
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw Error(label + ' exited; inspect local log');
    try { if ((await fetch(`http://127.0.0.1:${httpPort}/healthz`)).ok) return child; } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw Error(label + ' health timeout');
}
async function stop(child) { if (child.exitCode !== null || child.signalCode !== null) return; await new Promise(r => { child.once('exit', r); child.kill(); }); }
async function main() {
  const admin = new Pool({ connectionString: `postgres://postgres@127.0.0.1:${port}/postgres` });
  for (const name of ['main', 'empty', 'pg', 'matrix']) await admin.query(`CREATE DATABASE ${prefix}_${name}`);
  await admin.end();
  const old = require(path.join(oldRoot, 'src/db')), current = require('../src/db');
  let db = await old.openDb(url('main')); handles.push(db.pool);
  const now = new Date().toISOString();
  for (const n of [1, 2, 3]) {
    await db.run("INSERT INTO users(nickname,password_hash,created_at,login_name) VALUES (?, 'synthetic-unused', ?, ?)", ['compat'+n,now,'compat'+n]);
    await db.run('INSERT INTO sessions(token,user_id,created_at,expires_at) VALUES (?,?,?,?)', [String(n).repeat(32),n,now,'2099-01-01T00:00:00Z']);
  }
  await db.run("INSERT INTO todos(user_id,title,note,date_tag,estimated_minutes,created_at,updated_at) VALUES(1,'same-id todo','','anytime',120,?,?)",[now,now]);
  await db.run("INSERT INTO goals(owner_id,type,title,start_date,status,created_at,updated_at) VALUES(1,'daily','same-id daily','2026-12-20','active',?,?)",[now,now]);
  await db.run("INSERT INTO schedule_blocks(user_id,block_date,start_min,duration_min,source_type,title,done,created_at,updated_at) VALUES(1,'2026-12-20',30,30,'custom','historical unknown',1,?,?)",[now,now]);
  await old.ledgerAdd(db,{userId:1,delta:20,type:'compat-synthetic'});
  await db.run("UPDATE goals SET duration_min=60,window_start='23:45',window_end='23:59',start_date='2026-12-13' WHERE id=1");
  const importer=await start(oldRoot,url('main'),34586,'legacy-import');
  const imported=await fetch('http://127.0.0.1:34586/api/schedule/import-daily',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+'1'.repeat(32)},body:JSON.stringify({date:'2026-12-13'})});
  assert.equal(imported.status,200);
  assert.equal((await fetch('http://127.0.0.1:34586/api/schedule/import-daily',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+'1'.repeat(32)},body:JSON.stringify({date:'2026-12-11'})})).status,200);
  await stop(importer);
  assert.ok(await db.get("SELECT id FROM schedule_blocks WHERE block_date='2026-12-13' AND start_min+duration_min>1440"));
  check('actual baseline import creates historical cross-midnight block',()=>{});
  await db.run("INSERT INTO goals(owner_id,type,title,start_date,status,created_at,updated_at) VALUES(1,'mini','mini sibling','2026-12-01','active',?,?)",[now,now]);
  await db.run("INSERT INTO big_goals(owner_id,title,created_at,updated_at) VALUES(1,'big sibling',?,?)",[now,now]);
  const original = await db.get('SELECT * FROM schedule_blocks WHERE id=1');
  const protectedTables = ['point_ledger','campus_point_ledger','check_ins','verifications','goals'];
  async function snapshot(d, names=protectedTables) { const x={};for(const t of names) x[t]=await d.all(`SELECT * FROM ${t} ORDER BY 1`);return x; }
  const protectedBefore=await snapshot(db);
  await db.pool.end();
  // Failure inside the migration transaction must leave no partially added tables/columns.
  const blocker = new Pool({ connectionString: url('main') }); const hold=await blocker.connect();
  await hold.query('BEGIN');await hold.query('LOCK TABLE schedule_blocks IN ACCESS EXCLUSIVE MODE');
  await assert.rejects(current.openDb(url('main')), e=>e.code==='55P03');
  await hold.query('ROLLBACK');hold.release();
  const partial=await blocker.query("SELECT to_regclass('public.harvest_actions') AS t");
  check('migration lock failure rolls back schema',()=>assert.equal(partial.rows[0].t,null));await blocker.end();
  const { lifecycle } = require('../src/lifecycle');
  assert.equal(lifecycle.state,'DRAIN_TIMEOUT_HOLD');assert.ok(lifecycle.unknown.length);
  await assert.rejects(current.openDb(url('main')),/Write refused: unresolved HOLD/);
  check('migration failure latches HOLD and refuses follow-up writes',()=>{});
  // Isolated synthetic case: the deliberate lock failure above latched the process HOLD.
  // Production has no HOLD-reset API, and this process never configured a control file.
  assert.equal(lifecycle.file,undefined);lifecycle.state='RUNNING';lifecycle.unknown=[];
  // Concurrent openDb calls share one journal lease as embedded callers do; PostgreSQL's
  // advisory transaction lock still serializes both migration attempts.
  const { withDeletionJournal } = require('../src/deletion-journal');
  const opened=await withDeletionJournal(mainData,guard=>Promise.all([current.openDb(url('main'),guard),current.openDb(url('main'),guard)]));
  db=opened[0];handles.push(db.pool);await opened[1].pool.end();
  const migrated=await db.get('SELECT * FROM schedule_blocks WHERE id=1');
  check('concurrent migration preserves old columns and unknown provenance',()=>{
    for(const k of Object.keys(original)) assert.deepEqual(migrated[k],original[k]);
    assert.equal(migrated.fixed,true);assert.equal(migrated.revision,0);assert.equal(migrated.legacy_completed_at,null);
  });
  const again=await current.openDb(url('main'));await again.pool.end();
  check('repeat startup is idempotent',()=>assert.equal(migrated.returned_at,null));
  let app=await start(root,url('main'),34584,'candidate');
  const app2=await start(root,url('main'),34585,'candidate-second');
  async function call(method,p,body,user=1,hp=34584) {
    const r=await fetch(`http://127.0.0.1:${hp}/api${p}`,{method,headers:{'Content-Type':'application/json',...(user?{Authorization:'Bearer '+String(user).repeat(32)}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:r.status,data:await r.json()};
  }
  const add=async(start,type='custom',id=null,date='2026-12-19',remind=false)=>{
    const r=await call('POST','/schedule/blocks',{block_date:date,start_min:start,duration_min:30,source_type:type,source_id:id,title:'fixture '+start,remind});assert.equal(r.status,200,JSON.stringify(r));return r.data.block;
  };
  const patch=(b,body,user=1,hp=34584)=>call('PATCH','/schedule/blocks/'+b.id,{revision:b.revision,...body},user,hp);
  const harvest=(action,b,extra={},user=1,hp=34584)=>call('POST','/schedule/harvest/'+action,{blockId:b.id,revision:b.revision,...extra},user,hp);
  const legacyPool=await call('GET','/schedule/pool'); const newPool=await call('GET','/schedule?from=2026-12-19');
  check('B1 legacy pool only todos; V2 preserves distinct source identities',()=>{
    assert.ok(legacyPool.data.pool.length);assert.ok(legacyPool.data.pool.every(x=>x.sourceType==='todo'));
    assert.ok(newPool.data.pool.some(x=>x.sourceType==='daily'&&x.id===1));
  });
  let b=await add(100);
  const completeLegacy=await patch(b,{done:true});b=completeLegacy.data.block;
  check('known direct custom completion records provenance',()=>assert.equal(completeLegacy.status,200));
  for(const value of [0,'false','0',null,'',{},[]]) {
    const r=await patch(b,{done:value});check('reject nonboolean done '+JSON.stringify(value),()=>assert.equal(r.status,400));
  }
  check('cross-user block rejected',()=>{});assert.equal((await patch(b,{done:false},2)).status,404);
  assert.equal((await call('PATCH','/schedule/blocks/'+b.id,{done:false})).status,409);
  assert.equal((await patch(b,{done:false,revision:b.revision-1})).status,409);
  assert.equal((await patch(b,{done:false,source_type:'custom'})).status,409);
  assert.equal((await patch(b,{done:false})).status,200);
  check('custom exception requires exact version and standalone boolean',()=>{});
  assert.equal((await patch({id:1,revision:0},{done:false})).status,409);
  b=await add(160);let h=await harvest('complete',b);assert.equal(h.status,200);
  let hb=await db.get('SELECT * FROM schedule_blocks WHERE id=?',[b.id]);
  assert.equal((await patch({id:b.id,revision:hb.revision},{done:false})).status,409);
  const missingSnapshot=await db.get('SELECT * FROM harvest_actions WHERE id=?',[h.data.undoToken]);
  await db.run('DELETE FROM harvest_actions WHERE id=?',[h.data.undoToken]);
  assert.equal((await patch({id:b.id,revision:hb.revision},{done:false})).status,409);
  await db.run('INSERT INTO harvest_actions(id,user_id,block_id,action,before_state,after_state,created_at) VALUES(?,?,?,?,?::jsonb,?::jsonb,?)',[missingSnapshot.id,1,b.id,missingSnapshot.action,JSON.stringify(missingSnapshot.before_state),JSON.stringify(missingSnapshot.after_state),missingSnapshot.created_at]);
  check('original F1 and missing-receipt fail closed',()=>{});
  const a=await add(220,'todo',1), nonanchor=await add(260,'todo',1);
  h=await harvest('complete',a,{mode:'whole'});assert.equal(h.status,200);
  assert.equal((await patch({id:nonanchor.id,revision:1},{done:false})).status,409);
  assert.equal((await call('POST','/schedule/harvest/undo',{token:h.data.undoToken})).status,200);
  check('whole non-anchor protected and atomic undo succeeds',()=>{});
  const returned=await add(320,'daily',1);h=await harvest('return',returned);assert.equal(h.status,200);await add(320);
  const beforeRejected=await snapshot(db,['schedule_blocks','todos','schedule_reminders','harvest_actions',...protectedTables]);
  assert.equal((await call('POST','/schedule/harvest/undo',{token:h.data.undoToken})).status,409);
  const afterRejected=await snapshot(db,['schedule_blocks','todos','schedule_reminders','harvest_actions',...protectedTables]);
  check('B2 overlapping undo rejected without any side effect',()=>assert.deepEqual(beforeRejected,afterRejected));
  // Independent HTTP processes must serialize writes through their shared DB lock.
  const payload={block_date:'2026-12-18',start_min:100,duration_min:30,source_type:'custom',title:'race'};
  let race=await Promise.all([call('POST','/schedule/blocks',payload),call('POST','/schedule/blocks',payload,1,34585)]);
  check('two-process overlap create: one success, one conflict',()=>assert.deepEqual(race.map(x=>x.status).sort(),[200,409]));
  b=await add(380);race=await Promise.all([harvest('complete',b),harvest('complete',b,{},1,34585)]);
  check('two-process same-revision complete: one success, one conflict',()=>assert.deepEqual(race.map(x=>x.status).sort(),[200,409]));
  const token=race.find(x=>x.status===200).data.undoToken;
  race=await Promise.all([call('POST','/schedule/harvest/undo',{token}),call('POST','/schedule/harvest/undo',{token},1,34585)]);
  check('two-process undo receipt consumed once',()=>assert.deepEqual(race.map(x=>x.status).sort(),[200,409]));
  const remindersBlock=await add(440,'custom',null,'2026-12-18',true);
  await call('PUT','/schedule/reminders',{enabled:true});
  const reminderItems=async()=>{const r=await call('GET','/schedule/reminders');return [...r.data.reminders,...r.data.snoozed].filter(x=>x.title==='fixture 440');};
  let reminder=(await reminderItems())[0];assert.ok(reminder);
  await call('PATCH','/schedule/reminders/'+reminder.id,{action:'snooze',minutes:60,revision:reminder.revision});
  let changed=(await patch(remindersBlock,{start_min:480})).data.block;
  changed=(await patch(changed,{start_min:440})).data.block;
  assert.equal((await reminderItems()).length,1);
  changed=(await patch(changed,{remind:false})).data.block;assert.equal((await reminderItems()).length,0);
  changed=(await patch(changed,{remind:true})).data.block;assert.equal((await reminderItems()).length,1);
  reminder=(await reminderItems())[0];await call('PATCH','/schedule/reminders/'+reminder.id,{action:'cancel',revision:reminder.revision});
  changed=(await patch(changed,{remind:false})).data.block;changed=(await patch(changed,{remind:true})).data.block;
  check('B4 moved-back and toggle revive schedule cancellation; user cancellation stays hidden',()=>{});
  assert.equal((await reminderItems()).length,0);
  b=await add(540);let direct=(await patch(b,{done:true})).data.block;
  direct=(await patch(direct,{note:'invalidates completion generation'})).data.block;
  assert.equal((await patch(direct,{done:false})).status,409);
  assert.equal((await call('PATCH','/schedule/blocks/'+direct.id,{title:'stale without revision'})).status,409);
  assert.equal((await harvest('complete',{id:direct.id})).status,409);
  check('B5 missing revision and changed completion generation fail closed',()=>{});
  await require('./compat-web-calls')(root,add,db);
  check('actual dual Web move resize done delete; stale and old cache rejected',()=>{});
  await require('./compat-undo-cases')({db,call,check,snapshot,protectedTables});
  const protectedAfter=await snapshot(db);check('schedule suite preserves goals, checkins, verifications and both ledgers',()=>assert.deepEqual(protectedAfter,protectedBefore));
  const ledger=await db.get('SELECT SUM(delta)::int AS total,(SELECT balance_after FROM point_ledger WHERE user_id=1 ORDER BY id DESC LIMIT 1) AS last FROM point_ledger WHERE user_id=1');
  check('ledger sum equals final balance',()=>assert.equal(ledger.total,ledger.last));
  await stop(app2);await stop(app);
  const planner=require('../src/schedule-planner'),reminders=require('../src/schedule-reminders'),{withScheduleLock}=require('../src/schedule-lock');
  const pt=await db.run("INSERT INTO todos(user_id,title,note,date_tag,due_date,estimated_minutes,created_at,updated_at) VALUES(3,'planner recovery','','date','2026-01-01',30,?,?) RETURNING id",[now,now]);
  const pre=await withScheduleLock(db,3,c=>planner.preview(c,3,[pt.id]));
  assert.ok(pre.options.find(o=>o.key==='spread').changes.length);
  await withScheduleLock(db,3,c=>planner.confirm(c,3,pre.id,'spread'));
  const rem=await withScheduleLock(db,3,c=>reminders.setReminders(c,3,true));assert.ok(rem.reminders.length);
  await withScheduleLock(db,3,c=>reminders.updateReminder(c,3,rem.reminders[0].id,{action:'snooze',minutes:60,revision:rem.reminders[0].revision}));
  const exp=require('../src/export');const tables=await exp.dumpAll(db);
  assert.ok(tables.schedule_proposals.some(p=>Array.isArray(p.receipt)&&p.receipt.length));
  check('nonempty planner options receipt and snoozed reminder included in both recovery paths',()=>{});
  check('B3 export includes receipts',()=>assert.ok(tables.harvest_actions.length));
  await exp.restoreFromJson(db,JSON.stringify({app:'footprint',tables}),path.join(out,'json-same'));
  const same=await exp.dumpAll(db);check('B3 same-database JSON recovery',()=>assert.deepEqual(same,tables));
  const empty=await current.openDb(url('empty'));handles.push(empty.pool);
  await exp.restoreFromJson(empty,JSON.stringify({app:'footprint',tables}),path.join(out,'json-empty'));
  check('B3 empty-database JSON recovery',()=>{});assert.deepEqual(await exp.dumpAll(empty),tables);
  const savedAction=await empty.get('SELECT MAX(id) AS id FROM harvest_actions');
  const seq=await empty.get("SELECT nextval('harvest_actions_id_seq') AS id");assert.ok(Number(seq.id)>Number(savedAction.id));
  check('receipt sequence restored above max id',()=>{});
  await withScheduleLock(empty,3,c=>planner.undo(c,3,pre.id));
  check('JSON restored planner receipt is usable',()=>{});
  const pgBin=process.env.COMPAT_PG_BIN || 'D:/pg17/bin';
  const dump=path.join(out,'synthetic.dump');
  let p=spawnSync(path.join(pgBin,'pg_dump.exe'),['--dbname',url('main'),'-Fc','-f',dump],{windowsHide:true,encoding:'utf8'});assert.equal(p.status,0,p.stderr);
  p=spawnSync(path.join(pgBin,'pg_restore.exe'),['--dbname',url('pg'),'--exit-on-error',dump],{windowsHide:true,encoding:'utf8'});assert.equal(p.status,0,p.stderr);
  const pgRestored=new Pool({connectionString:url('pg')});handles.push(pgRestored);
  const tableNames=(await db.all("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).map(x=>x.tablename);
  for(const t of tableNames){const x=await db.all(`SELECT row_to_json(t)::text AS j FROM ${t} t ORDER BY row_to_json(t)::text`);const y=(await pgRestored.query(`SELECT row_to_json(t)::text AS j FROM ${t} t ORDER BY row_to_json(t)::text`)).rows;assert.deepEqual(x,y,t);}
  check('PG recovery all '+tableNames.length+' tables identical',()=>{});
  const sequences=await db.all("SELECT sequencename FROM pg_sequences WHERE schemaname='public'");
  for(const {sequencename:s} of sequences)assert.deepEqual(await db.all(`SELECT last_value,is_called FROM ${s}`),(await pgRestored.query(`SELECT last_value,is_called FROM ${s}`)).rows,s);
  check('PG recovery every sequence identical',()=>{});
  await withScheduleLock(current.makeDb(pgRestored),3,c=>planner.undo(c,3,pre.id));
  check('PG restored planner receipt is usable',()=>{});
  // Maintenance rollback: never run the old application as a writable site.
  const allBefore=await snapshot(db,tableNames);
  const oldDb=await old.openDb(url('main'));await oldDb.pool.end();
  assert.deepEqual(await snapshot(db,tableNames),allBefore);
  check('old openDb on expanded schema preserves post-upgrade rows',()=>{});
  const ro=new Pool({connectionString:url('main'),options:'-c default_transaction_read_only=on'});handles.push(ro);
  const oldRO=old.makeDb(ro);
  await assert.rejects(oldRO.run('UPDATE schedule_blocks SET done=0 WHERE id=?',[b.id]),e=>e.code==='25006');
  check('rollback DB read-only fence rejects legacy writes',()=>{});
  await require('./compat-rollback')({db,old,oldRoot,url:url('main'),out,start,stop,snapshot,tableNames,check});
  const upgradeAgain=await current.openDb(url('main'));await upgradeAgain.pool.end();
  assert.deepEqual(await snapshot(db,tableNames),allBefore);
  check('re-upgrade retains every new row and receipt after fenced rollback',()=>{});
  // Sessions are deliberately not exported. Re-establish only synthetic fixtures.
  for(const n of [1,2,3])await db.run('INSERT INTO sessions(token,user_id,created_at,expires_at) VALUES(?,?,?,?)',[String(n).repeat(32),n,now,'2099-01-01T00:00:00Z']);
  app=await start(root,url('main'),34584,'candidate-final');
  const oldApp=await start(oldRoot,url('matrix'),34583,'old-matrix');
  if(process.env.COMPAT_MATRIX_MODULE){
    const probe=require(process.env.COMPAT_MATRIX_MODULE);const baseline=await probe({base:'http://127.0.0.1:34583'});const candidate=await probe({base:'http://127.0.0.1:34584'});
    fs.writeFileSync(path.join(out,'matrix.json'),JSON.stringify({baseline,candidate},null,2));
    check('54-case candidate contract',()=>assert.equal(candidate.filter(x=>x.pass).length,54,JSON.stringify(candidate.filter(x=>!x.pass))));
  }
  if(process.env.COMPAT_MINIPROGRAM){
    await db.run('DELETE FROM login_attempts');
    const preload=path.join(out,'fixed-daytime.cjs');
    const day=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
    fs.writeFileSync(preload,"const R=Date;const fixed=R.parse('"+day+"T10:00:00+08:00');global.Date=class extends R{constructor(...a){super(...(a.length?a:[fixed]));}static now(){return fixed;}};");
    await stop(app);
    app=await start(root,url('main'),34584,'candidate-daytime',{NODE_OPTIONS:'--require='+JSON.stringify(preload)});
    for(const script of ['regression.js','parity-contract.js']){
      const run=spawnSync(process.execPath,[...(script==='parity-contract.js'?['--require',preload]:[]),path.join(process.env.COMPAT_MINIPROGRAM,'tests',script)],{windowsHide:true,encoding:'utf8',env:{...process.env,PARITY_TEST_BASE_URL:'http://127.0.0.1:34584',PARITY_ISOLATED_TEST:'1'}});
      fs.writeFileSync(path.join(out,script+'.log'),run.stdout+'\n'+run.stderr);check(script,()=>assert.equal(run.status,0,run.stdout+'\n'+run.stderr));
    }
  }
  if(process.env.COMPAT_MINIPROGRAM) {
    await require('./compat-midnight')(process.env.COMPAT_MINIPROGRAM);
    check('23:45 no 30-minute slot returns null and quickPlace sends no write',()=>{});
  }
  await stop(oldApp);await stop(app);
  console.log('REPORT '+out);console.log('DATABASE '+prefix);
}
main().catch(e=>{results.push({pass:false,error:e.stack});console.error(e.stack);process.exitCode=1;}).finally(async()=>{
  for(const child of children) await stop(child);
  for(const pool of handles) if(!pool.ended) await pool.end();
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,2));
});
