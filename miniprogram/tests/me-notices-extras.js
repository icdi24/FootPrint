const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

(async () => {
  // 1. Personal-panel extended modes: status, history/rollback, points coeff, backup/export
  const calls = [];
  let clip = '';
  const api = {
    get: async (url) => {
      if (url === '/api/status') return { mine: { key: 'mood:冲', emoji: '💪', label: '冲', group: 'mood', text: '干劲十足' } };
      if (url.startsWith('/api/me/profile/versions')) return { versions: [{ id: 12, changedBy: 'user', reason: 'user_edit:skills', createdAt: '2026-12-23T01:30:00.000Z', blockCount: 2 }] };
      if (url.startsWith('/api/me/profile/changes')) return { unread: 1, items: [{ id: 1, workflow: 'chat', summary: '更新能力', detail: [{ op: 'update', block: 'skills', reason: '补充项目经验' }], reported: true, read: false, versionId: 12, createdAt: '2026-12-23T01:30:00.000Z' }] };
      if (url === '/api/settings') return { settings: { points: { unit: 0.5, cap: 60, maxPer: 300, difficulty: { 1: 1, 2: 1.2, 3: 1.5, 4: 1.8, 5: 2.2 }, freq: { daily: 1, weekly34: 1.2, weekly12: 1.5, weekdays: 1 }, window: { in: 1.1, none: 1, out: 0.8 } } } };
      if (url === '/api/export') return { user: { username: 'me' }, goals: [] };
      if (url === '/api/backups') return { backups: [{ name: 'b1.dump', size: '12KB' }] };
      return {};
    },
    put: async (url, body) => { calls.push({ m: 'PUT', url, body }); return { ok: true }; },
    post: async (url, body) => { calls.push({ m: 'POST', url, body }); return { ok: true }; },
    del: async (url) => { calls.push({ m: 'DEL', url }); return { ok: true }; },
  };
  let comp;
  let downloadedUrl = '';
  let downloadBehavior = 'ok';
  let openDocBehavior = 'fail';
  let shareBehavior = 'ok';
  let clipData = '';
  vm.runInNewContext(fs.readFileSync(require.resolve('../miniprogram/components/personal-panel/index.js'), 'utf8'), {
    Component: c => { comp = c; },
    require: n => ({
      '../../utils/api': api,
      '../../utils/auth': { getToken: () => 't1' },
      '../../utils/page': { confirm: async () => true },
    }[n]),
    wx: {
      downloadFile: x => {
        downloadedUrl = x.url;
        if (downloadBehavior === 'http500') return x.success({ statusCode: 500 });
        if (downloadBehavior === 'netfail') return x.fail({ errMsg: 'downloadFile:fail timeout' });
        if (downloadBehavior === 'nopath') return x.success({ statusCode: 200 });
        x.success({ statusCode: 200, tempFilePath: '/tmp/personal.zip' });
      },
      openDocument: x => {
        if (openDocBehavior === 'fail') return x.fail({ errMsg: 'openDocument:fail filetype not supported' });
        x.success({});
      },
      shareFileMessage: x => {
        if (shareBehavior === 'fail') return x.fail({ errMsg: 'shareFileMessage:fail cancel' });
        x.success({});
      },
      setClipboardData: x => { clipData = x.data; x.success({}); },
    },
    getApp: () => ({ globalData: { baseUrl: 'http://127.0.0.1:3000' } }),
    encodeURIComponent,
  });
  function mk(mode, isAdmin = false) {
    const c = { ...comp.methods, data: { ...structuredClone(comp.data), mode, isAdmin }, triggerEvent() {} };
    c.setData = u => {
      for (const [k, v] of Object.entries(u)) {
        if (k.includes('.')) { const [a, b] = k.split('.'); c.data[a][b] = v; }
        else c.data[k] = v;
      }
    };
    return c;
  }

  const st = mk('status');
  await st.load();
  assert.equal(st.data.statusSel.label, '冲');
  st.pickStatus({ currentTarget: { dataset: { gi: 1, ii: 1 } } });
  await st.saveStatus();
  assert.equal(calls.at(-1).url, '/api/status');
  await st.clearStatus();
  assert.equal(calls.at(-1).m, 'DEL');

  const hist = mk('history');
  await hist.load();
  assert.equal(hist.data.versions.length, 1);
  assert.equal(hist.data.versions[0].changedByLabel, '你手动');
  assert.equal(hist.data.versions[0].blockCount, 2);
  assert.equal(hist.data.versions[0].reasonText, 'user_edit:skills');
  assert.equal(hist.data.versions[0].createdAtText, '2026-12-23 09:30');
  assert.equal(hist.data.changes.length, 1);
  assert.equal(hist.data.changes[0].workflowLabel, '聊天');
  assert.equal(hist.data.changes[0].summary, '更新能力');
  assert.equal(hist.data.changes[0].reasonText, '补充项目经验');
  assert.equal(hist.data.changes[0].createdAtText, '2026-12-23 09:30');
  await hist.rollbackVersion({ currentTarget: { dataset: { id: 12 } } });
  assert.equal(calls.at(-1).url, '/api/me/profile/versions/12/rollback');
  await hist.markChangesRead();
  assert.equal(calls.at(-1).url, '/api/me/profile/changes/read');

  const pts = mk('points');
  await pts.load();
  assert.equal(pts.data.pointsCfg.unit, '0.5');
  pts.pointsField({ currentTarget: { dataset: { field: 'unit' } }, detail: { value: '0.6' } });
  await pts.savePoints();
  assert.equal(calls.at(-1).url, '/api/settings');
  assert.equal(calls.at(-1).body.points.unit, 0.6);

  const bkp = mk('backup', true);
  await bkp.load();
  assert.equal(bkp.data.backups.length, 1);
  await bkp.exportMine();
  assert.equal(downloadedUrl, 'http://127.0.0.1:3000/api/export');
  assert.match(bkp.data.exportSummary, /ZIP/);
  assert.equal(bkp.data.exportFilePath, '/tmp/personal.zip');
  assert.match(bkp.data.exportFallbackHint, /openDocument|不支持/);
  // Opening ZIP via wx.openDocument must surface explicit error instead of swallowing it
  await bkp.openExport();
  assert.match(bkp.data.error, /不支持直接打开 ZIP|filetype not supported/);
  // Sharing ZIP via wx.shareFileMessage succeeds, and failure is never swallowed
  await bkp.shareExport();
  assert.match(bkp.data.notice, /文件传输助手/);
  assert.equal(bkp.data.error, '');
  shareBehavior = 'fail';
  await bkp.shareExport();
  assert.match(bkp.data.error, /转发保存 ZIP 失败/);
  shareBehavior = 'ok';
  // Clipboard fallback copies path + web export guide
  await bkp.copyExportGuide();
  assert.match(clipData, /personal\.zip/);
  assert.match(clipData, /网页端/);
  // Download HTTP 500 & network failures surface explicit errors and fallback hint
  downloadBehavior = 'http500';
  await bkp.exportMine();
  assert.match(bkp.data.error, /HTTP 500/);
  assert.match(bkp.data.exportFallbackHint, /网页端/);
  downloadBehavior = 'netfail';
  await bkp.exportMine();
  assert.match(bkp.data.error, /timeout/);
  downloadBehavior = 'ok';
  await bkp.createBackup();
  assert.equal(calls.at(-1).url, '/api/backups');

  // 2. Me logoutAll clears auth & calls /api/me/logout-all
  let mePage, cleared = false, relaunched = '';
  const mePosts = [];
  vm.runInNewContext(fs.readFileSync(require.resolve('../miniprogram/pages/me/me.js'), 'utf8'), {
    Page: p => { mePage = p; },
    require: n => ({
      '../../utils/tabbar': require('../miniprogram/utils/tabbar'),
      '../../utils/api': { post: async (u) => { mePosts.push(u); return {}; }, get: async () => ({}) },
      '../../utils/auth': { getToken: () => 't1', clear: () => { cleared = true; } },
      '../../utils/schedule': { formatShanghaiTime: x => x },
    }[n]),
    wx: { showModal: o => o.success({ confirm: true }), reLaunch: x => { relaunched = x.url; }, showToast() {} },
    getApp: () => ({ setUser() {} }),
  });
  mePage.logoutAll();
  await new Promise(r => setImmediate(r));
  assert.equal(mePosts[0], '/api/me/logout-all');
  assert.equal(cleared, true);
  assert.equal(relaunched, '/pages/login/login');

  // 3. Notices in-page approve/reject & pair request handling
  let noticesPage;
  const nCalls = [];
  vm.runInNewContext(fs.readFileSync(require.resolve('../miniprogram/pages/notices/notices.js'), 'utf8'), {
    Page: p => { noticesPage = p; },
    require: n => ({
      '../../utils/api': {
        get: async (url) => {
          if (url === '/api/verifications/pending') return { verifications: [{ id: 5, goal_title: '阶段A', submitter_username: 'B', total_points: 40 }] };
          if (url === '/api/pair/status') return { paired: false, pendingRequest: { id: 8, requester: { username: 'C' } } };
          return { pendingCount: 2 };
        },
        post: async (url, body) => { nCalls.push({ url, body }); return { ok: true }; },
      },
    }[n]),
    wx: { showToast() {}, navigateTo() {}, switchTab() {} },
  });
  noticesPage.setData = u => {
    for (const [k, v] of Object.entries(u)) {
      if (k.includes('.')) { const [a, b] = k.split('.'); noticesPage.data[a][b] = v; }
      else noticesPage.data[k] = v;
    }
  };
  await noticesPage.load();
  assert.equal(noticesPage.data.verifications.length, 1);
  noticesPage.openReject({ currentTarget: { dataset: { id: 5, title: '阶段A' } } });
  noticesPage.onRejectReason({ detail: { value: '请补图' } });
  await noticesPage.submitReject();
  assert.equal(nCalls[0].url, '/api/verifications/5/reject');
  await noticesPage.handlePair({ currentTarget: { dataset: { action: 'approve' } } });
  assert.equal(nCalls[1].url, '/api/pair/request/8/approve');

  console.log('PASS me status/history-rollback/points-coeff/backup/logout-all and notices in-page verify/pair/reminders');
})().catch(e => { console.error(e); process.exitCode = 1; });
