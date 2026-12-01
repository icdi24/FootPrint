// 小程序接口契约回归：走完整业务闭环，逐接口断言返回字段与小程序前端 DTO 一致。
// 用途：验证「荔程碑」小程序依赖的全部 /api 接口与 Bearer 认证链路。
// 运行（需一个隔离后端，避免污染真实数据）：
//   REG_BASE_URL=http://127.0.0.1:3999 node scripts/mp-api-contract.js
// 账号自动注册（随机名），无需 REG_ACCOUNTS；跑完由调用方清理数据库。
const http = require('http');
const https = require('https');
const crypto = require('crypto');

const BASE = process.env.REG_BASE_URL || 'http://127.0.0.1:3000';
let pass = 0, fail = 0;
const failures = [];

function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; failures.push(name + (extra ? ' | ' + extra : '')); console.log('  ❌ ' + name + (extra ? ' | ' + extra : '')); }
}

function req(method, path, { token, body } = {}) {
  return new Promise((resolve) => {
    const u = new URL(BASE + path);
    const mod = u.protocol === 'https:' ? https : http;
    const headers = {};
    let payload = null;
    if (body !== undefined) {
      payload = Buffer.from(JSON.stringify(body), 'utf8');
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = payload.length;
    }
    if (token) headers.Authorization = 'Bearer ' + token;
    const r = mod.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers }, (res) => {
      let d = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { d += c; });
      res.on('end', () => {
        let data = null;
        try { data = JSON.parse(d); } catch (e) { /* 非 JSON */ }
        resolve({ status: res.statusCode, data });
      });
    });
    r.on('error', (e) => resolve({ status: 0, data: { error: 'ERR ' + e.message } }));
    r.setTimeout(10000, () => { r.destroy(); resolve({ status: 0, data: { error: 'TIMEOUT ' + path } }); });
    if (payload) r.write(payload);
    r.end();
  });
}

