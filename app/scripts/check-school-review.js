// node app/scripts/check-school-review.js — 外部 Playwright、本机 Chrome。页面和 API 均不出浏览器。
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

async function main() {
  const browser = await chromium.launch({channel: 'chrome', headless: true, args: [
    '--disable-background-networking', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND',
  ]});
  try {
    const page = await browser.newPage({serviceWorkers: 'block'});
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.route('**/*', route => {
      const file = new URL(route.request().url()).pathname;
      if (!['/school.html', '/web/styles.css', '/js/school.js'].includes(file)) return route.abort();
      return route.fulfill({path: path.join(__dirname, '../../public', file)});
    });
    await page.addInitScript(() => {
      // 手动交付各轮响应，能确定旧轮晚于 503 或新轮成功，不靠固定等待时间。
      const calls = [];
      const activities = [1, 2].map(id => ({id, title: '合成活动' + id, pointsReward: 15}));
      const rows = id => ({checkins: [{id, userId: 3, username: '合成学生', evidenceIds: []}]});
      window.fetch = (url, options) => new Promise(resolve => {
        const call = {url, method: options.method, body: options.body, resolve};
        calls.push(call);
        if (url === '/api/me') reply(url, {user: {id: 1, role: 'school_reviewer'}});
      });
      function reply(url, data, status = 200) {
        // 优先交付最新一轮，再放行同一路径被延迟的旧请求。
        const call = calls.findLast(c => c.url === url && c.resolve);
        if (!call) throw Error('缺少请求 ' + url);
        call.resolve({status, json: () => Promise.resolve(data)});
        delete call.resolve;
      }
      const list = '/api/activities';
      const queue = id => list + '/' + id + '/checkins';
      window.fixture = {
        reply, list, queue, rows, activities,
        posts: () => calls.filter(c => c.method === 'POST').map(c => [c.url, c.body]),
        switchTo: id => {
          const sel = document.querySelector('#q-activity');
          sel.value = id;
          sel.dispatchEvent(new Event('change'));
        },
      };
    });
    const run = fn => page.evaluate(fn);
    const start = () => page.goto('http://127.0.0.1/school.html');
    const listOK = () => run(() => fixture.reply(fixture.list, {activities: fixture.activities}));
    const rowsOK = () => run(() => {
      fixture.reply(fixture.queue(1), fixture.rows(61));
      fixture.reply(fixture.queue(2), fixture.rows(62));
    });
    const fail = () => run(() => fixture.reply(fixture.list, {error: '合成 503'}, 503));
    const refresh = () => page.locator('#q-refresh').click();
    const state = () => run(() => ({
      message: document.querySelector('#q-empty').innerText,
      pending: document.querySelector('#st-pending').innerText,
      count: document.querySelector('#st-acts').innerText,
      approved: document.querySelector('#st-approved').innerText,
      choices: document.querySelectorAll('#q-activity option, #a-list button').length,
      cards: document.querySelectorAll('.rv-card').length,
      posts: fixture.posts(),
    }));
    const assertCleared = (snapshot, pattern) => {
      assert.match(snapshot.message, pattern);
      assert.equal(snapshot.cards, 0);
      assert.equal(snapshot.pending, '—');
      assert.equal(snapshot.count, '—');
      assert.equal(snapshot.approved, '—');
      assert.equal(snapshot.choices, 0);
    };
    const failures = [];
    async function check(name, test) {
      try {
        await start();
        await listOK();
        await test();
        assert.deepEqual(errors.splice(0), []);
        console.log('PASS', name);
      } catch (e) {
        failures.push(name);
        console.error('FAIL', name, e.message, errors.splice(0));
      }
    }

    for (const action of ['approve', 'reject']) {
      await check(action + ' 后刷新中和 503 后无旧操作，手动重试', async () => {
        await rowsOK();
        await run(() => { window.prompt = () => '  补图  '; });
        const click = () => page.evaluate(a => document.querySelector('.js-' + a)?.click(), action);
        await click();
        const url = '/api/activities/1/checkins/61/' + action;
        await page.evaluate(u => fixture.reply(u, {ok: true, reward: 15}), url);
        const pending = await state();
        await click();
        await fail();
        await page.locator('[data-view=queue]').click();
        await click();
        const failed = await state();
        console.log(action, JSON.stringify({pending, failed}));
        assert.deepEqual(failed.posts, [[url, action === 'approve' ? undefined : '{"reason":"补图"}']]);
        assertCleared(pending, /加载中/);
        assertCleared(failed, /失败.*刷新.*重试/);
        await refresh();
        await listOK();
        await run(() => {
          fixture.reply(fixture.queue(1), {checkins: []});
          fixture.reply(fixture.queue(2), fixture.rows(62));
        });
        assert.equal((await state()).pending, '1');
        assert.match((await state()).message, /清零/);
        await page.locator('.a-card').last().click();
        assert.match(await page.locator('#q-list').innerText(), /#62/);
      });
    }
    await check('旧待审晚于新一轮 503，重试保留活动与部分失败状态', async () => {
      await run(() => fixture.switchTo(2));
      assert.match((await state()).message, /加载中/);
      await refresh();
      await fail();
      await rowsOK();
      const failed = await state();
      console.log('late', JSON.stringify(failed));
      assertCleared(failed, /失败.*刷新.*重试/);
      await refresh();
      await listOK();
      await run(() => {
        fixture.reply(fixture.queue(1), fixture.rows(61));
        fixture.reply(fixture.queue(2), {error: '合成 503'}, 503);
      });
      assert.match((await state()).message, /失败.*重试/);
      assert.equal((await state()).pending, '—');
      await run(() => fixture.switchTo(1));
      assert.match(await page.locator('#q-list').innerText(), /#61/);
    });
    await check('新队列成功后，旧列表失败与旧待审成功都不能覆盖', async () => {
      await refresh();
      await refresh();
      await listOK();
      await run(() => {
        fixture.reply(fixture.queue(1), fixture.rows(71));
        fixture.reply(fixture.queue(2), {checkins: []});
      });
      const newest = await state();
      assert.equal(newest.pending, '1');
      await fail();
      await rowsOK();
      assert.deepEqual(await state(), newest);
      assert.match(await page.locator('#q-list').innerText(), /#71/);
    });
    await check('通过时双击、切换后返回、丢回执后核对已处理记录', async () => {
      await rowsOK();
      await run(() => {
        const button = document.querySelector('.js-approve');
        button.click();
        button.click();
        fixture.switchTo(2);
      });
      assert.equal(await page.locator('.rv-act button:enabled').count(), 2);
      await run(() => fixture.switchTo(1));
      assert.equal(await page.locator('.rv-act button:disabled').count(), 2);
      await run(() => fixture.reply(fixture.queue(1) + '/61/approve', {error: '合成 503'}, 503));
      assertCleared(await state(), /加载中/);
      await listOK();
      await run(() => {
        fixture.reply(fixture.queue(1), {checkins: []});
        fixture.reply(fixture.queue(2), fixture.rows(62));
      });
      assert.equal((await state()).posts.length, 1);
      assert.equal((await state()).cards, 0);
      assert.match((await state()).message, /清零/);
    });
    await check('提交中跨切换、重绘互斥，失败后重新读取才能重试', async () => {
      await rowsOK();
      await run(() => {
        const reject = document.querySelector('.js-reject');
        window.prompt = () => null;
        reject.click();
        window.prompt = () => '  ';
        reject.click();
        window.prompt = () => '补图';
        reject.click();
        reject.click();
        fixture.switchTo(2);
        fixture.switchTo(1);
        document.querySelector('.js-approve').click();
      });
      assert.equal((await state()).posts.length, 1);
      await refresh();
      await listOK();
      await rowsOK();
      assert.equal(await page.locator('.rv-act button:disabled').count(), 2);
      await run(() => fixture.reply(fixture.queue(1) + '/61/reject', {error: '合成 503'}, 503));
      assertCleared(await state(), /加载中/);
      await listOK();
      await rowsOK();
      assert.equal((await state()).posts.length, 1);
      await page.locator('.js-reject').click();
      assert.equal((await state()).posts.length, 2);
    });
    assert.deepEqual(failures, []);
  } finally {
    await browser.close();
  }
}
main().catch(err => { console.error(err); process.exitCode = 1; });
