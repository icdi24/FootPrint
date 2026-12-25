const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function loadController(file, deps, storage = new Map()) {
  const mod = { exports: {} };
  const modals = [];
  const wx = {
    getStorageSync: k => storage.get(k),
    setStorageSync: (k, v) => storage.set(k, v),
    showToast() {},
    showModal(opt) { modals.push(opt); opt.success && opt.success({ confirm: true }); },
    reLaunch() {},
    navigateTo() {},
    setClipboardData() {},
  };
  let timers = [], tid = 0;
  vm.runInNewContext(fs.readFileSync(require.resolve('../miniprogram/utils/' + file), 'utf8'), {
    module: mod,
    require: n => deps[n],
    wx, Date, Promise,
    setTimeout: (fn, ms) => { timers.push({ id: ++tid, fn, ms }); return tid; },
    clearTimeout: id => { timers = timers.filter(t => t.id !== id); },
  });
  return { factory: mod.exports, storage, modals, getTimers: () => timers };
}

(async () => {
  // 1. Partner 4 drawers + status + reject/approve + 7-day comparison
  const calls = [];
  let mockPartnerStatusObj = { key: 'work:沉迷学习', emoji: '📚', label: '沉迷学习', text: '冲刺中', group: 'work', at: new Date().toISOString() };
  const partnerApi = {
    get: async (url) => {
      if (url === '/api/pair/status') return { paired: true, partner: { id: 2, username: '搭档B' } };
      if (url === '/api/partner') return {
        partner: { id: 2, username: '搭档B', avatar: '🐶' },
        myStats: { balance: 120, currentStreak: 4, monthPoints: 300 },
        partnerStats: { balance: 80, currentStreak: 6, monthPoints: 240 },
        today: { checked: 1, expected: 2 },
        partnerToday: [{ id: 10, goalEmoji: '📚', goalTitle: '阅读', status: 'credited', points: 15, durationMin: 30 }],
        pendingVerifications: [{ id: 20, goal_title: '阶段1', total_points: 50 }],
        partnerGoals: [{ id: 3, emoji: '🏃', title: '跑步', status: 'active', streak: 3, perCheckinPoints: 10 }],
        partnerBigGoals: [{ id: 4, title: '备考', progress: 45, done: 2, total: 5 }],
        sharedDiaries: [{ diary_date: '2026-12-23', content: '今天进步很大' }],
        sharedProfile: [{ block: 'skills', content: '写作' }],
        partnerRecentRedemptions: [{ id: 5, item_emoji: '☕', item_title: '咖啡', points_locked: 30, applied_at: '2026-12-23T01:00:00Z' }],
      };
      if (url === '/api/usage/today') return { totalMin: 90 };
      if (url === '/api/usage/partner') return { totalMin: 45 };
      if (url.startsWith('/api/usage/range')) return { days: [{ day: '2026-12-22', mineMin: 60, partnerMin: 30 }, { day: '2026-12-23', mineMin: 90, partnerMin: 45 }] };
      if (url === '/api/status') return { mine: null, partner: { username: '搭档B', avatar: '🐶', status: mockPartnerStatusObj } };
      return {};
    },
    post: async (url, body) => { calls.push({ m: 'POST', url, body }); return { points: 50 }; },
    put: async (url, body) => { calls.push({ m: 'PUT', url, body }); return { status: body }; },
    del: async (url) => { calls.push({ m: 'DEL', url }); return { ok: true }; },
  };
  const { factory: pFactory, storage } = loadController('partner-controller.js', {
    './api': partnerApi,
    './auth': { getToken: () => 't1' },
    './schedule': { formatShanghaiTime: x => x },
    './status-data': require('../miniprogram/utils/status-data'),
  });
  const partner = pFactory({ embedded: true });
  partner.setData = u => Object.assign(partner.data, u);
  partner.onShow();
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  assert.equal(partner.data.drawers.today, true);
  assert.equal(partner.data.drawers.stats, false);
  assert.equal(partner.data.compareRows.length, 3);
  assert.equal(partner.data.weekBars.length, 2);
  assert.equal(partner.data.partnerStatus.emoji, '📚');
  assert.equal(partner.data.partnerStatus.label, '沉迷学习');
  assert.equal(partner.data.partnerStatus.text, '冲刺中');
  assert.equal(partner.data.partnerStatusAgo, '刚刚');
  mockPartnerStatusObj = null;
  await partner.load();
  assert.equal(partner.data.partnerStatus, null, 'partner.status=null unwraps to null');
  assert.equal(partner.data.partnerStatusAgo, '');
  partner.toggleDrawer({ currentTarget: { dataset: { key: 'stats' } } });
  assert.equal(partner.data.drawers.stats, true);
  assert.equal(storage.get('footprint.partner.drawers').stats, true, 'drawer state persists');
  partner.toggleAllDrawers();
  assert.equal(partner.data.allExpanded, true);
  partner.openStatusPicker();
  partner.pickStatus({ currentTarget: { dataset: { gi: 0, ii: 0 } } });
  partner.onStatusText({ detail: { value: '开心' } });
  await partner.saveStatus();
  assert.equal(calls.at(-1).url, '/api/status');
  partner.openReject({ currentTarget: { dataset: { kind: 'verify', id: 20, title: '阶段1' } } });
  partner.data.rejectModal.reason = '缺截图';
  await partner.submitReject();
  assert.equal(calls.at(-1).url, '/api/verifications/20/reject');
  await partner.approveVerify({ currentTarget: { dataset: { id: 20 } } });
  assert.equal(calls.at(-1).url, '/api/verifications/20/approve');

  for (const embedded of [false, true]) {
    const rows = [
      { id: 2, status: 'revoked', points: 27, durationMin: 30, evidenceText: '旧记录' },
      { id: 3, status: 'rejected', points: 11 },
      { id: 4, status: 'pending', points: 15 },
      { id: 5, points: 20 },
      { id: 6, status: 'credited', points: 11 },
    ];
    const posts = [];
    const p = loadController('partner-controller.js', {
      './auth': { getToken: () => 't' }, './schedule': {}, './status-data': {},
      './api': {
        async get(url) {
          if (url === '/api/pair/status') return { paired: true };
          if (url === '/api/partner') return { partner: { id: 7 }, partnerToday: rows.map(r => ({ ...r })) };
          if (url === '/api/checkins') return { checkins: [{ id: 3, user_id: 7, status: 'rejected', reason: '少一页' }] };
          return {};
        },
        async post(url, body) { posts.push([url, body.reason]); rows[4].status = 'rejected'; },
      },
    }).factory({ embedded });
    p.setData = u => Object.assign(p.data, u);
    const open = id => p.openReject({ currentTarget: { dataset: { kind: 'checkin', id: String(id) } } });
    await p.load();
    assert.equal(p.data.partnerToday.length, 5);
    for (const id of [2, 3, 4, 5, 99]) {
      open(id);
      assert.equal(p.data.rejectModal, null, 'cannot challenge inactive or missing checkin ' + id);
      p.data.rejectModal = { kind: 'checkin', id, reason: '过期事件' };
      await p.submitReject();
      assert.equal(posts.length, 0);
      p.closeReject();
    }
    assert.equal(p.data.partnerToday[0].evidenceText, '旧记录');
    assert.equal(p.data.partnerToday[1].reason, '少一页');
    assert.equal(p.data.drawerCounts.today, '1 条打卡');
    open(6);
    assert.equal(p.data.rejectModal.id, 6);
    rows[4].status = 'revoked';
    await p.load();
    assert.equal(p.data.rejectModal, null, 'refresh closes obsolete challenge');
    assert.equal(p.data.drawerCounts.today, '0 条打卡');
    rows[4].status = 'credited';
    await p.load();
    open(6);
    p.data.rejectModal.reason = '   ';
    await p.submitReject();
    assert.equal(posts.length, 0);
    p.data.rejectModal.reason = '  需补图  ';
    await p.submitReject();
    assert.deepEqual(posts, [['/api/checkins/6/reject', '需补图']]);
    open(6);
    assert.equal(p.data.rejectModal, null);

    const src = embedded ? 'components/partner-panel/index' : 'pages/partner/partner';
    const tpl = fs.readFileSync(require.resolve('../miniprogram/' + src + '.wxml'), 'utf8');
    const row = tpl.split('wx:for="{{partnerToday}}"')[1].split('<!--')[0];
    assert.doesNotMatch(row, /item\.rejected/);
    assert.match(row, /wx:if="{{item.status === 'credited'}}"[^>]*>\+{{item.points}}/);
    assert.match(row, /wx:if="{{item.status === 'credited'}}"[^>]*>[\s]*<button data-kind="checkin"/);
    assert.match(row, /'revoked'}}"[^>]*>已撤销/);
    assert.match(row, /'rejected'}}"[^>]*>已驳回/);
    assert.match(row, /wx:else[^>]*>未计分/);
    assert.match(row, /{{item.reason}}/);
  }

  // 2. Wish pixel icon fallback + in-page redeem confirm
  const wishCalls = [];
  const { factory: wFactory } = loadController('wish-controller.js', {
    './api': {
      get: async () => ({ balance: 200, items: [{ id: 1, title: '礼物', emoji: '🎁', price_cny: 10, points_cost: 100, redeemable: true }], redemptions: [] }),
      post: async (url) => { wishCalls.push(url); return { ok: true }; },
    },
    './auth': { getToken: () => 't1' },
    './schedule': { formatShanghaiTime: x => x },
  });
  const wish = wFactory({ embedded: true });
  wish.setData = u => Object.assign(wish.data, u);
  await wish.load();
  assert.equal(wish.data.items[0].pixelIcon, '/assets/badge-purse.png');
  wish.redeem({ currentTarget: { dataset: { id: 1 } } });
  assert.equal(wish.data.redeemModal.balanceAfter, 100);
  await wish.confirmRedeem();
  assert.equal(wishCalls[0], '/api/wish/1/redeem');

  // 3. Groups detail sheet, metric selector, 300ms search debounce
  const gCalls = [];
  const { factory: gFactory, getTimers } = loadController('groups-controller.js', {
    './api': {
      get: async (url) => {
        gCalls.push(url);
        if (url === '/api/groups/mine') return { groups: [{ id: 8, name: '读书组', memberCount: 3, myRole: 'owner', status: 'active' }] };
        if (url === '/api/groups/8') return { id: 8, name: '读书组', myRole: 'owner', status: 'active', goals: [], members: [{ id: 1, username: 'A', role: 'owner', contribution: 5 }] };
        if (url.startsWith('/api/groups/search')) return { groups: [{ id: 9, name: '公开组' }] };
        return {};
      },
      post: async (url, body) => { gCalls.push({ url, body }); return { ok: true }; },
      patch: async (url, body) => { gCalls.push({ url, body }); return { ok: true }; },
    },
    './auth': { getToken: () => 't1' },
    './page': { signedIn: () => true, confirm: async () => true, prompt: async () => '1' },
  });
  const grp = gFactory({ embedded: true });
  grp.setData = u => {
    for (const [k, v] of Object.entries(u)) {
      const ks = k.split('.');
      let cur = grp.data;
      for (const p of ks.slice(0, -1)) cur = cur[p] || (cur[p] = {});
      cur[ks.at(-1)] = v;
    }
  };
  await grp.open({ currentTarget: { dataset: { id: 8 } } });
  grp.addGoal();
  grp.pickMetric({ currentTarget: { dataset: { metric: 'duration' } } });
  assert.equal(grp.data.goalForm.unit, '分钟');
  grp.goalField({ currentTarget: { dataset: { field: 'title' } }, detail: { value: '每日阅读' } });
  grp.goalField({ currentTarget: { dataset: { field: 'targetValue' } }, detail: { value: '300' } });
  await grp.saveGoalForm();
  const goalPost = gCalls.find(x => x && x.url === '/api/groups/8/goals');
  assert.equal(goalPost.body.metricType, 'duration');
  assert.equal(goalPost.body.targetValue, 300);
  grp.query({ detail: { value: '公开' } });
  assert.equal(getTimers().length, 1, 'search debounces 300ms');
  assert.equal(getTimers()[0].ms, 300);
  await getTimers()[0].fn();
  assert.equal(grp.data.results.length, 1);
  await grp.join();
  const joinPost = gCalls.find(x => x.url === '/api/groups/join');
  assert.equal(joinPost.body.code, '1');
  assert.equal(grp.data.busy, false);

  // /mine changes after approval, while the old search and its tap events can still arrive.
  for (const embedded of [false, true]) {
    const mine = [];
    const posts = [];
    let delayedSearch, delayedPrompt, prompts = 0;
    let application19, failMine = false, finishPost;
    const p = loadController('groups-controller.js', {
      './auth': { getToken: () => 't' },
      './page': { prompt: async () => { prompts++; return delayedPrompt || '想加入'; } },
      './api': {
        async get(url) {
          if (url === '/api/groups/mine') {
            if (failMine) throw new Error('暂时无法确认成员身份');
            return { groups: mine.slice() };
          }
          if (url.startsWith('/api/groups/search')) {
            const groups = [15, 16, 17, 18, 19].filter(id => !mine.some(g => Number(g.id) === id)).map(id => ({ id }));
            await delayedSearch;
            return { groups };
          }
          throw new Error(url);
        },
        async post(url) {
          posts.push(url);
          if (url === '/api/groups/17/apply') throw Object.assign(new Error('你已有待处理的申请'), { status: 409 });
          if (url === '/api/groups/18/apply') {
            mine.push({ id: 18, myRole: 'member' });
            throw Object.assign(new Error('你已经是这个小组的成员了'), { status: 400 });
          }
          if (url === '/api/groups/19/apply') {
            if (application19 === 'pending') throw Object.assign(new Error('你已有待处理的申请'), { status: 409 });
            if (application19 === 'rejected') await new Promise(resolve => { finishPost = resolve; });
            application19 = 'pending';
          }
          return { ok: true, applicationId: 21 };
        },
      },
    }).factory({ embedded });
    p.setData = u => Object.assign(p.data, u);
    const apply = id => p.apply({ currentTarget: { dataset: { id: String(id) } } });
    const result = id => p.data.results.find(g => g.id === id);
    await p.load();
    await p.search();
    await apply(15);
    assert.deepEqual(posts, ['/api/groups/15/apply']);
    const pending = result(15)?.pending;
    let finishSearch;
    delayedSearch = new Promise(resolve => { finishSearch = resolve; });
    const oldSearch = p.search();
    mine.push({ id: '15', myRole: 'member' });
    await p.load();
    assert.equal(result(15), undefined, 'approved member remained in cached results');
    finishSearch();
    await oldSearch;
    assert.equal(result(15), undefined, 'a late search restored a joined group');
    assert.equal(pending, true, 'pending application must be disabled');
    assert.ok(result(16), 'other matches remain available');
    await apply(15);
    assert.equal(prompts, 1, 'stale member tap must not open a dialog');

    let finishPrompt;
    delayedPrompt = new Promise(resolve => { finishPrompt = resolve; });
    const applying = apply(16);
    mine.push({ id: 16, myRole: 'member' });
    finishPrompt('想加入');
    await applying;
    assert.equal(result(16), undefined, 'recheck membership after prompt');
    assert.equal(posts.length, 1);
    await apply(17);
    await p.search();
    assert.equal(result(17).pending, true, '409 remains disabled on a repeated search');
    await apply(17);
    assert.equal(posts.length, 2);
    assert.equal(prompts, 3);
    assert.equal(p.data.busy, false);
    assert.equal(p.data.error, '');
    mine.push({ id: 17, myRole: 'member' });
    await p.search();
    assert.ok(p.data.groups.some(g => g.id === 17), 'approval while staying on page is visible on search');
    assert.equal(result(17), undefined);
    await apply(18);
    assert.equal(result(18), undefined, 'approval racing with POST removes stale result');
    assert.equal(p.data.error, '');
    assert.ok(result(19));
    // On the legacy server rejected and pending applications give identical /search and /mine responses.
    const refresh = () => p.search({ type: 'tap' });
    const attempts = () => posts.filter(url => url === '/api/groups/19/apply').length;
    await apply(19);
    assert.equal(result(19).pending, true);
    await p.search();
    assert.equal(result(19).pending, true, 'automatic search keeps the local submission guard');
    application19 = 'rejected';
    failMine = true;
    await refresh();
    assert.equal(result(19).pending, true, 'failed membership check must not enable retries');
    failMine = false;
    await refresh();
    assert.equal(result(19).pending, false, 'manual refresh must allow another attempt after rejection');
    assert.equal(attempts(), 1, 'refresh alone must not submit');
    const retry = apply(19);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(p.data.busy, true);
    await apply(19);
    await refresh();
    assert.equal(attempts(), 2, 'no duplicate POST during submission');
    finishPost();
    await retry;
    assert.equal(result(19).pending, true);
    await refresh();
    await apply(19);
    assert.equal(attempts(), 3);
    assert.equal(result(19).pending, true, 'server 409 restores the pending guard');
    mine.push({ id: 19, myRole: 'member' });
    await refresh();
    assert.equal(result(19), undefined);
    await apply(19);
    assert.equal(attempts(), 3, 'manual refresh cannot re-enable a member');
    mine.pop();
    let finishCleared;
    delayedSearch = new Promise(resolve => { finishCleared = resolve; });
    const cleared = p.search();
    p.query({ detail: { value: '' } });
    finishCleared();
    await cleared;
    assert.equal(p.data.results.length, 0);
  }

  // Either button can scroll under the dock. Align their entire tap areas
  // with the search button in both the standalone and Lixing layouts.
  for (const source of ['pages/groups/groups', 'components/groups-panel/index']) {
    const read = ext => fs.readFileSync(require.resolve('../miniprogram/' + source + ext), 'utf8');
    const template = read('.wxml');
    assert.match(template, /<button class="join-code" bindtap="join" disabled="{{busy}}"/);
    assert.match(template, /<button bindtap="search">/);
    assert.match(template, /bindtap="apply" disabled="{{busy \|\| loading \|\| item.pending}}"/);
    assert.match(template, /item.pending \? '已申请' : '申请加入'/);
    assert.match(template, /wx:if="{{item.pending}}"[^>]*>若申请已被驳回，点「搜索」刷新后可再次申请/);
    const css = read('.wxss');
    const actionWidth = css.match(/button\.create-group,button\.join-code\{[^}]*width:calc\(100% - (\d+)px\)/);
    assert.ok(actionWidth, source + ' action buttons must clear the dock');
    const gutter = Number(actionWidth[1]);
    assert.match(css, new RegExp(`[.]search-row[{][^}]*padding-right:${gutter}px`));
    assert.match(template, /class=\"g-row dock-clear-row\"/g, source + ' card action rows must clear the dock');
    const dockClear = css.match(/\.dock-clear-row\{[^}]*padding-right:(\d+)px/);
    assert.ok(dockClear, source + ' card action rows must reserve dock gutter');
    const dockGutter = Number(dockClear[1]);
    assert.equal(dockGutter, gutter, source + ' dock gutter matches action clearance');
    assert.match(css, /\.g-row\{[^}]*min-width:0/);
    assert.match(css, /\.title\{[^}]*flex:1 1 0[^}]*width:0[^}]*min-width:0[^}]*white-space:normal[^}]*overflow-wrap:anywhere[^}]*word-break:break-all/);
    assert.match(css, /\.g-row>\.chip,.g-row>button\{flex:0 0 auto;white-space:nowrap\}/);
    for (const name of ['中文组名', 'SuperLongGroupNameWithoutSpacesABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', '混合MixedNameWithoutSpacesXYZ']) {
      assert.ok(name.length > 0);
      assert.doesNotMatch(css, /\.title\{[^}]*text-overflow/);
    }
    for (const width of [320, 390, 411]) {
      // 12px page margins, 58px dock offset by -14px, 12px collapsed handle.
      const buttonWidth = width - 24 - gutter;
      assert.ok(buttonWidth >= 5 * 11 + 2 * (10 + 2), 'invite label, padding and borders fit');
      for (const dockWidth of [58 - 14, 12]) assert.ok(12 + buttonWidth < width - dockWidth);
      const cardContent = width - 24 - 4 - 24;
      const actionWidth = 8 + 2 * 10 + 2 * 2 + 12;
      assert.ok(cardContent - dockGutter - 8 - actionWidth > 0, 'long group title retains a text column after dock gutter');
    }
  }

  // 4. Chat time grouping + send failure & retry
  let chatPage, failSend = true;
  const chatCalls = [];
  vm.runInNewContext(fs.readFileSync(require.resolve('../miniprogram/pages/chat/chat.js'), 'utf8'), {
    Page: p => { chatPage = p; },
    require: n => ({
      '../../utils/api': {
        get: async () => ({
          partner: { id: 2, username: '搭档B', avatar: '🐶' },
          messages: [
            { id: 1, senderId: 2, content: 'hi', createdAt: '2026-12-23T01:00:00Z' },
            { id: 2, senderId: 1, content: 'hello', createdAt: '2026-12-23T01:02:00Z' },
            { id: 3, senderId: 2, content: 'later', createdAt: '2026-12-23T01:20:00Z' },
          ],
        }),
        post: async (url, body) => {
          chatCalls.push({ url, body });
          if (url === '/api/chat/messages' && failSend) throw new Error('断网');
          return { message: { id: 4, senderId: 1, content: body.content, createdAt: '2026-12-23T01:21:00Z' } };
        },
      },
      '../../utils/auth': { getToken: () => 't1' },
      '../../utils/page': { signedIn: () => true },
      '../../utils/schedule': { formatShanghaiTime: x => x },
      '../../utils/keyboard-viewport': require('../miniprogram/utils/keyboard-viewport'),
    }[n]),
    wx: {}, Date, Promise,
  });
  chatPage.setData = u => Object.assign(chatPage.data, u);
  await chatPage.load();
  assert.equal(chatPage.data.messages[0].showTime, true);
  assert.equal(chatPage.data.messages[1].showTime, false, 'within 5m hides divider');
  assert.equal(chatPage.data.messages[2].showTime, true, 'over 5m shows divider');
  chatPage.input({ detail: { value: '加油' } });
  await chatPage.send();
  assert.equal(chatPage.data.messages.at(-1).state, 'failed');
  failSend = false;
  await chatPage.retry({ currentTarget: { dataset: { localId: chatPage.data.messages.at(-1).localId } } });
  assert.equal(chatPage.data.messages.at(-1).state, 'sent');
  assert.equal(chatPage.data.messages.at(-1).id, 4);

  console.log('PASS partner drawers/status/checkin history and reject guards/verification, wish confirm, groups membership/apply races/metric/debounce/invite/dock clearance and chat grouping/retry');
})().catch(e => { console.error(e); process.exitCode = 1; });