async function run() {
  const uid = Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
  const A = { username: 'a_' + uid, password: 'testpass123' };
  const B = { username: 'b_' + uid, password: 'testpass456' };

  // 占位账号：让 A、B 的 id > 2，避免触发「演示账号(id=1,2)禁止密码登录」的保护
  for (let i = 0; i < 2; i++) {
    await req('POST', '/api/register', { body: { username: `dummy_${uid}_${i}`, password: 'testpass999' } });
  }

  console.log('== 1. 认证 ==');
  let r = await req('POST', '/api/register', { body: { ...A, avatar: '🐱' } });
  ok('register 返回 user+token+expiresAt', r.status === 200 && r.data.user && typeof r.data.token === 'string' && r.data.expiresAt);
  const tokenA = r.data.token;

  r = await req('POST', '/api/register', { body: { ...B, avatar: '🐻' } });
  ok('register B', r.status === 200 && r.data.token);
  const tokenB = r.data.token;

  r = await req('POST', '/api/login', { body: A });
  ok('login 返回 user+token+expiresAt', r.status === 200 && r.data.user && r.data.token && r.data.expiresAt);

  r = await req('GET', '/api/me', { token: tokenA });
  ok('GET /api/me 字段 user.id/username/avatar/is_admin', r.status === 200 && r.data.user && ['id', 'username', 'avatar', 'is_admin'].every(k => k in r.data.user));

  r = await req('GET', '/api/me');
  ok('无 token 访问 /api/me 返回 401', r.status === 401);

  console.log('== 2. 首页与目标 ==');
  r = await req('GET', '/api/home', { token: tokenA });
  ok('GET /api/home 顶层字段', r.status === 200 && ['me', 'partner', 'balance', 'monthPoints', 'currentStreak', 'bestStreak', 'todos', 'stageGoals', 'currentPlanGoals', 'pendingCount', 'partnerToday', 'today'].every(k => k in r.data));
  ok('/api/home me/balance 类型正确', r.data.me && typeof r.data.balance === 'number');

  r = await req('POST', '/api/goals', { token: tokenA, body: { type: 'daily', title: '背单词', emoji: '📖', duration_min: 30, difficulty: 2, freq_mode: 'daily' } });
  ok('POST /api/goals 创建日常目标', r.status === 200 && r.data.goal && r.data.goal.id && r.data.goal.status === 'active');
  const dailyId = r.data.goal.id;
  ok('goal 含 perCheckinPoints/customPoints/ratio/nextMilestone', ['perCheckinPoints', 'customPoints', 'ratio', 'nextMilestone'].every(k => k in r.data.goal));

  r = await req('POST', '/api/points/preview', { token: tokenA, body: { freq_mode: 'daily', duration_min: 30, difficulty: 2 } });
  ok('POST /api/points/preview 返回 points/ratio/inWindow', r.status === 200 && typeof r.data.points === 'number' && 'ratio' in r.data && 'inWindow' in r.data);

  r = await req('GET', '/api/goals', { token: tokenA });
  ok('GET /api/goals 列表含 monthCount', r.status === 200 && Array.isArray(r.data.goals) && r.data.goals.length >= 1 && 'monthCount' in r.data.goals[0]);

  r = await req('GET', `/api/goals/${dailyId}`, { token: tokenA });
  ok('GET /api/goals/:id 返回 goal+monthCheckins', r.status === 200 && r.data.goal && Array.isArray(r.data.monthCheckins));

  console.log('== 3. 打卡 ==');
  r = await req('POST', `/api/goals/${dailyId}/checkin`, { token: tokenA, body: { duration_min: 30, evidence_text: '今天背了 50 个' } });
  ok('POST checkin 返回 checkin/points/bonuses/streak/balance', r.status === 200 && r.data.checkin && typeof r.data.points === 'number' && Array.isArray(r.data.bonuses) && 'streak' in r.data && typeof r.data.balance === 'number');

  r = await req('POST', `/api/goals/${dailyId}/checkin`, { token: tokenA, body: { duration_min: 30 } });
  ok('重复打卡返回 409', r.status === 409);

  r = await req('GET', '/api/home', { token: tokenA });
  const todo = r.data.todos.find(t => t.goal.id === dailyId);
  ok('/api/home todos[].checked 非空且含 points', r.status === 200 && todo && todo.checked && typeof todo.checked.points === 'number');
  ok('todos[].goal 含 duration_min/difficulty/freq_mode', todo && ['duration_min', 'difficulty', 'freq_mode'].every(k => k in todo.goal));
  ok('todos[] 含 pointsNow/streak', todo && typeof todo.pointsNow === 'number' && 'streak' in todo);

  console.log('== 4. 阶段目标 ==');
  r = await req('POST', '/api/goals', { token: tokenA, body: { type: 'stage', title: '写完论文初稿', emoji: '📝', est_total_min: 600, difficulty: 3, accept_criteria: '全文 ≥ 8000 字，导出 PDF' } });
  ok('POST /api/goals 创建阶段目标（草稿）', r.status === 200 && r.data.goal.status === 'draft' && r.data.goal.total_points > 0);
  const stageId = r.data.goal.id;

  r = await req('POST', `/api/goals/${stageId}/start`, { token: tokenA });
  ok('POST /api/goals/:id/start 草稿→进行中', r.status === 200 && r.data.ok === true);

  console.log('== 5. 配对 ==');
  r = await req('GET', '/api/pair/status', { token: tokenA });
  ok('GET /api/pair/status 未配对含 myCode', r.status === 200 && r.data.paired === false && r.data.myCode && r.data.myCode.code);
  const code = r.data.myCode.code;

  r = await req('POST', '/api/pair/join', { token: tokenB, body: { code } });
  ok('POST /api/pair/join 申请配对', r.status === 200 && r.data.ok === true);

  r = await req('GET', '/api/pair/status', { token: tokenA });
  ok('pair/status pendingRequest 出现', r.data.pendingRequest && r.data.pendingRequest.id === code);

  r = await req('POST', `/api/pair/request/${code}/approve`, { token: tokenA });
  ok('POST /api/pair/request/:id/approve 同意配对', r.status === 200 && r.data.ok === true);

  r = await req('GET', '/api/pair/status', { token: tokenA });
  ok('pair/status paired=true 且 partner 非空', r.data.paired === true && r.data.partner && r.data.partner.id);

  r = await req('GET', '/api/partner', { token: tokenA });
  ok('GET /api/partner 字段', r.status === 200 && r.data.partner && r.data.partnerStats && r.data.myStats && Array.isArray(r.data.partnerGoals) && Array.isArray(r.data.partnerToday) && Array.isArray(r.data.pendingVerifications) && r.data.today);

  console.log('== 6. 验收 ==');
  r = await req('POST', `/api/goals/${stageId}/submit`, { token: tokenA, body: { self_statement: '初稿完成，共 8200 字', evidence_text: '已导出 PDF' } });
  ok('POST /api/goals/:id/submit 提交验收', r.status === 200 && r.data.ok === true);

  r = await req('GET', '/api/verifications/pending', { token: tokenB });
  ok('GET /api/verifications/pending 含提交', r.status === 200 && Array.isArray(r.data.verifications) && r.data.verifications.length >= 1);
  const vid = r.data.verifications[0].id;
  ok('verification 含 goal_title/total_points/submitter_username', ['goal_title', 'goal_emoji', 'total_points', 'submitter_username', 'self_statement'].every(k => k in r.data.verifications[0]));

  r = await req('POST', `/api/verifications/${vid}/approve`, { token: tokenB });
  ok('POST /api/verifications/:id/approve 通过', r.status === 200 && r.data.ok === true && typeof r.data.points === 'number');

  r = await req('GET', '/api/home', { token: tokenA });
  ok('验收通过后余额增加（stage_credit 入账）', r.data.balance > 0);

  console.log('== 7. 愿望单与兑换 ==');
  // 动态定价：按当前余额定制一件可兑换的愿望，避免余额不足
  r = await req('GET', '/api/wish', { token: tokenA });
  const balanceNow = r.data.balance;
  const affordablePrice = Math.max(1, Math.floor(balanceNow / 10));
  r = await req('POST', '/api/wish', { token: tokenA, body: { title: '蓝牙耳机', emoji: '🎧', price_cny: affordablePrice, description: '测试兑换' } });
  ok('POST /api/wish 创建愿望（积分价自动=参考价×10）', r.status === 200 && r.data.item && r.data.item.points_cost === affordablePrice * 10);
  const wishId = r.data.item.id;

  r = await req('GET', '/api/wish', { token: tokenA });
  ok('GET /api/wish 含 items/redemptions/balance', r.status === 200 && Array.isArray(r.data.items) && Array.isArray(r.data.redemptions) && typeof r.data.balance === 'number');
  ok('wish item 含 redeemable/cooldownMsg', 'redeemable' in r.data.items[0] && 'cooldownMsg' in r.data.items[0]);

  r = await req('POST', `/api/wish/${wishId}/redeem`, { token: tokenA });
  ok('POST /api/wish/:id/redeem 兑换（锁分→实扣）', r.status === 200 && r.data.redemption && typeof r.data.balance === 'number');
  const redId = r.data.redemption.id;

  r = await req('POST', `/api/redemptions/${redId}/done`, { token: tokenA });
  ok('POST /api/redemptions/:id/done 标记完成', r.status === 200 && r.data.ok === true);

  // 再测撤回（2h 内）：改用 B 账号，先打卡攒分再兑换撤回
  r = await req('POST', '/api/goals', { token: tokenB, body: { type: 'daily', title: '健身', emoji: '💪', duration_min: 30, difficulty: 2, freq_mode: 'daily' } });
  const bGoalId = r.data.goal.id;
  await req('POST', `/api/goals/${bGoalId}/checkin`, { token: tokenB, body: { duration_min: 30 } });
  r = await req('POST', '/api/wish', { token: tokenB, body: { title: '机械键盘', emoji: '⌨️', price_cny: 1 } });
  const wishId2 = r.data.item.id;
  r = await req('POST', `/api/wish/${wishId2}/redeem`, { token: tokenB });
  ok('B 兑换成功（撤回前置）', r.status === 200 && r.data.redemption);
  const redId2 = r.data.redemption.id;
  r = await req('POST', `/api/redemptions/${redId2}/cancel`, { token: tokenB });
  ok('POST /api/redemptions/:id/cancel 撤回退分', r.status === 200 && r.data.ok === true);

  console.log('== 8. 统计 / 流水 / 设置 ==');
  r = await req('GET', '/api/stats', { token: tokenA });
  ok('GET /api/stats 返回 user+stats', r.status === 200 && r.data.user && r.data.stats && typeof r.data.stats.balance === 'number' && 'monthPoints' in r.data.stats);

  r = await req('GET', '/api/ledger?limit=50', { token: tokenA });
  ok('GET /api/ledger 含 typeLabel', r.status === 200 && Array.isArray(r.data.ledger) && r.data.ledger.length >= 4 && r.data.ledger.every(x => 'typeLabel' in x));

  r = await req('PATCH', '/api/me', { token: tokenA, body: { username: 'a_' + uid } });
  ok('PATCH /api/me 改昵称', r.status === 200 && r.data.user);

  r = await req('POST', '/api/pair/unbind', { token: tokenA });
  ok('POST /api/pair/unbind 解绑', r.status === 200 && r.data.ok === true);

  r = await req('POST', '/api/logout', { token: tokenA });
  ok('POST /api/logout', r.status === 200 && r.data.ok === true);

  r = await req('GET', '/api/me', { token: tokenA });
  ok('登出后旧 token 失效（401）', r.status === 401);

  console.log(`\n小程序接口契约回归：通过 ${pass} / ${pass + fail}`);
  if (fail) {
    console.log('失败项：');
    failures.forEach(f => console.log('  - ' + f));
    process.exitCode = 1;
  }
}

if (require.main === module) {
  run().catch((e) => { console.error('回归异常:', e); process.exit(1); });
}
module.exports = { run, req };
