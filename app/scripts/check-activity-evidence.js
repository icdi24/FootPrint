// 仅在独立的 campus_test_数字 空库运行。可选 --browser 需要外部 Playwright 和本机 Chrome。
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const { openDb } = require('../src/db');
const { todayStr } = require('../src/tz');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

async function main() {
  const url = new URL(process.env.CAMPUS_TEST_DATABASE_URL);
  assert.equal(url.hostname, '127.0.0.1');
  assert.match(url.pathname, /^\/campus_test_\d+$/);
  assert.equal(url.search, '');
  const db = await openDb(url.href);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'activity-fixture-'));
  let server;
  try {
    assert.equal((await db.all('SELECT id FROM users LIMIT 1')).length, 0);
    await require('../src/points').ensureSettings(db);
    for (const id of [1,2]) {
      await db.run("INSERT INTO users(id,login_name,nickname,password_hash,created_at,role) VALUES (?,?,?,'disabled',?,?)",
        [id, 'fixture'+id, 'fixture'+id, new Date().toISOString(), id === 1 ? 'member' : 'school_reviewer']);
    }
    const app = express();
    const users = await db.all('SELECT * FROM users ORDER BY id');
    app.use(express.json(), (req,res,next) => {
      req.user = users[req.headers.fixture === 'review' ? 1 : 0];
      next();
    });
    for (const name of ['ops','auth','goals','wish','partner','pair','status','campus','activities','todos','schedule','biggoals','groups','chat','usage','diaries','hall']) {
      app.use('/api', require('../src/routes/' + name)(db, dir));
    }
    app.use(express.static(path.resolve(__dirname, '../../public')));
    // 和实际入口一致，未被路由处理的异常一律记为 500。
    app.use((err,req,res,next) => res.status(500).json({ error: '服务器开小差了' }));
    server = app.listen(0,'127.0.0.1');
    await once(server,'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    async function call(route, body, status = 200, method = body ? 'POST' : 'GET', review = false) {
      const response = await fetch(base+'/api/'+route, { method,
        headers: { 'Content-Type': 'application/json', fixture: review ? 'review' : 'student' },
        body: JSON.stringify(body) });
      const result = await response.json();
      assert.equal(response.status, status, route + ': ' + JSON.stringify(result));
      return result;
    }
    async function join(title) {
      const {activity} = await call('activities',{title,pointsReward:5},201,'POST',true);
      return call('activities/'+activity.id+'/join',{});
    }
    const {activityId, todoId} = await join('晨读');
    assert.ok(activityId && todoId);
    await call('activities/'+activityId+'/join',{},400);
    const pool = await call('schedule/pool');
    assert.equal(pool.pool[0].activityId, activityId);
    await call('todos/'+todoId,{title:'改名'},400,'PATCH');
    await call('todos/'+todoId,{note:'在图书馆'},200,'PATCH');
    assert.equal((await call('todos')).todos[0].activityId,activityId);
    const normal = await call('todos',{title:'自习',note:'学院活动「自习」'});
    assert.equal(normal.todo.activityId,null);
    const slot = {block_date:todayStr(),start_min:600,duration_min:30,source_type:'todo',source_id:todoId,title:'晨读'};
    await call('schedule/blocks',{...slot,title:'改名'},400);
    const {block} = await call('schedule/blocks',slot);
    assert.equal(block.activityId,activityId);
    assert.equal((await call('schedule')).blocks[0].activityId,activityId);
    const move = 'schedule/blocks/'+block.id;
    await call(move,{start_min:630},409,'PATCH');
    await call(move,{title:'改名',revision:block.revision},400,'PATCH');
    await call(move,{source_id:normal.todo.id,revision:block.revision},400,'PATCH');
    const moved = (await call(move,{start_min:630,revision:block.revision},200,'PATCH')).block;
    assert.equal(moved.activityId,activityId);
    await call(move+'?revision='+moved.revision,undefined,200,'DELETE');
    assert.ok((await call('schedule/pool')).pool.some(t=>t.activityId===activityId));
    const route = 'activities/'+activityId+'/checkin';
    for (const bad of [[null],[0],[9999]]) await call(route,{evidenceText:'记录',evidenceIds:bad},400);
    const sends = await Promise.all([1,2].map(()=>fetch(base+'/api/'+route,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({evidenceText:'完成'})
    })));
    assert.deepEqual(sends.map(x=>x.status).sort(),[201,409]);
    const original = (await sends.find(x=>x.status===201).json()).checkinId;
    const reviewPath = 'activities/'+activityId+'/checkins/';
    await call(reviewPath+original+'/reject',{reason:'补照片'},200,'POST',true);
    const up = await fetch(base+'/api/uploads?ext=png&kind=evidence',{method:'PUT',body:png,headers:{'Content-Type':'image/png'}});
    const {id} = await up.json();
    assert.ok(id);
    const retry = await call(route,{evidenceIds:[id]},201);
    const pending = await call(reviewPath,undefined,200,'GET',true);
    assert.deepEqual(pending.checkins[0].evidenceIds,[id]);
    assert.equal((await db.get('SELECT resubmit_of FROM activity_checkins WHERE id=?',[retry.checkinId])).resubmit_of,original);
    const file = await fetch(base+'/api/file/'+id,{headers:{fixture:'review'}});
    assert.deepEqual(Buffer.from(await file.arrayBuffer()),png);
    await call(reviewPath+retry.checkinId+'/approve',{},200,'POST',true);
    const duplicate = await call(route,{evidenceText:'重复'},409);
    assert.match(duplicate.error,/待审或通过/);
    console.log('PASS: official cards, scheduling, duplicate submissions, rejection and resubmit, reviewer image, approval');
    if (process.argv.includes('--browser')) await browsers(base,join);
  } finally {
    server?.close();
    await db.pool.end();
    assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));
    assert.match(path.basename(dir),/^activity-fixture-[A-Za-z0-9]+$/);
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
main().catch(error=>{ console.error(error); process.exitCode=1; });

