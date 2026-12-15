// 学院工作台 UI（P1-6）：只调 /api 契约接口，不直连 DB。?mock=1 为走查模拟模式。
(function () {
  var $ = function (s) { return document.querySelector(s); };
  var params = new URLSearchParams(location.search);
  var MOCK = params.get('mock') === '1';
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
    balances: {}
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
    return { error: '模拟模式未覆盖：' + path };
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
        if (t.id === 'queue') loadQueue();
      });
      nav.appendChild(b);
    });
    TABS.forEach(function (x) { $('#view-' + x.id).hidden = x.id !== 'queue'; });
  }

  // ---------- 审核队列 ----------
  function loadActivities() {
    return api('GET', '/api/activities').then(function (j) {
      activities = j.activities || [];
      var sel = $('#q-activity'); sel.innerHTML = '';
      activities.forEach(function (a) {
        var o = document.createElement('option');
        o.value = a.id; o.textContent = a.emoji + ' ' + a.title + '（+' + a.pointsReward + '）';
        sel.appendChild(o);
      });
      curActivity = activities[0] ? activities[0].id : null;
      if (curActivity) sel.value = curActivity;
    });
  }
  function loadQueue() {
    if (!curActivity) { $('#q-list').innerHTML = ''; $('#q-empty').textContent = '暂无活动，先去「活动发布」创建。'; return; }
    api('GET', '/api/activities/' + curActivity + '/checkins').then(function (j) {
      var list = $('#q-list'); list.innerHTML = '';
      var cs = j.checkins || [];
      $('#q-empty').textContent = cs.length ? '' : '该活动暂无待审打卡。';
      cs.forEach(function (c) {
        var card = document.createElement('article');
        card.className = 'rv-card';
        card.innerHTML =
          '<div><div class="rv-who">' + esc(c.avatar || '') + ' ' + esc(c.username) + ' <small>user #' + c.userId + '</small></div>' +
          '<div class="rv-ev">' + esc(c.evidenceText || '（仅图片证据）') + '</div>' +
          '<div class="rv-state"><span class="chip chip-gold">待审 #' + c.id + '</span>' +
          (c.evidenceIds && c.evidenceIds.length ? '<span class="chip chip-muted">图 ×' + c.evidenceIds.length + '</span>' : '') +
          (c.resubmitOf ? '<span class="chip chip-muted">补交自 #' + c.resubmitOf + '</span>' : '') +
          '</div></div>' +
          '<div class="rv-act"><button class="wood-btn wood-btn-sm btn-approve js-approve">通过</button>' +
          '<button class="chip-btn js-reject">驳回</button></div>';
        card.querySelector('.js-approve').addEventListener('click', function () {
          api('POST', '/api/activities/' + curActivity + '/checkins/' + c.id + '/approve')
            .then(function (j2) { toast('已通过 #' + c.id + '，入账 +' + (j2.reward || 0) + ' 校园积分'); loadQueue(); })
            .catch(function (e) { toast(e.message); });
        });
        card.querySelector('.js-reject').addEventListener('click', function () {
          var reason = window.prompt('驳回理由（留学生补交重交）：', '证据不足');
          if (reason === null) return;
          api('POST', '/api/activities/' + curActivity + '/checkins/' + c.id + '/reject', { reason: reason })
            .then(function () { toast('已驳回 #' + c.id + '，等学生补交'); loadQueue(); })
            .catch(function (e) { toast(e.message); });
        });
        list.appendChild(card);
      });
    }).catch(function (e) { toast(e.message); });
  }

  // ---------- 启动与登录 ----------
  function boot() {
    api('GET', '/api/me').then(function (j) {
      me = j.user;
      if (!me) { show('login'); return; }
      me.role = me.role || (Number(me.is_admin) ? 'admin' : 'member');
      if (me.role !== 'admin' && me.role !== 'school_reviewer') { show('deny'); return; }
      $('#me-badge').textContent = (me.role === 'admin' ? '学校管理员' : '学院审核员') + ' · ' + (me.nickname || me.login_name);
      show('app'); renderNav();
      loadActivities().then(loadQueue).catch(function (e) { toast(e.message); });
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
  $('#q-activity').addEventListener('change', function () { curActivity = Number(this.value); loadQueue(); });
  $('#q-refresh').addEventListener('click', function () { loadActivities().then(loadQueue); });
  $('#pub-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = new FormData(this);
    api('POST', '/api/activities', {
      title: f.get('title'), description: f.get('description'), emoji: f.get('emoji'),
      pointsReward: Number(f.get('pointsReward')), startDate: f.get('startDate') || null, endDate: f.get('endDate') || null
    }).then(function (j) { toast('已发布「' + j.activity.title + '」'); this.reset(); loadActivities(); }.bind(this))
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
    $('#mock-banner').classList.remove('hidden');
    $('#lg-role-wrap').classList.remove('hidden');
    if (params.get('login') === '1') { me = null; show('login'); }
    else {
      me = { id: 1, login_name: 'mock', nickname: '模拟管理员', role: params.get('role') || 'admin', is_admin: 1 };
      if (me.role === 'member') { show('deny'); } else {
        $('#me-badge').textContent = (me.role === 'admin' ? '学校管理员' : '学院审核员') + ' · 模拟';
        show('app'); renderNav(); loadActivities().then(loadQueue);
      }
    }
  } else {
    boot();
  }
})();