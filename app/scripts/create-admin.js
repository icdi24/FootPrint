// 创建 / 提升管理员：node scripts/create-admin.js <用户名> [密码] [--role admin|school_reviewer|member]
// 账号已存在 → 提升为管理员；不存在 → 新建独立管理员账号（不进任何组）
// --role 默认 admin；school_reviewer = 学院审核（可审打卡、冲销自己过审的），member = 纯学生（仅用于批量造号）。
const { openDb } = require('../src/db');
const { hashPassword } = require('../src/auth');
const { nowIso } = require('../src/tz');

const DB_URL = process.env.DATABASE_URL || 'postgres://postgres:footprint_dev_pw@localhost:5432/footprint';
const ROLES = ['admin', 'school_reviewer', 'member'];

(async () => {
  const args = process.argv.slice(2);
  // 解析 --role（支持 --role=x 与 --role x）
  const positional = [];
  let role = 'admin';
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--role=')) { role = a.slice('--role='.length); }
    else if (a === '--role') { role = args[++i]; }
    else positional.push(a);
  }
  if (!ROLES.includes(role)) { console.error(`--role 只接受 ${ROLES.join(' / ')}`); process.exit(1); }

  const username = positional[0];
  if (!username) { console.error('用法: node scripts/create-admin.js <用户名> [密码] [--role admin|school_reviewer|member]'); process.exit(1); }
  const db = await openDb(DB_URL);
  const u = await db.get('SELECT id, login_name FROM users WHERE login_name = ?', [username]);
  if (u) {
    // is_admin 只给真正的 admin；school_reviewer / member 不碰 is_admin（避免误获后台权限）
    await db.run('UPDATE users SET is_admin = ?, role = ? WHERE id = ?', [role === 'admin' ? 1 : 0, role, u.id]);
    console.log(`已把 ${u.login_name} 设为 role=${role}${role === 'admin' ? '（is_admin=1）' : ''}`);
  } else {
    const pw = positional[1];
    if (!pw || pw.length < 8) { console.error('新建管理员需给至少 8 位密码'); process.exit(1); }
    // 不变量：login_name 与 nickname 恒等；新建账号首登强制改密（must_change_password=1）
    const info = await db.run(
      'INSERT INTO users (login_name, nickname, password_hash, avatar, created_at, is_admin, role, must_change_password) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
      [username, username, hashPassword(pw), '🛠️', nowIso(), role === 'admin' ? 1 : 0, role, 1]
    );
    console.log(`已新建账号 ${username} (id=${info.id}) role=${role}（首登强制改密）`);
  }
  process.exit(0);
})().catch((e) => { console.error('失败: ' + e.message); process.exit(1); });