async function browsers(base,join) {
  const { chromium } = require('playwright');
  const browser = await chromium.launch({channel:'chrome', headless:true});
  try {
    for (const mobile of [false,true]) {
      const {activityId} = await join(mobile?'手机晨读':'桌面晨读');
      const page = await browser.newPage({ viewport: mobile?{width:390,height:844}:{width:1360,height:900}, isMobile:mobile, hasTouch:mobile });
      page.setDefaultTimeout(6000);
      const errors = [];
      page.on('pageerror',err=>{errors.push(err.message);console.error(err.message)});
      let count = 0;
      const posts = [];
      await page.route('**/api/uploads?**',async r=>{
        count++;
        if (count === 1) return r.fulfill({json:{}});
        await new Promise(resolve=>setTimeout(resolve,350));
        await r.continue();
      });
      await page.route('**/api/activities/*/checkin',async r=>{
        posts.push(r.request().postDataJSON());
        if (posts.length===1) return r.fulfill({status:503,json:{error:'请重试'}});
        await new Promise(resolve=>setTimeout(resolve,200));
        await r.continue();
      });
      await page.goto(base+(mobile?'/':'/web/'));
      const cardTitle = mobile ? '手机晨读' : '桌面晨读';
      const card = page.locator('.sch-pool-card.is-official').filter({hasText:cardTitle});
      await card.waitFor({state:'attached'});
      if (mobile) await page.locator('#pool-toggle').click();
      await card.click();
      await page.locator('.sb-title').filter({hasText:'学院 · '+cardTitle}).first().waitFor({state:'attached'});
      await page.reload();
      await page.locator('.sb-title').filter({hasText:'学院 · '+cardTitle}).first().waitFor({state:'attached'});
      if (mobile) assert.ok(await page.evaluate(()=>typeof GroupDetail.open==='function'));
      await page.locator(mobile?'.tab-item[data-key=me]':'button.tab[data-view=data]').click();
      await page.locator(mobile?'#m-activities':'[data-activities]').click();
      await page.locator((mobile?'[data-checkin=':'[data-act-checkin=')+'"'+activityId+'"]').click();
      const box=page.locator('.activity-evidence');
      const input=box.locator('input');
      const submit=page.getByRole('button',{name:'提交打卡',exact:true});
      const file={name:'test.png',mimeType:'image/png',buffer:png};
      await page.locator(mobile?'#act-text':'#actNote').fill('完成晨读');
      await input.setInputFiles({...file,name:'test.bmp',mimeType:'image/bmp'});
      await box.getByText(/请选择 JPG/).waitFor();
      assert.ok(await submit.isDisabled());
      assert.equal(count,0);
      await box.getByRole('button',{name:'移除',exact:true}).click();
      await input.setInputFiles(file);
      await box.getByText('上传未成功，请重试').waitFor();
      assert.ok(await submit.isDisabled());
      await box.getByText('重试',{exact:true}).click();
      assert.ok(await submit.isDisabled());
      await box.getByText('已上传 1 张').waitFor();
      await input.setInputFiles([{...file,name:'2.png'},{...file,name:'3.png'}]);
      assert.ok(await submit.isDisabled());
      await box.getByText('已上传 3 张').waitFor();
      await box.getByRole('button',{name:'移除',exact:true}).last().click();
      await box.getByText('已上传 2 张').waitFor();
      assert.equal(posts.length,0);
      await submit.click();
      await page.waitForFunction(()=>!document.querySelector('.activity-evidence').closest('[role=dialog]').querySelector('.sheet-action,[data-ok]').disabled);
      await submit.evaluate(b=>{b.click(); b.click();});
      await box.waitFor({state:'detached'});
      assert.equal(posts.length,2);
      assert.equal(posts[1].evidenceIds.length,2);
      assert.equal(posts[1].evidenceText,'完成晨读');
      assert.deepEqual(errors,[]);
      await page.close();
      const reviewer = await browser.newPage({extraHTTPHeaders:{fixture:'review'}});
      reviewer.setDefaultTimeout(6000);
      await reviewer.goto(base+'/school.html');
      await reviewer.locator('#q-activity').selectOption(String(activityId));
      await reviewer.waitForFunction(() => {
        const pictures = [...document.querySelectorAll('.rv-evimgs img')];
        return pictures.length === 2 && pictures.every(picture=>picture.naturalWidth > 0);
      });
      assert.deepEqual(await reviewer.locator('.rv-evimgs img').evaluateAll(nodes=>nodes.map(n=>Number(n.src.split('/').pop()))),posts[1].evidenceIds);
      await reviewer.close();
      console.log('PASS browser', mobile?'mobile':'desktop', 'official card, upload validation, retry, remove, slow upload, double-click');
    }
  } finally { await browser.close(); }
}
