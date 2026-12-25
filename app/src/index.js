// 荔程碑 V0.1 · 单进程 Web 服务入口。一条命令启动：npm start
const http = require('http');
const express = require('express');
const path = require('path');
const fs = require('fs');

require('./env').loadEnvFile();

const { openRuntimeDb } = require('./db');
const { lifecycle } = require('./lifecycle');
const { ensureSettings } = require('./points');
const { makeMiddleware } = require('./middleware');
const logMod = require('./log');
const backup = require('./backup');
const authRoutes = require('./routes/auth');
const goalsRoutes = require('./routes/goals');
const wishRoutes = require('./routes/wish');
const partnerRoutes = require('./routes/partner');
const opsRoutes = require('./routes/ops');
const usageRoutes = require('./routes/usage');
const bigGoalsRoutes = require('./routes/biggoals');
const diariesRoutes = require('./routes/diaries');
const zoowyRoutes = require('./routes/zoowy');
const todosRoutes = require('./routes/todos');
const scheduleRoutes = require('./routes/schedule');
const scheduleAssistantRoutes = require('./routes/schedule-assistant');
const harvestRoutes = require('./routes/harvest');
const { startScheduleReminders } = require('./schedule-reminders');
const { scheduleDaily } = require('./agent/workflows/daily');
const { scheduleAutoApprove } = require('./verify-auto');

const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, '..', 'public');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const PORT = Number(process.env.PORT) || 3000;
// PostgreSQL 连接串：DATABASE_URL 优先，否则拼默认本机 PG。
const DATABASE_URL = process.env.DATABASE_URL || 'postgres://postgres:footprint_dev_pw@localhost:5432/footprint';

