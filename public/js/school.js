// 学院工作台 UI（P1-6）：只调 /api 契约接口，不直连 DB。?mock=1 为走查模拟模式；file:// 双击打开自动进模拟。
(function () {
  var $ = function (s) { return document.querySelector(s); };
  var params = new URLSearchParams(location.search);
  var FILE_MODE = location.protocol === 'file:';
  var MOCK = params.get('mock') === '1' || FILE_MODE;
  var me = null;
  var activities = [];
  var curActivity = null;

  // ---------- 模拟后端（仅 ?mock=1） ----------
  var mockDb = {
    activities: [
      { id: 1, title: '图书馆志愿服务 · 第3期', emoji: '📚', pointsReward: 20, startDate: '2026-12-10', endDate: '2026-12-20', status: 'active', memberCount: 12, joined: false },
      { id: 2, title: '校园跑周打卡 · 第2周', emoji: '🏃', pointsReward: 15, startDate: '2026-12-14', endDate: '2026-12-21', status: 'active', memberCount: 8, joined: false }
    ],
    checkins: {
      1: [
        { id: 11, userId: 2, username: '小荔', avatar: '🐻', evidenceText: '周三下午图书馆三楼整理书架两小时，附签到表。', evidenceIds: [31, 32], resubmitOf: null, createdAt: '2026-12-14T10:00:00Z' },
        { id: 12, userId: 5, username: '小满', avatar: '🐰', evidenceText: '旧书回收岗服务照补交。', evidenceIds: [33], resubmitOf: 9, createdAt: '2026-12-14T11:00:00Z' }
      ],
      2: [
        { id: 13, userId: 3, username: '阿禾', avatar: '🦊', evidenceText: '本周跑量 12km，轨迹截图。', evidenceIds: [34], resubmitOf: null, createdAt: '2026-12-14T12:00:00Z' }
      ]
    },
    balances: {},
    approvedToday: 0
  };
  function mockApi(method, path, body) {
    var m;
    if (path === '/api/login') {
      var role = ($('#lg-role') && $('#lg-role').value) || 'admin';
      me = { id: 1, login_name: body.username, nickname: body.username, role: role, is_admin: role === 'admin' ? 1 : 0 };
      return { user: me, token: 'mock' };
    }
    if (path === '/api/me') return { user: me };
    if (path === '/api/logout') return { ok: true };
    if (path === '/api/activities' && method === 'GET') return { activities: mockDb.activities };
    if (path === '/api/activities' && method === 'POST') {
      var a = { id: mockDb.activities.length + 1, title: body.title, emoji: body.emoji || '📚', pointsReward: Number(body.pointsReward) || 0, startDate: body.startDate || null, endDate: body.endDate || null, status: 'active', memberCount: 0, joined: false };
      mockDb.activities.unshift(a); mockDb.checkins[a.id] = [];
      return { activity: a };
    }
    if ((m = path.match(/^\/api\/activities\/(\d+)\/checkins$/))) return { checkins: mockDb.checkins[Number(m[1])] || [] };
    if ((m = path.match(/^\/api\/activities\/(\d+)\/checkins\/(\d+)\/approve$/))) {
      var list = mockDb.checkins[Number(m[1])] || [];
      var c = list.find(function (x) { return x.id === Number(m[2]); });
      if (!c) return { error: '打卡不存在' };
      list.splice(list.indexOf(c), 1);
      var act = mockDb.activities.find(function (x) { return x.id === Number(m[1]); });
      mockDb.approvedToday += act ? act.pointsReward : 0;
      return { ok: true, reward: act ? act.pointsReward : 0 };
    }
    if ((m = path.match(/^\/api\/activities\/(\d+)\/checkins\/(\d+)\/reject$/))) {
      var l2 = mockDb.checkins[Number(m[1])] || [];
      var c2 = l2.find(function (x) { return x.id === Number(m[2]); });
      if (!c2) return { error: '打卡不存在' };
      l2.splice(l2.indexOf(c2), 1);
      return { ok: true };
    }
    if (path === '/api/campus/admin/grant') {
      if (!body.note) return { error: '发放备注（note）必填' };
      mockDb.balances[body.userId] = (mockDb.balances[body.userId] || 0) + Number(body.amount);
      return { ok: true, balance: mockDb.balances[body.userId] };
    }
    if (path === '/api/campus/admin/void') {
      if (!body.reason) return { error: '冲销理由（reason）必填' };
      mockDb.balances[body.userId] = (mockDb.balances[body.userId] || 0) - Number(body.amount);
      return { ok: true, balance: mockDb.balances[body.userId] };
    }
    if (path === '/api/me/password') return { ok: true };
    return { error: '模拟模式未覆盖：' + path };
  }
  function mockEvidence(id) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="#FFF6F1"/><rect x="8" y="8" width="224" height="224" fill="none" stroke="#A34A3F" stroke-width="4"/><text x="120" y="112" font-size="20" text-anchor="middle" fill="#4A171B" font-family="sans-serif">模拟证据图</text><text x="120" y="146" font-size="20" text-anchor="middle" fill="#4A171B" font-family="sans-serif">#' + id + '</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function api(method, path, body) {
    if (MOCK) return Promise.resolve(mockApi(method, path, body || {}));
    return fetch(path, {
      method: method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) { return r.json().then(function (j) { return { status: r.status, json: j }; }); })
      .then(function (x) { if (x.status >= 400) throw new Error(x.json.error || ('HTTP ' + x.status)); return x.json; });
  }

  var toastTimer = null;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('on'); }, 2200);
  }
  function show(view) {
    $('#login-view').classList.toggle('hidden', view !== 'login');
    $('#deny-view').classList.toggle('hidden', view !== 'deny');
    $('#app-view').classList.toggle('hidden', view !== 'app');
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // ---------- 摘要带（待审=全活动合计，逐活动拉取；今日入账待补契约 11 流水接口） ----------
  function renderStats(pending) {
    $('#st-pending').textContent = pending;
    $('#st-acts').textContent = listStatus === 'ready' ? activities.length : '—';
    $('#st-approved').textContent = MOCK && listStatus === 'ready' ? mockDb.approvedToday : '—';
  }

  // ---------- 导航与角色闸 ----------
  var TABS = [
    { id: 'queue', label: '审核队列', roles: ['admin', 'school_reviewer'] },
    { id: 'publish', label: '活动发布', roles: ['admin', 'school_reviewer'] },
    { id: 'grant', label: '发放积分', roles: ['admin'] },
    { id: 'void', label: '冲销', roles: ['admin'] },
    { id: 'ledger', label: '官方积分账', roles: ['admin', 'school_reviewer'] },
    { id: 'assign', label: '任务分派', roles: ['admin', 'school_reviewer'] }
  ];
  function renderNav() {
    var nav = $('#nav'); nav.innerHTML = '';
    TABS.filter(function (t) { return t.roles.indexOf(me.role) >= 0; }).forEach(function (t, i) {
      var b = document.createElement('button');
      b.className = 'chip-btn' + (i === 0 ? ' is-on' : '');
      b.textContent = t.label; b.dataset.view = t.id;
      b.addEventListener('click', function () {
        nav.querySelectorAll('.chip-btn').forEach(function (x) { x.classList.remove('is-on'); });
        b.classList.add('is-on');
        TABS.forEach(function (x) { $('#view-' + x.id).hidden = x.id !== t.id; });
        if (t.id === 'queue') renderQueue();
      });
      nav.appendChild(b);
    });
    TABS.forEach(function (x) { $('#view-' + x.id).hidden = x.id !== 'queue'; });
  }

  // ---------- 审核队列 ----------
  var pendingMap = {};   // activityId -> checkins[]（undefined=加载中，null=拉取失败）
  var loadVersion = 0;
  var listStatus;
  var submitting = new Set(); // 同一条打卡的通过、驳回共用锁，切换活动和刷新也不能解除。

  function resetQueue(status) {
    listStatus = status;
    pendingMap = {};
    activities = [];
    // 只保留选中的 ID，列表回来后再确认该活动是否仍存在。
    $('#q-activity').replaceChildren();
    $('#q-activity').disabled = true;
    $('#a-list').replaceChildren();
    renderStats('—');
    renderQueue();
  }

  function loadAll() {
    var version = ++loadVersion;
    resetQueue('loading');
    return api('GET', '/api/activities').then(function (j) {
      if (version !== loadVersion) return;
      if (!Array.isArray(j.activities)) throw new Error('活动列表格式错误');
      activities = j.activities;
      var sel = $('#q-activity');
      activities.forEach(function (a) {
        var o = document.createElement('option');
        o.value = a.id; o.textContent = a.emoji + ' ' + a.title + '（+' + a.pointsReward + '）';
        sel.appendChild(o);
      });
      if (!curActivity || !activities.some(function (a) { return a.id === curActivity; })) {
        curActivity = activities[0] ? activities[0].id : null;
      }
      if (curActivity) sel.value = curActivity;
      listStatus = 'ready';
      sel.disabled = !activities.length;
      renderStats('—');
      renderAside();
      renderQueue();
      return Promise.all(activities.map(function (a) {
        return api('GET', '/api/activities/' + a.id + '/checkins')
          .then(function (r) { return { id: a.id, list: Array.isArray(r.checkins) ? r.checkins : null }; })
          .catch(function () { return { id: a.id, list: null }; });
      }));
    }).then(function (rows) {
      if (version !== loadVersion) return;
      var total = 0;
      rows.forEach(function (r) { pendingMap[r.id] = r.list; if (r.list) total += r.list.length; });
      renderStats(rows.some(function (r) { return !r.list; }) ? '—' : total);
      renderAside();
      renderQueue();
    }).catch(function () {
      if (version === loadVersion) resetQueue('failed');
    });
  }
  function renderAside() {
    var box = $('#a-list'); box.innerHTML = '';
    if (!activities.length) { box.innerHTML = '<p class="sch-note">还没有活动，去「活动发布」建一个。</p>'; return; }
    activities.forEach(function (a) {
      var p = pendingMap[a.id];
      var count = p === undefined ? '加载中' : p === null ? '待审拉取失败' : '待审 ' + p.length;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'a-card' + (a.id === curActivity ? ' is-cur' : '');
      b.innerHTML = '<b>' + esc(a.emoji || '📚') + ' ' + esc(a.title) + '</b>' +
        '<span>' + esc(a.startDate || '即日') + ' ~ ' + esc(a.endDate || '长期') + ' · ' + (a.memberCount || 0) + ' 人参加</span>' +
        '<span class="a-meta"><span class="chip chip-gold">+' + (a.pointsReward || 0) + ' 分</span>' +
        '<span class="chip ' + (p && p.length ? '' : 'chip-muted') + '">' + count + '</span></span>';
      b.addEventListener('click', function () {
        curActivity = a.id; $('#q-activity').value = a.id;
        renderAside(); renderQueue();
      });
      box.appendChild(b);
    });
  }
  function renderQueue() {
    var list = $('#q-list'); list.innerHTML = '';
    var empty = $('#q-empty'); empty.innerHTML = '';
    if (listStatus === 'loading') { empty.textContent = '活动列表加载中…'; return; }
    if (listStatus === 'failed') { empty.textContent = '活动列表加载失败，点「刷新」重试。'; return; }
    if (!curActivity) {
      empty.innerHTML = '<div class="q-empty-art"><span class="big">🌱</span><p>暂无活动，先去「活动发布」创建。</p></div>';
      return;
    }
    var cs = pendingMap[curActivity];
    if (cs === undefined) { empty.innerHTML = '<p class="sch-note">待审记录加载中…</p>'; return; }
    if (!cs) { empty.innerHTML = '<p class="sch-note">该活动待审拉取失败，点「刷新」重试。</p>'; return; }
    if (!cs.length) {
      empty.innerHTML = '<div class="q-empty-art"><span class="big">🎉</span><p>该活动待审清零，<br>点右侧其他活动继续审核。</p></div>';
      return;
    }
    var activityId = curActivity;
    cs.forEach(function (c) {
        var card = document.createElement('article');
        card.className = 'rv-card';
        card.innerHTML =
          '<div><div class="rv-who"><span class="rv-ava">' + esc(c.avatar || '🐻') + '</span>' +
          '<span>' + esc(c.username) + '<small>user #' + c.userId + '</small></span></div>' +
          '<div class="rv-ev">' + esc(c.evidenceText || '（仅图片证据）') + '</div>' +
          '<div class="rv-evimgs"></div>' +
          '<div class="rv-state"><span class="chip chip-gold">待审 #' + c.id + '</span>' +
          (c.resubmitOf ? '<span class="chip chip-muted">补交自 #' + c.resubmitOf + '</span>' : '') +
          '</div></div>' +
          '<div class="rv-act"><button class="wood-btn wood-btn-sm btn-approve js-approve">通过</button>' +
          '<button class="chip-btn js-reject">驳回</button></div>';
        var imgs = card.querySelector('.rv-evimgs');
        (c.evidenceIds || []).forEach(function (id) {
          var im = document.createElement('img');
          im.alt = '证据图 #' + id;
          im.src = MOCK ? mockEvidence(id) : '/api/file/' + id;
          im.addEventListener('error', function () {
            var bad = document.createElement('span');
            bad.className = 'ev-bad';
            bad.textContent = '图#' + id + ' 无权/丢失（契约17）';
            im.replaceWith(bad);
          });
          im.addEventListener('click', function () { openEv(im.src); });
          imgs.appendChild(im);
        });
        if (!(c.evidenceIds || []).length) imgs.remove();
        var approve = card.querySelector('.js-approve');
        var reject = card.querySelector('.js-reject');
        var key = activityId + '/' + c.id;
        approve.disabled = reject.disabled = submitting.has(key);
        async function submit(action, body) {
          if (!card.isConnected || submitting.has(key)) return;
          submitting.add(key);
          approve.disabled = reject.disabled = true;
          try {
            var result = await api('POST', '/api/activities/' + activityId + '/checkins/' + c.id + '/' + action, body);
            toast(action === 'approve' ? '已通过 #' + c.id + '，入账 +' + (result.reward || 0) + ' 校园积分'
              : '已驳回 #' + c.id + '，等学生补交');
          } catch (e) {
            toast('审核结果未确认，请核对刷新后的队列。' + e.message);
          } finally {
            // 即使丢了回执也可能已入账。先清掉旧卡，只能通过新队列手动重试。
            submitting.delete(key);
            loadAll();
          }
        }
        approve.addEventListener('click', function () { submit('approve'); });
        reject.addEventListener('click', function () {
          var reason = window.prompt('驳回理由（留学生补交重交）：', '证据不足');
          if (reason === null) return;
          reason = reason.trim();
          if (!reason) { toast('驳回理由不能为空'); return; }
          submit('reject', { reason: reason });
        });
        list.appendChild(card);
    });
  }

  // ---------- 改密（v2 §1：/me/password；强制改密标记待后端补） ----------
  var WEAK_PW = ['12345678', '123456789', '1234567890', '11111111', '00000000', '87654321', 'password', 'password1', 'qwertyui', 'abc12345', 'iloveyou', 'admin123', 'footprint', 'footprint123', 'letmein', 'welcome1'];
  function pwValid(pw, username) {
    if (pw.length < 8) return '新密码至少 8 位';
    var low = pw.toLowerCase();
    if (WEAK_PW.indexOf(low) >= 0) return '新密码是常见弱密码，换一个';
    if (low === String(username || '').toLowerCase()) return '新密码不能与用户名相同';
    if (/^(\d)\1+$/.test(pw)) return '新密码不能是单一重复数字';
    return '';
  }
  function openPw(force) {
    $('#pw-err').textContent = '';
    $('#pw-form').reset();
    $('#pw-cancel').classList.toggle('hidden', !!force);
    $('#pw-mask').classList.remove('hidden');
    $('#pw-old').focus();
  }
  function pwNudge() {
    var known = me.must_change_password !== undefined && me.must_change_password !== null;
    var forced = Number(me.must_change_password) === 1;
    var done = false;
    try { done = localStorage.getItem('fp_pw_ok_' + me.id) === '1'; } catch (e) {}
    // 后端已实现 must_change_password 时以后端为准（0 不提醒、1 强制弹窗）；未实现时用本地记录兜底提醒
    $('#pw-nudge').classList.toggle('hidden', known ? !forced : done);
    if (forced) openPw(true);
  }
  $('#pw-open').addEventListener('click', function () { openPw(false); });
  $('#pw-nudge').addEventListener('click', function () { openPw(false); });
  $('#pw-cancel').addEventListener('click', function () { $('#pw-mask').classList.add('hidden'); });
  $('#pw-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var old = $('#pw-old').value, nw = $('#pw-new').value, nw2 = $('#pw-new2').value;
    var msg = !old ? '请填原密码' : (pwValid(nw, me.login_name || me.username) || (nw !== nw2 ? '两次新密码不一致' : ''));
    if (msg) { $('#pw-err').textContent = msg; return; }
    api('POST', '/api/me/password', { oldPassword: old, newPassword: nw })
      .then(function () {
        try { localStorage.setItem('fp_pw_ok_' + me.id, '1'); } catch (e2) {}
        var name = me.login_name || me.username;
        $('#pw-mask').classList.add('hidden');
        me = null;
        $('#lg-user').value = name; $('#lg-pass').value = '';
        show('login');
        toast('密码已改，请用新密码重新登录');
      })
      .catch(function (e3) { $('#pw-err').textContent = e3.message; });
  });
  function openEv(src) {
    var mask = $('#ev-mask');
    var old = mask.querySelector('img');
    if (old) old.remove();
    var im = document.createElement('img');
    im.alt = '打卡证据图';
    im.src = src;
    mask.appendChild(im);
    mask.classList.remove('hidden');
  }
  $('#ev-close').addEventListener('click', function () { $('#ev-mask').classList.add('hidden'); });
  $('#ev-mask').addEventListener('click', function (e) { if (e.target === this) this.classList.add('hidden'); });

  // ---------- 启动与登录 ----------
  function boot() {
    api('GET', '/api/me').then(function (j) {
      me = j.user;
      if (!me) { show('login'); return; }
      // 注意：后端 /api/me 的 publicUser 目前只回 {id,username,avatar,is_admin}，不含 role/nickname（补契约 19）。
      // role 缺失时按 is_admin 回退；school_reviewer 在他补 role 字段前会被误判为学生，属已知后端缺口。
      me.role = me.role || (Number(me.is_admin) ? 'admin' : 'member');
      if (me.role !== 'admin' && me.role !== 'school_reviewer') { show('deny'); return; }
      $('#me-badge').textContent = (me.role === 'admin' ? '学校管理员' : '学院审核员') + ' · ' + (me.nickname || me.login_name || me.username);
      show('app'); renderNav(); pwNudge();
      loadAll();
    }).catch(function () { show('login'); });
  }
  $('#lg-btn').addEventListener('click', function () {
    var username = $('#lg-user').value.trim(), password = $('#lg-pass').value;
    if (!username || !password) { $('#lg-err').textContent = '请填用户名和密码'; return; }
    api('POST', '/api/login', { username: username, password: password })
      .then(function () { $('#lg-err').textContent = ''; boot(); })
      .catch(function (e) { $('#lg-err').textContent = e.message; });
  });
  $('#deny-back').addEventListener('click', function () { show('login'); });
  $('#logout').addEventListener('click', function () {
    api('POST', '/api/logout').then(function () { me = null; show('login'); }).catch(function (e) { toast(e.message); });
  });
  $('#q-activity').addEventListener('change', function () { curActivity = Number(this.value); renderAside(); renderQueue(); });
  $('#q-refresh').addEventListener('click', function () { loadAll(); });
  $('#pub-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = new FormData(this);
    api('POST', '/api/activities', {
      title: f.get('title'), description: f.get('description'), emoji: f.get('emoji'),
      pointsReward: Number(f.get('pointsReward')), startDate: f.get('startDate') || null, endDate: f.get('endDate') || null
    }).then(function (j) { toast('已发布「' + j.activity.title + '」'); this.reset(); loadAll(); }.bind(this))
      .catch(function (e2) { toast(e2.message); });
  });
  $('#grant-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = new FormData(this);
    api('POST', '/api/campus/admin/grant', { userId: Number(f.get('userId')), amount: Number(f.get('amount')), note: f.get('note') })
      .then(function (j) { toast('已发放，该生余额 ' + j.balance); this.reset(); }.bind(this))
      .catch(function (e2) { toast(e2.message); });
  });
  $('#void-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = new FormData(this);
    api('POST', '/api/campus/admin/void', { userId: Number(f.get('userId')), amount: Number(f.get('amount')), refId: Number(f.get('refId')) || 0, reason: f.get('reason') })
      .then(function (j) { toast('已冲销（负条目），该生余额 ' + j.balance); this.reset(); }.bind(this))
      .catch(function (e2) { toast(e2.message); });
  });

  if (MOCK) {
    $('#mock-banner').textContent = (FILE_MODE && params.get('mock') !== '1')
      ? '本地打开（file://）：自动进入模拟模式；真实联调请走服务器地址'
      : '模拟模式：未接后端，仅视觉与流程走查';
    $('#mock-banner').classList.remove('hidden');
    $('#lg-role-wrap').classList.remove('hidden');
    if (params.get('login') === '1') { me = null; show('login'); }
    else {
      me = { id: 1, login_name: 'mock', nickname: '模拟管理员', role: params.get('role') || 'admin', is_admin: 1 };
      if (me.role === 'member') { show('deny'); } else {
        $('#me-badge').textContent = (me.role === 'admin' ? '学校管理员' : '学院审核员') + ' · 模拟';
        show('app'); renderNav(); pwNudge(); loadAll();
      }
    }
  } else {
    boot();
  }
})();
