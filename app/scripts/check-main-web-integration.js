// 官网与移动 Web 主线整合回归（仅限本机 127.0.0.1 独立合成 PG 库，不动任何真实库/服务）。
// 覆盖：备案七文件 + 日程六文件（含 99d0506）+ harvest/unschedule + 学院事务/图片上传幂等/重复打卡 409。
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { once } = require('node:events');
const express = require('express');
const { openDb } = require('../src/db');
const { createSession, COOKIE_NAME } = require('../src/auth');
const { makeMiddleware } = require('../src/middleware');

const ROOT = path.resolve(__dirname, '../..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const PNG_ALT = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

const BEIAN_EXPECTED = {
  icp: '粤ICP备2026202660号',
  police: '粤公网安备44122302000094号',
  policeHref: 'https://beian.mps.gov.cn/#/query/webSearch?code=44122302000094',
  iconPath: '/assets/icons/beian.png',
  iconBytes: 1403,
  iconSha256Prefix: '8dfecad0dfcb',
};

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function fetchText(base, urlPath) {
  const res = await fetch(base + urlPath);
  assert.equal(res.status, 200, `${urlPath} 应返回 200，实际 ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  return { res, buf, text: buf.toString('utf8') };
}

function parseArg(flag) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : null;
}

async function main() {
  const dbUrlStr = process.env.INTEGRATION_TEST_DATABASE_URL || '';
  assert.ok(dbUrlStr, '必须设置 INTEGRATION_TEST_DATABASE_URL 为本机 127.0.0.1 独立合成测试库');
  const url = new URL(dbUrlStr);
  assert.equal(url.hostname, '127.0.0.1', '仅允许 127.0.0.1 回环库');
  assert.match(url.pathname, /^\/main_prep_test_\d+$/, '库名必须符合 /main_prep_test_<digits>');
  assert.equal(url.search, '', '禁止附带未知连接参数');

  const evidenceDir = parseArg('--evidence-dir');
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-main-web-int-'));
  process.env.DATA_DIR = tmpDataDir;

  const db = await openDb(url.href);
  let server;
  const report = {
    checkedAt: new Date().toISOString(),
    dbName: url.pathname.slice(1),
    sections: {},
  };

  try {
    assert.equal((await db.all('SELECT id FROM users')).length, 0, '必须为空的新建合成库');

    // 合成三角色：普通学生、学院审核员、学院管理员
    const now = new Date().toISOString();
    await db.run(
      "INSERT INTO users(id,login_name,nickname,password_hash,role,is_admin,created_at) VALUES (1,'stu_syn','学生甲','disabled','member',0,?)",
      [now]
    );
    await db.run(
      "INSERT INTO users(id,login_name,nickname,password_hash,role,is_admin,created_at) VALUES (2,'rev_syn','审核员','disabled','school_reviewer',0,?)",
      [now]
    );
    await db.run(
      "INSERT INTO users(id,login_name,nickname,password_hash,role,is_admin,created_at) VALUES (3,'adm_syn','管理员','disabled','admin',1,?)",
      [now]
    );
    const cookies = {};
    for (const u of await db.all('SELECT id, login_name FROM users')) {
      const { token } = await createSession(db, u.id);
      cookies[u.login_name] = `${COOKIE_NAME}=${token}`;
    }

    const app = express();
    app.use(express.json({ limit: '2mb' }));
    process.env.LOCAL_NO_LOGIN = '0';
    app.use(makeMiddleware(db).attachUser);
    for (const name of ['todos', 'schedule', 'harvest', 'goals', 'ops', 'activities', 'campus']) {
      app.use('/api', require('../src/routes/' + name)(db, tmpDataDir));
    }
    app.get('/healthz', (req, res) => res.json({ ok: true }));
    app.use(express.static(PUBLIC_DIR));
    // 与 app/src/index.js 保持一致：路由未显式处理的业务错误按 err.status 返回，未知错误兜底 500；
    // 同时记录 /api/activities/* 是否泄漏到全局错误中间件，断言 activities.js 已在路由级自行处理 400/404/409。
    let activitiesLeakedErrors = 0;
    app.use((err, req, res, next) => {
      if (req.originalUrl && req.originalUrl.startsWith('/api/activities')) activitiesLeakedErrors += 1;
      if (res.headersSent) return next(err);
      res.status(err.status || 500).json({ error: err.status ? err.message : '服务器开小差了' });
    });

    const android = process.argv.includes('--android');
    server = app.listen(android ? 34871 : 0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;

    async function call(route, { method = 'GET', body, user = 'stu_syn', expect = 200 } = {}) {
      const res = await fetch(`${base}/api/${route}`, {
        method,
        headers: {
          Cookie: cookies[user],
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      assert.equal(res.status, expect, `${method} /api/${route} 期望 ${expect}，实际 ${res.status}: ${JSON.stringify(data)}`);
      return data;
    }

    // ── 1. 备案七文件 + activity-evidence 共存回读 ─────────────────────────
    const beianFiles = [
      '/assets/icons/beian.png',
      '/css/app.css',
      '/index.html',
      '/js/pages/auth.js',
      '/school.html',
      '/web/index.html',
      '/web/styles.css',
    ];
    const beianSummary = {};
    for (const f of beianFiles) {
      const { buf, text } = await fetchText(base, f);
      beianSummary[f] = { bytes: buf.length, sha256: sha256(buf) };
      if (f === '/assets/icons/beian.png') {
        assert.equal(buf.length, BEIAN_EXPECTED.iconBytes, 'beian.png 字节长度必须为 1403');
        assert.ok(sha256(buf).startsWith(BEIAN_EXPECTED.iconSha256Prefix), 'beian.png SHA-256 前缀必须匹配官方图标');
      } else if (f.endsWith('.css')) {
        assert.match(text, /\.site-footer-police\s*\{/, `${f} 缺少 .site-footer-police 样式`);
        assert.match(text, /\.site-footer-police\s+img\s*\{/, `${f} 缺少 .site-footer-police img 样式`);
      } else {
        assert.ok(text.includes(BEIAN_EXPECTED.icp), `${f} 缺少 ICP 备案号`);
        assert.ok(text.includes(BEIAN_EXPECTED.police), `${f} 缺少公安备案号`);
        assert.ok(text.includes(BEIAN_EXPECTED.policeHref), `${f} 缺少公安备案官方查询链接`);
        assert.ok(text.includes(BEIAN_EXPECTED.iconPath), `${f} 缺少公安备案图标路径`);
        if (f === '/index.html' || f === '/web/index.html') {
          assert.ok(text.includes('activity-evidence.css'), `${f} 必须保留 activity-evidence.css`);
          assert.ok(text.includes('activity-evidence.js'), `${f} 必须保留 activity-evidence.js`);
        }
      }
    }
    report.sections.beianSevenFiles = { status: 'PASS', files: beianSummary };

    // ── 2. 日程六文件功能 + 99d0506 + 学院官方卡标识检查 ──────────────────
    const scheduleSix = [
      '/css/schedule-rpg.css',
      '/js/api.js',
      '/js/pages/home.js',
      '/js/schedule-engine.js',
      '/web/api.js',
      '/web/schedule-panel.js',
    ];
    const scheduleSummary = {};
    for (const f of scheduleSix) {
      const { buf, text } = await fetchText(base, f);
      scheduleSummary[f] = { bytes: buf.length, sha256: sha256(buf) };
      if (f.endsWith('.js')) {
        new vm.Script(text, { filename: f });
      }
      if (f === '/css/schedule-rpg.css') {
        assert.match(text, /--grip:\s*min\(32px,\s*24%\)/, 'schedule-rpg.css 缺少分列把手宽度变量');
        assert.match(text, /\.sch-block\.quarter/, 'schedule-rpg.css 缺少 15 分钟短块样式');
        assert.match(text, /\.sch-drop-zone/, 'schedule-rpg.css 缺少拖回手牌落区样式');
      }
      if (f === '/js/api.js' || f === '/web/api.js') {
        assert.ok(text.includes('unscheduleBlock'), `${f} 缺少 unscheduleBlock`);
        assert.ok(text.includes('harvestSegment'), `${f} 缺少 harvestSegment`);
        assert.ok(text.includes('undoHarvest'), `${f} 缺少 undoHarvest`);
        assert.ok(text.includes('Idempotency-Key'), `${f} 缺少上传 Idempotency-Key`);
        const uploadMatches = text.match(/\bupload\s*\(/g) || [];
        assert.equal(uploadMatches.length, 1, `${f} 只允许存在唯一 upload 方法定义`);
      }
      if (f === '/js/pages/home.js') {
        // 99d0506: 普通时间块保存回调不得强行 keepZoom
        assert.ok(text.includes('onChange: () => this.refresh(),'), 'home.js 必须包含 99d0506 普通保存不保持 zoom 修复');
        assert.ok(text.includes('activityId: b.activityId'), 'home.js 必须保留学院活动 activityId');
        assert.ok(text.includes('is-official') && text.includes('日程完成不计分'), 'home.js 必须保留学院活动卡片与不计分提示');
        assert.ok(text.includes('t.uid ?? t.id'), 'home.js 必须支持四类手牌 uid');
      }
      if (f === '/js/schedule-engine.js') {
        assert.ok(text.includes('unscheduleBlock') && text.includes('harvestSegment') && text.includes('undoHarvest'));
        assert.ok(text.includes("block.activityId ? '学院 · ' : ''"), 'schedule-engine.js 必须保留学院块标题前缀');
        assert.ok(text.includes("block.activityId ? '学院活动 · ' : ''"), 'schedule-engine.js 必须保留学院块提示前缀');
      }
      if (f === '/web/schedule-panel.js') {
        assert.ok(text.includes('activityId: b.activityId'), 'web/schedule-panel.js 必须保留学院活动 activityId');
        assert.ok(text.includes('is-official') && text.includes('日程完成不计分'), 'web/schedule-panel.js 必须保留学院活动标识与提示');
        assert.ok(text.includes('t.uid ?? t.id'), 'web/schedule-panel.js 必须支持四类手牌 uid');
      }
    }
    report.sections.scheduleSixFiles = { status: 'PASS', files: scheduleSummary };

    // ── 3. 学院活动创建/报名/重复报名/官方日程来源保护 ─────────────────────
    const actCreate = await call('activities', {
      method: 'POST',
      user: 'adm_syn',
      expect: 201,
      body: {
        title: '合成晨读打卡活动',
        description: '本地回环合成验证活动',
        pointsReward: 15,
      },
    });
    const activityId = actCreate.activity && actCreate.activity.id;
    assert.ok(activityId > 0);

    const joined = await call(`activities/${activityId}/join`, { method: 'POST', body: {}, expect: 200 });
    assert.ok(joined.todoId > 0, '报名学院活动必须同事务生成官方待办卡');
    // 重复报名：事务回滚后仍应保留 400（而非 500）
    await call(`activities/${activityId}/join`, { method: 'POST', body: {}, expect: 400 });

    const today = '2026-12-25';
    const schedulePath = `schedule?from=${today}&to=${today}`;
    assert.equal((await fetch(`${base}/api/${schedulePath}`)).status, 401);
    await db.get('SELECT activity_id FROM todos LIMIT 0');
    const poolAfterJoin = await call(schedulePath);
    assert.ok(Array.isArray(poolAfterJoin.blocks) && Array.isArray(poolAfterJoin.pool));
    const officialCard = poolAfterJoin.pool.find((p) => p.id === joined.todoId && p.sourceType === 'todo');
    assert.ok(officialCard, '官方活动卡必须出现在手牌池');
    assert.equal(officialCard.activityId, activityId);

    // 禁止改名官方待办
    await call(`todos/${joined.todoId}`, { method: 'PATCH', body: { title: '企图改名' }, expect: 400 });

    // 普通待办与独立块，供日程 / harvest / unschedule 验证
    const normalTodo = (await call('todos', {
      method: 'POST',
      body: { title: '合成15分短块', estimated_minutes: 15 },
    })).todo;

    const shortBlock = (await call('schedule/blocks', {
      method: 'POST',
      body: {
        block_date: today,
        start_min: 540,
        duration_min: 15,
        source_type: 'todo',
        source_id: normalTodo.id,
        title: normalTodo.title,
      },
    })).block;
    const officialBlock = (await call('schedule/blocks', {
      method: 'POST',
      body: {
        block_date: today,
        start_min: 600,
        duration_min: 30,
        source_type: 'todo',
        source_id: joined.todoId,
        title: '合成晨读打卡活动',
      },
    })).block;
    assert.equal(officialBlock.activityId, activityId);

    const customBlock = (await call('schedule/blocks', {
      method: 'POST',
      body: {
        block_date: today,
        start_min: 720,
        duration_min: 30,
        source_type: 'custom',
        title: '独立日程不可退回',
      },
    })).block;

    // ── 4. 日程版本链 + harvest/complete + harvest/undo + unschedule ───────
    // 缺 revision -> 409；官方块改标题或换源 -> 400
    await call(`schedule/blocks/${officialBlock.id}`, { method: 'PATCH', body: { start_min: 630 }, expect: 409 });
    await call(`schedule/blocks/${officialBlock.id}`, {
      method: 'PATCH',
      body: { title: '篡改标题', revision: officialBlock.revision },
      expect: 400,
    });
    await call(`schedule/blocks/${officialBlock.id}`, {
      method: 'PATCH',
      body: { source_id: normalTodo.id, revision: officialBlock.revision },
      expect: 400,
    });
    const movedOfficial = (await call(`schedule/blocks/${officialBlock.id}`, {
      method: 'PATCH',
      body: { start_min: 630, revision: officialBlock.revision },
    })).block;
    assert.equal(movedOfficial.activityId, activityId);
    assert.equal(movedOfficial.revision, officialBlock.revision + 1);

    // 按段收荔 complete(mode=segment) + 重复完成 409 + undo + 重复 undo 409
    const harvested = await call('schedule/harvest/complete', {
      method: 'POST',
      body: { blockId: shortBlock.id, revision: shortBlock.revision, mode: 'segment' },
    });
    assert.ok(harvested.undoToken > 0);
    // 确认收荔绝不写个人积分或校园积分
    assert.equal((await db.all('SELECT id FROM point_ledger')).length, 0, 'harvest 不得写入个人积分账本');
    assert.equal((await db.all('SELECT id FROM campus_point_ledger')).length, 0, 'harvest 不得写入校园积分账本');

    // 已完成块重复收荔 -> 409
    await call('schedule/harvest/complete', {
      method: 'POST',
      body: { blockId: shortBlock.id, revision: shortBlock.revision + 1, mode: 'segment' },
      expect: 409,
    });

    // 撤销收荔
    await call('schedule/harvest/undo', {
      method: 'POST',
      body: { token: harvested.undoToken },
    });
    // 凭证不可二次使用
    await call('schedule/harvest/undo', {
      method: 'POST',
      body: { token: harvested.undoToken },
      expect: 409,
    });

    // 短块拖回手牌 unschedule（过期 revision -> 409，最新 revision -> 200）
    const afterUndoRange = await call(`schedule?from=${today}&to=${today}`);
    const latestShort = afterUndoRange.blocks.find((b) => b.id === shortBlock.id);
    assert.equal(latestShort.done, false);
    await call(`schedule/blocks/${shortBlock.id}/unschedule`, {
      method: 'POST',
      body: { revision: shortBlock.revision },
      expect: 409,
    });
    const unschedShort = await call(`schedule/blocks/${shortBlock.id}/unschedule`, {
      method: 'POST',
      body: { revision: latestShort.revision },
    });
    assert.equal(unschedShort.returned_to_pool, true);
    assert.equal(unschedShort.remaining_minutes, 15);
    assert.ok((await call('schedule/pool')).pool.some((p) => p.id === normalTodo.id && p.sourceType === 'todo'));

    // 普通待办的分段完成不关闭来源，整项完成后移除时间块也不能复活来源。
    for (const mode of ['segment', 'whole']) {
      const { block } = await call('schedule/blocks', {
        method: 'POST', body: { block_date: today, start_min: 480, duration_min: 15,
          source_type: 'todo', source_id: normalTodo.id, title: normalTodo.title },
      });
      const { data } = await call('schedule/harvest/complete', {
        method: 'POST', body: { blockId: block.id, revision: block.revision, mode },
      });
      const done = data.done.find(b => b.id === block.id);
      assert.equal(done.activityId, null);
      assert.equal(done.sourceDone, mode === 'whole');
      const result = await call(`schedule/blocks/${block.id}/unschedule`, {
        method: 'POST', body: { revision: done.revision },
      });
      assert.equal(result.returned_to_pool, mode === 'segment');
      assert.equal(result.source_done, mode === 'whole');
      const { pool } = await call(schedulePath);
      assert.equal(pool.some(p => p.sourceType === 'todo' && p.id === normalTodo.id), result.returned_to_pool);
    }

    // 官方活动块 unschedule 必须保留 activityId 和原活动标题，且重回手牌池
    const unschedOfficial = await call(`schedule/blocks/${movedOfficial.id}/unschedule`, {
      method: 'POST',
      body: { revision: movedOfficial.revision },
    });
    assert.equal(unschedOfficial.returned_to_pool, true);
    assert.equal(unschedOfficial.block.activityId, activityId, 'unschedule 响应必须保留官方 activityId');
    assert.equal(unschedOfficial.block.title, '合成晨读打卡活动', 'unschedule 响应必须保留官方活动标题');
    assert.ok((await call('schedule/pool')).pool.some((p) => p.activityId === activityId));

    // 已完成段仍可入池，整项完成则只移除时间块，不能由 block.done 推断待办状态。
    async function returnOfficial(mode) {
      const { block } = await call('schedule/blocks', {
        method: 'POST', body: { block_date: today, start_min: 600, duration_min: 30,
          source_type: 'todo', source_id: joined.todoId, title: officialCard.title },
      });
      const scheduled = (await call(schedulePath)).blocks.find((b) => b.id === block.id);
      assert.equal(scheduled.activityId, activityId);
      const complete = await call('schedule/harvest/complete', {
        method: 'POST', body: { blockId: block.id, revision: scheduled.revision, mode },
      });
      const done = complete.data.done.find((b) => b.id === block.id);
      assert.equal(done.sourceDone, mode === 'whole');
      assert.equal(done.activityId, activityId);
      assert.equal(done.label, '学院活动');
      assert.match(done.hint, /不计分.*学院活动.*打卡/);
      const result = await call(`schedule/blocks/${block.id}/unschedule`, {
        method: 'POST', body: { revision: done.revision },
      });
      const range = await call(schedulePath);
      const card = range.pool.find((p) => p.sourceType === 'todo' && p.id === joined.todoId);
      assert.equal(result.returned_to_pool, !!card);
      assert.equal(result.returned_to_pool, mode === 'segment');
      assert.equal(result.source_done, mode === 'whole');
      assert.equal(result.return_group, card?.group ?? null);
      assert.equal(result.return_group_name, card?.groupName ?? null);
      assert.equal(result.block.activityId, activityId);
      assert.ok(!range.blocks.some((b) => b.id === block.id));
      const todo = (await call('todos?include_done=1')).todos.find((t) => t.id === joined.todoId);
      assert.equal(todo.done, mode === 'whole');
      const harvest = await call(`schedule/harvest?date=${today}`);
      assert.equal(harvest.returnedInPool.some((p) => p.activityId === activityId), !!card);
      if (mode === 'whole') {
        assert.ok(harvest.returnedHistory.some((p) => p.id === block.id && p.historyState === 'completed'));
        await call('schedule/harvest/undo', { method: 'POST', body: { token: complete.undoToken }, expect: 409 });
      }
      return { mode, activityId, todoDone: todo.done, returnedToPool: result.returned_to_pool, inPool: !!card };
    }
    const returns = [await returnOfficial('segment')];
    // 让同一张官方卡的整项撤销横跨学院审批，避免仅测到审批前的空账。
    const { block: beforeReview } = await call('schedule/blocks', {
      method: 'POST', body: { block_date: today, start_min: 600, duration_min: 30,
        source_type: 'todo', source_id: joined.todoId, title: officialCard.title },
    });
    const receipt = await call('schedule/harvest/complete', {
      method: 'POST', body: { blockId: beforeReview.id, revision: beforeReview.revision, mode: 'whole' },
    });
    assert.equal(receipt.data.done.find(b => b.id === beforeReview.id).sourceDone, true);
    for (const table of ['activity_checkins', 'point_ledger', 'campus_point_ledger']) {
      assert.equal((await db.all(`SELECT id FROM ${table}`)).length, 0, `日程操作不应写入 ${table}`);
    }

    // custom 独立块禁止 unschedule
    await call(`schedule/blocks/${customBlock.id}/unschedule`, {
      method: 'POST',
      body: { revision: customBlock.revision },
      expect: 400,
    });

    report.sections.harvestAndUnschedule = {
      status: 'PASS',
      shortBlockId: shortBlock.id,
      officialBlockId: officialBlock.id,
      undoToken: harvested.undoToken,
      unscheduleOfficialActivityId: unschedOfficial.block.activityId,
      authenticatedSchedule: { anonymous: 401, signedIn: 200, activityId: officialCard.activityId },
      returns,
    };

    // ── 5. 图片上传幂等 + 学院活动打卡/驳回/重交/审核/重复打卡 409/冲销 ───
    const idemKey = 'syn_idem_key_20261225_0001';
    const up1Res = await fetch(`${base}/api/uploads?ext=png&kind=evidence`, {
      method: 'PUT',
      headers: { Cookie: cookies.stu_syn, 'Idempotency-Key': idemKey, 'Content-Type': 'application/octet-stream' },
      body: PNG_1X1,
    });
    assert.equal(up1Res.status, 200);
    const up1 = await up1Res.json();

    const upRetryRes = await fetch(`${base}/api/uploads?ext=png&kind=evidence`, {
      method: 'PUT',
      headers: { Cookie: cookies.stu_syn, 'Idempotency-Key': idemKey, 'Content-Type': 'application/octet-stream' },
      body: PNG_1X1,
    });
    assert.equal(upRetryRes.status, 200);
    const upRetry = await upRetryRes.json();
    assert.equal(upRetry.id, up1.id, '同幂等键同内容重试必须返回同一 upload id');

    const upConflictRes = await fetch(`${base}/api/uploads?ext=png&kind=evidence`, {
      method: 'PUT',
      headers: { Cookie: cookies.stu_syn, 'Idempotency-Key': idemKey, 'Content-Type': 'application/octet-stream' },
      body: PNG_ALT,
    });
    assert.equal(upConflictRes.status, 409, '同幂等键异内容必须返回 409');

    // 提交活动图片打卡
    const ck1 = await call(`activities/${activityId}/checkin`, {
      method: 'POST',
      body: { evidenceText: '第一次合成打卡', evidenceIds: [up1.id] },
      expect: 201,
    });
    assert.ok(ck1.checkinId > 0);

    // 待审中重复打卡：必须在事务回滚后返回 409（不能被全局兜底变成 500）
    const dupPending = await call(`activities/${activityId}/checkin`, {
      method: 'POST',
      body: { evidenceText: '重复打卡1', evidenceIds: [up1.id] },
      expect: 409,
    });
    assert.match(dupPending.error, /待审或通过/);

    // 审核员可读图片并驳回
    const revFile = await fetch(`${base}/api/file/${up1.id}`, { headers: { Cookie: cookies.rev_syn } });
    assert.equal(revFile.status, 200);
    assert.deepEqual(Buffer.from(await revFile.arrayBuffer()), PNG_1X1);

    await call(`activities/${activityId}/checkins/${ck1.checkinId}/reject`, {
      method: 'POST',
      user: 'rev_syn',
      body: { reason: '照片不清晰请重拍' },
    });

    // 驳回后允许重交并通过
    const ck2 = await call(`activities/${activityId}/checkin`, {
      method: 'POST',
      body: { evidenceText: '重拍清晰打卡', evidenceIds: [up1.id] },
      expect: 201,
    });
    const approved = await call(`activities/${activityId}/checkins/${ck2.checkinId}/approve`, {
      method: 'POST',
      user: 'rev_syn',
      body: {},
    });
    assert.ok(approved.auditId > 0, '审核通过必须返回 auditId');

    const ledger = () => db.all('SELECT * FROM campus_point_ledger ORDER BY id');
    const approvedRows = await ledger();
    assert.equal(approvedRows.length, 1);
    assert.equal(Number(approvedRows[0].delta), 15);
    await call('schedule/harvest/undo', { method: 'POST', body: { token: receipt.undoToken } });
    await call('schedule/harvest/undo', { method: 'POST', body: { token: receipt.undoToken }, expect: 409 });
    const restored = (await call(schedulePath)).blocks.find(b => b.id === beforeReview.id);
    assert.equal(restored.done, false);
    assert.equal(restored.activityId, activityId);
    const back = await call(`schedule/blocks/${restored.id}/unschedule`, {
      method: 'POST', body: { revision: restored.revision },
    });
    assert.equal(back.returned_to_pool, true);
    returns.push(await returnOfficial('whole'));
    assert.deepEqual(await ledger(), approvedRows);
    assert.equal((await db.all('SELECT id FROM point_ledger')).length, 0);
    report.sections.afterReviewUndo = { campusBalance: 15, duplicateUndo: 409, ledgerUnchanged: true };

    // 通过后重复打卡：依然必须返回 409（不能是 500）
    const dupApproved = await call(`activities/${activityId}/checkin`, {
      method: 'POST',
      body: { evidenceText: '通过后重复打卡' },
      expect: 409,
    });
    assert.match(dupApproved.error, /待审或通过/);

    // 核对校园积分与冲销一致性
    const balBeforeVoid = await db.get('SELECT COALESCE(SUM(delta),0)::integer AS bal FROM campus_point_ledger WHERE user_id = 1');
    assert.equal(balBeforeVoid.bal, 15);

    const voided = await call('campus/admin/void', {
      method: 'POST',
      user: 'adm_syn',
      body: { userId: 1, amount: 15, refId: approved.auditId, reason: '合成冲销回归校验' },
    });
    assert.equal(voided.ok, true);
    const balAfterVoid = await db.get('SELECT COALESCE(SUM(delta),0)::integer AS bal FROM campus_point_ledger WHERE user_id = 1');
    assert.equal(balAfterVoid.bal, 0, '冲销后校园积分净额必须归零');

    // 核对最后一条 balance_after 与 SUM(delta) 一致，且 activities 业务错误未泄漏到全局错误处理
    const lastCampus = await db.get('SELECT balance_after FROM campus_point_ledger WHERE user_id = 1 ORDER BY id DESC LIMIT 1');
    assert.equal(Number(lastCampus.balance_after), balAfterVoid.bal);
    assert.equal(activitiesLeakedErrors, 0, 'activities 路由 400/404/409 业务错误不得泄漏到全局错误兜底');

    report.sections.campusTransactionAndDuplicateCheckin = {
      status: 'PASS',
      activityId,
      uploadId: up1.id,
      firstCheckinId: ck1.checkinId,
      approvedCheckinId: ck2.checkinId,
      approveAuditId: approved.auditId,
      duplicatePendingStatus: 409,
      duplicateApprovedStatus: 409,
      campusBalanceAfterApprove: 15,
      campusBalanceAfterVoid: 0,
    };

    if (android) {
      const { activity: { id: nativeId } } = await call('activities', {
        method: 'POST', user: 'adm_syn', expect: 201,
        body: { title: 'Android 合成活动', pointsReward: 12 },
      });
      assert.ok(nativeId > 0);
      const args = ['-classpath', 'gradle/wrapper/gradle-wrapper.jar', 'org.gradle.wrapper.GradleWrapperMain',
        '--offline', '--no-daemon', '-PhandoffDebug=true', ':app:runCampusContract'];
      const tools = process.env.HANDOFF_BUILD_TOOLS;
      if (tools) {
        assert.match(tools, /^\d+\.\d+\.\d+$/);
        args.push('-PhandoffBuildTools=' + tools);
      }
      const runner = require('node:child_process').spawn('java', args, {
        cwd: path.join(ROOT, 'android'), windowsHide: true, stdio: ['pipe', 'inherit', 'inherit'],
      });
      runner.stdin.end([cookies.stu_syn.slice(COOKIE_NAME.length + 1), String(nativeId), PNG_1X1.toString('base64')].join('\n') + '\n');
      const [code] = await once(runner, 'exit');
      assert.equal(code, 0, 'Android 学院 HTTP 联测失败');
      const pending = await db.all('SELECT status, evidence_ids FROM activity_checkins WHERE activity_id = ?', [nativeId]);
      assert.equal(pending.length, 1);
      assert.equal(pending[0].status, 'pending');
      assert.match(pending[0].evidence_ids, /^\d+$/);
      assert.equal((await db.all('SELECT * FROM campus_point_ledger')).length, 2);
      report.sections.android = { joined: true, pending: 1, duplicate: 409, campusBalance: 0 };
    }
    if (evidenceDir) {
      fs.mkdirSync(evidenceDir, { recursive: true });
      fs.writeFileSync(path.join(evidenceDir, 'main-web-integration-report.json'), JSON.stringify(report, null, 2));
    }
    console.log('PASS: main-web integration (beian 7 files, schedule 6 files + 99d0506, harvest/unschedule, campus tx & duplicate checkin 409)');
  } finally {
    if (server) server.close();
    await db.pool.end().catch(() => {});
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