async function main() {
  lifecycle.configure(process.env.CONTROL_DIR ? path.resolve(process.env.CONTROL_DIR) : path.join(ROOT, 'control'));
  require('./control-server').startControl(lifecycle);
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => {
    void lifecycle.drain(Number(process.env.DRAIN_TIMEOUT_MS || 90000)).catch(() => lifecycle.holdUnknown('signal drain failed'));
  });
  if (lifecycle.state !== 'RUNNING') {
    http.createServer((req, res) => {
      res.writeHead(503, { 'Content-Type': 'application/json', Connection: 'close' });
      res.end(JSON.stringify({ error: '服务维护中', code: 'maintenance' }));
    }).listen(PORT, process.env.HOST || undefined);
    return;
  }
  const startupDone = lifecycle.ticket('startup');
  const db = await require('./deletion-journal').withDeletionJournal(DATA_DIR, async () => {
    const opened = await openRuntimeDb(DATABASE_URL);
    await require('./agent/history-privacy').reapplyHistoryDeletions(opened, DATA_DIR);
    return opened;
  });
  await ensureSettings(db);
  logMod.init(path.join(DATA_DIR, 'logs'));
  logMod.log('boot', `服务启动 dataDir=${DATA_DIR}`);
  require('./agent/retention').scheduleRetention(db, logMod);

  // 启动时补当天快照（保证每天至少一份基线）
  try {
    if (!backup.hasBackupToday(DATA_DIR)) await backup.backupNow(db, DATA_DIR);
  } catch (e) {
    logMod.log('backup_fail', String(e.message));
  }
  backup.scheduleBackup(db, DATA_DIR);
  // 小目标验收 48h 超时自动通过（需求 7.4）
  scheduleAutoApprove(db, logMod);

  const mw = makeMiddleware(db);
  const app = express();
  app.disable('x-powered-by');
  app.use(lifecycle.gate.bind(lifecycle));
  app.use(express.json({ limit: '2mb' }));
  app.use(mw.attachUser);

  // API
  app.use('/api', authRoutes(db));
  app.use('/api', goalsRoutes(db));
  app.use('/api', wishRoutes(db));
  app.use('/api', partnerRoutes(db));
  app.use('/api', opsRoutes(db, DATA_DIR));
  app.use('/api', usageRoutes(db));
  app.use('/api', bigGoalsRoutes(db));
  app.use('/api', diariesRoutes(db));
  app.use('/api', zoowyRoutes(db));
  app.use('/api', todosRoutes(db));
  app.use('/api', scheduleRoutes(db));
  app.use('/api', scheduleAssistantRoutes(db));
  app.use('/api', harvestRoutes(db));
  app.use('/api', require('./routes/pair')(db));
  app.use('/api', require('./routes/chat')(db));
  app.use('/api', require('./routes/hall')(db));
  app.use('/api', require('./routes/groups')(db));
  app.use('/api', require('./routes/campus')(db));
  app.use('/api', require('./routes/activities')(db));
  app.use('/api', require('./routes/admin')(db));
  app.use('/api', require('./routes/status')(db));

  // AI 日报定时（P2-#12）：每晚 23:30 两人各一份；幂等，服务重启当天会补跑
  scheduleDaily(db, async () => db.all('SELECT id FROM users'));
  startScheduleReminders(db, logMod);

  // 健康检查（需求 13.5：GET /healthz）
  app.get('/healthz', (req, res) => {
    res.json({ ok: true });
  });

  /* ── 同一个地址，按设备分流（必须放在 express.static 之前） ──────
     桌面浏览器 → public/web/（桌面工作台）
     手机/平板 → public/index.html（手机端）
     可用 ?site=mobile / ?site=desktop 强制指定，方便调试
     ──────────────────────────────────────────────────────────── */
  function isMobileUA(ua) {
    const s = String(ua || '');
    return /Android|iPhone|iPod|iPad|Windows Phone|Mobile|harmonyos|OpenHarmony/i.test(s);
  }

  function pickIndex(req) {
    const force = String(req.query.site || '').toLowerCase();
    if (force === 'mobile' || force === 'desktop') return force;
    if (req.path === '/web' || req.path.startsWith('/web/')) return 'desktop';
    return isMobileUA(req.headers['user-agent']) ? 'mobile' : 'desktop';
  }

  // 根路径：按设备决定返回哪一版
  app.get('/', (req, res, next) => {
    const target = pickIndex(req);
    const file = target === 'desktop'
      ? path.join(PUBLIC_DIR, 'web', 'index.html')
      : path.join(PUBLIC_DIR, 'index.html');
    res.setHeader('Cache-Control', 'public, no-cache');
    if (fs.existsSync(file)) return res.sendFile(file);
    next();
  });

  // 静态前端：HTML/JS/CSS 用 no-cache（每次带 ETag 重新验证），避免部署后拿到旧文件
  app.use(express.static(PUBLIC_DIR, {
    setHeaders(res, filePath) {
      if (/\.(html|js|css)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'public, no-cache');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=3600');
      }
    },
  }));

  // SPA 兜底
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    // 静态资源缺失时不能返回 HTML：否则 <script src> 会把 HTML 当 JS 解析，
    // 报 Unexpected token '<'，还让依赖该脚本的模块悄悄降级。
    if (/\.(js|mjs|css|json|map|woff2?|ttf|otf|eot|png|jpe?g|gif|svg|ico|webp)$/i.test(req.path)) {
      return res.status(404).type('text/plain').send('Not found: ' + req.path);
    }
    const target = pickIndex(req);
    if (target === 'desktop') {
      const desktop = path.join(PUBLIC_DIR, 'web', 'index.html');
      if (fs.existsSync(desktop)) return res.sendFile(desktop);
    }
    const indexHtml = path.join(PUBLIC_DIR, 'index.html');
    if (fs.existsSync(indexHtml)) return res.sendFile(indexHtml);
    res.status(404).send('前端文件缺失，请检查 public/ 目录');
  });

  // 统一错误处理
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: '请求体不是合法 JSON' });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: '请求体过大' });
    }
    logMod.log('error', String(err && err.stack ? err.stack : err));
    if (!res.headersSent) res.status(err.status || 500).json({ error: err.status ? err.message : '服务器开小差了' });
  });

  const server = http.createServer(app);
  lifecycle.wrapStack(app._router.stack);
  require('./ws').initWs(server, db);
  server.listen(PORT, process.env.HOST || undefined, () => {
    startupDone();
    console.log('');
    console.log('  🐾 荔程碑 V0.1 已启动');
    console.log(`  ➜ 本机访问  http://localhost:${PORT}`);
    console.log(`  ➜ 数据库     ${DATABASE_URL.replace(/:[^:@/]+@/, ':***@')}`);
    console.log(`  ➜ 数据目录  ${DATA_DIR}`);
    console.log(`  ➜ 健康检查  http://localhost:${PORT}/healthz`);
    console.log('');
  });
}

main().catch((e) => {
  console.error('启动失败：', e && e.message ? e.message : e);
  lifecycle.holdUnknown('startup failed');
  process.exitCode = 1;
});
