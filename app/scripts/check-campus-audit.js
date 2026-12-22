// 仅使用专用空库。测试通过回环 HTTP 调用实际路由，身份由测试夹具提供。
const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const { openDb } = require('../src/db');

async function main() {
  const url = new URL(process.env.CAMPUS_TEST_DATABASE_URL);
  assert.equal(url.hostname, '127.0.0.1');
  assert.match(url.pathname, /^\/campus_test_\d+$/);
  assert.equal(url.search, '');
  const db = await openDb(url.href);
  let server;
  try {
    assert.equal((await db.all('SELECT id FROM users LIMIT 1')).length, 0);
    const roles = ['', 'admin', 'school_reviewer', 'member', 'school_reviewer'];
    for (let id = 1; id <= 4; id++) {
      await db.run("INSERT INTO users(id,nickname,password_hash,created_at,role) VALUES (?,?,'disabled','now',?)", [id, 'fixture'+id, roles[id]]);
    }
    await db.run("INSERT INTO activities(title,points_reward,created_by,created_at,updated_at) VALUES ('test',10,1,'now','now')");
    await db.run("INSERT INTO activity_checkins(activity_id,user_id,created_at) VALUES (1,3,'now'),(1,3,'now'),(1,3,'now')");
    const app = express();
    app.use(express.json(), (req, res, next) => {
      const id = Number(req.get('fixture'));
      req.user = { id, role: roles[id] };
      next();
    });
    app.use('/api', require('../src/routes/activities')(db), require('../src/routes/campus')(db));
    app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    async function call(id, path, body) {
      const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
        headers: { fixture: String(id), 'content-type': 'application/json' },
        method: body ? 'POST' : 'GET', body: JSON.stringify(body),
      });
      return { status: res.status, ...await res.json() };
    }
    const check = 'activities/1/checkins/';
    const admin = 'campus/admin/';
    const audit = admin + 'audit';
    const approve = () => call(2, check + '1/approve', {});
    const pair = await Promise.all([approve(), approve()]);
    assert.deepEqual(pair.map(x => x.status).sort(), [200, 400], JSON.stringify(pair));
    const refId = pair.find(x => x.status === 200).auditId;
    assert.ok(refId);
    assert.equal((await call(2, check+'2/reject', { reason: ' ' })).status, 400);
    assert.equal((await call(2, check+'2/reject', { reason: '补充图片' })).status, 200);
    assert.equal((await call(3, audit)).status, 403);
    assert.deepEqual((await call(4, audit)).items, []);
    assert.equal((await call(2, audit+'?action=approve&userId=3')).items[0].auditId, refId);
    assert.equal((await call(1, audit+'?limit=101')).status, 400);
    const reverse = (id, amount, userId=3) => call(id, admin+'void', { userId, refId, amount, reason: '纠正' });
    assert.equal((await reverse(4, 1)).status, 403);
    assert.equal((await reverse(1, 1, 2)).status, 400);
    const partial = await Promise.all([reverse(2, 6), reverse(1, 6)]);
    assert.deepEqual(partial.map(x => x.status).sort(), [200, 400]);
    assert.equal((await reverse(1, 4)).balance, 0);
    const grant = await call(1, admin+'grant', { userId: 3, amount: 5, note: '测试' });
    assert.ok(grant.auditId, JSON.stringify(grant));
    assert.equal((await call(1, admin+'void', { userId: 3, refId: 0, amount: 1, reason: '测试' })).status, 400);
    const page = await call(1, audit+'?limit=1');
    assert.equal(page.nextBeforeId, grant.auditId);
    assert.equal((await call(1, audit+'?beforeId='+page.nextBeforeId)).items.length, 4);
    await db.run("ALTER TABLE campus_audit ADD CONSTRAINT fixture_failure CHECK (action <> 'approve') NOT VALID");
    const fail = await call(2, check+'3/approve', {});
    assert.equal(fail.status, 500);
    assert.match(fail.error, /fixture_failure/);
    assert.equal((await db.get('SELECT status FROM activity_checkins WHERE id=3')).status, 'pending');
    const rows = await db.all('SELECT delta,balance_after FROM campus_point_ledger ORDER BY id');
    assert.deepEqual(rows.map(x => x.delta), [10,-6,-4,5]);
    let sum = 0;
    for (const row of rows) assert.equal(row.balance_after, sum += row.delta);
    console.log('PASS campus audit: review, roles, filters, pagination, partial void, rollback, ledger');
  } finally {
    server?.close();
    await db.pool.end();
  }
}
main().catch(err => { console.error(err); process.exitCode = 1; });
