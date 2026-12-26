// 数据库：PostgreSQL（pg 连接池）。从 SQLite 迁移而来，统一异步 API。
const { Pool } = require('pg');
const { currentRun, checkRun } = require('./agent/runtime-context');
const { scopedQuery, configureTransaction } = require('./agent/database-runtime');

// 把 SQLite 的 `?` 占位符转成 PG 的 `$1 $2 ...`。
// 本项目 SQL 中没有字符串字面量里的 `?`，可安全替换。
function q(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

// ⚠️ 数据库结构的唯一真源。改这里 / openDb() 的 ALTER / 触发器后，
//    必须同步更新根目录《数据库设计实现文档.md》（§3 表清单、§4 字段表、§5 迁移、§11 变更记录），
//    并跑：cd app && npm run check:schema-doc
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  nickname TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  avatar TEXT NOT NULL DEFAULT '🐾',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS goals (
  id SERIAL PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL DEFAULT 'daily',
  title TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '🎯',
  description TEXT NOT NULL DEFAULT '',
  freq_mode TEXT NOT NULL DEFAULT 'daily',
  freq_n INTEGER NOT NULL DEFAULT 1,
  weekdays TEXT NOT NULL DEFAULT '',
  window_start TEXT,
  window_end TEXT,
  duration_min INTEGER NOT NULL DEFAULT 30,
  difficulty INTEGER NOT NULL DEFAULT 3,
  start_date TEXT NOT NULL,
  end_date TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  streak_count INTEGER NOT NULL DEFAULT 0,
  streak_best INTEGER NOT NULL DEFAULT 0,
  est_total_min INTEGER,
  accept_criteria TEXT,
  total_points INTEGER,
  custom_points INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS check_ins (
  id SERIAL PRIMARY KEY,
  goal_id INTEGER NOT NULL REFERENCES goals(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  check_date TEXT NOT NULL,
  duration_min INTEGER NOT NULL,
  in_window INTEGER NOT NULL DEFAULT 0,
  points INTEGER NOT NULL,
  is_makeup INTEGER NOT NULL DEFAULT 0,
  evidence_text TEXT NOT NULL DEFAULT '',
  evidence_id INTEGER,
  status TEXT NOT NULL DEFAULT 'credited',
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_checkin_credited ON check_ins(goal_id, check_date) WHERE status = 'credited';
CREATE TABLE IF NOT EXISTS point_ledger (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  type TEXT NOT NULL,
  ref_type TEXT NOT NULL DEFAULT '',
  ref_id INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS goal_milestones (
  goal_id INTEGER NOT NULL,
  threshold INTEGER NOT NULL,
  awarded_at TEXT NOT NULL,
  PRIMARY KEY (goal_id, threshold)
);
CREATE TABLE IF NOT EXISTS verifications (
  id SERIAL PRIMARY KEY,
  goal_id INTEGER NOT NULL REFERENCES goals(id),
  submitter_id INTEGER NOT NULL,
  reviewer_id INTEGER NOT NULL,
  submit_count INTEGER NOT NULL DEFAULT 1,
  evidence_text TEXT NOT NULL DEFAULT '',
  evidence_ids TEXT NOT NULL DEFAULT '',
  self_statement TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  decided_at TEXT
);
CREATE TABLE IF NOT EXISTS wish_items (
  id SERIAL PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  category TEXT NOT NULL DEFAULT 'goods',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  emoji TEXT NOT NULL DEFAULT '🎁',
  price_cny REAL NOT NULL,
  points_cost INTEGER NOT NULL,
  image_id INTEGER,
  cooldown_days INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS wish_history (
  id SERIAL PRIMARY KEY,
  wish_id INTEGER NOT NULL,
  changed_by INTEGER NOT NULL,
  detail TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS redemptions (
  id SERIAL PRIMARY KEY,
  wish_item_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  points_locked INTEGER NOT NULL,
  points_charged INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'applied',
  note TEXT NOT NULL DEFAULT '',
  applied_at TEXT NOT NULL,
  confirmed_at TEXT,
  fulfilled_at TEXT
);
CREATE TABLE IF NOT EXISTS uploads (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'evidence',
  ext TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS usage_daily (
  user_id INTEGER NOT NULL REFERENCES users(id),
  usage_date TEXT NOT NULL,
  package_name TEXT NOT NULL,
  app_name TEXT NOT NULL DEFAULT '',
  seconds INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, usage_date, package_name)
);
CREATE INDEX IF NOT EXISTS idx_usage_date ON usage_daily(usage_date);

-- ===== AI 工作流与双端改造（待办计划 P0）=====

-- 大目标：长期方向，不能手动打卡，进度由 AI 写入，另留 done/total 客观计数
CREATE TABLE IF NOT EXISTS big_goals (
  id SERIAL PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '🏔️',
  description TEXT NOT NULL DEFAULT '',
  progress INTEGER NOT NULL DEFAULT 0,
  progress_note TEXT NOT NULL DEFAULT '',
  progress_at TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 个人画像：每用户一份、分块存（basic/resume/skills/goal_progress/important…）
-- status: active 正常 / void AI 标失效（删除只标失效，不物理删）
CREATE TABLE IF NOT EXISTS user_profiles (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  block TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'ai',
  status TEXT NOT NULL DEFAULT 'active',
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, block)
);

-- 画像快照：每次 apply 前存全量，可看历史、可回滚
CREATE TABLE IF NOT EXISTS profile_versions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  snapshot TEXT NOT NULL,
  changed_by TEXT NOT NULL DEFAULT 'ai',
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- 计划链快照：手改与 AI 重排共用同一套链路，每次写库后存快照
CREATE TABLE IF NOT EXISTS plan_versions (
  id SERIAL PRIMARY KEY,
  big_goal_id INTEGER NOT NULL REFERENCES big_goals(id),
  owner_id INTEGER NOT NULL REFERENCES users(id),
  snapshot TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'ai',
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- AI 日报：每晚 23:30 一人一份；ai_original 原文 + user_edited 改后版（空=未改）
CREATE TABLE IF NOT EXISTS diaries (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  diary_date TEXT NOT NULL,
  ai_original TEXT NOT NULL DEFAULT '',
  user_edited TEXT NOT NULL DEFAULT '',
  shared INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, diary_date)
);

-- zoowy 会话（按 user_id 隔离；两处入口进同一会话）
CREATE TABLE IF NOT EXISTS zoowy_sessions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL DEFAULT 'zoowy',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- zoowy 消息（meta 存 JSON：工具调用记录、入口上下文标记等）
CREATE TABLE IF NOT EXISTS zoowy_messages (
  id SERIAL PRIMARY KEY,
  session_id INTEGER NOT NULL REFERENCES zoowy_sessions(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  meta TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_zoowy_msg_session ON zoowy_messages(session_id);

-- AI 调用记账：成功 / 跳过 / 失败都记（skip = AI 判断不用改、整轮没调模型）
CREATE TABLE IF NOT EXISTS ai_calls (
  id SERIAL PRIMARY KEY,
  user_id INTEGER,
  workflow TEXT NOT NULL,
  action TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_calls_user ON ai_calls(user_id);

-- 按用户的 AI 设置（现有全局 settings 表只存积分系数，不动）
-- skip_confirm 默认关；report_changes 默认开
CREATE TABLE IF NOT EXISTS user_settings (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  skip_confirm INTEGER NOT NULL DEFAULT 0,
  report_changes INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

-- 画像变更留痕：每次真实改动画像记一条，用于「改完告诉用户改了什么」+ 可查历史。
-- reported = 当时 reportChanges 开关快照；关掉开关照样留痕，只是不推送 / 不计未读。
CREATE TABLE IF NOT EXISTS profile_changes (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  workflow TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  reported INTEGER NOT NULL DEFAULT 1,
  is_read INTEGER NOT NULL DEFAULT 0,
  version_id INTEGER,
  created_at TEXT NOT NULL,
  pair_id INTEGER
);
CREATE INDEX IF NOT EXISTS idx_profile_changes_user ON profile_changes(user_id, id DESC);

-- ===== 多人化：关系 / 邀请码 / 登录限流 =====
-- 组：严格 2 人，永久保留只标 status（历史记录的 pair_id 不能悬空）
CREATE TABLE IF NOT EXISTS pairs (
  id SERIAL PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  dissolved_at TEXT
);
CREATE TABLE IF NOT EXISTS pair_members (
  pair_id INTEGER NOT NULL REFERENCES pairs(id),
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
  joined_at TEXT NOT NULL,
  PRIMARY KEY (pair_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_pair_members_pair ON pair_members(pair_id);

-- 邀请码：一次性、24h、发码人可撤销
CREATE TABLE IF NOT EXISTS pair_invites (
  code TEXT PRIMARY KEY,
  pair_id INTEGER NOT NULL REFERENCES pairs(id),
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_by INTEGER REFERENCES users(id),
  used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_pair_invites_pair ON pair_invites(pair_id);

-- 登录失败计数：落库，进程重启不再清空
CREATE TABLE IF NOT EXISTS login_attempts (
  login_name TEXT NOT NULL,
  ip TEXT NOT NULL,
  fails INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (login_name, ip)
);

-- 绑定审计：组内双方可见
CREATE TABLE IF NOT EXISTS pair_events (
  id SERIAL PRIMARY KEY,
  pair_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pair_events_pair ON pair_events(pair_id);

-- 搭子私聊消息：同组两人互相发文字（read_at NULL = 未读）
CREATE TABLE IF NOT EXISTS pair_messages (
  id SERIAL PRIMARY KEY,
  pair_id INTEGER NOT NULL REFERENCES pairs(id),
  sender_id INTEGER NOT NULL REFERENCES users(id),
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_pair_messages_pair ON pair_messages(pair_id, id);

-- 匹配大厅发布：无搭子用户公开「找搭子」信息（note + 目标摘要快照）
CREATE TABLE IF NOT EXISTS hall_listings (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
  note TEXT NOT NULL DEFAULT '',
  goal_summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',   -- active / withdrawn
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hall_listings_status ON hall_listings(status);

-- 匹配大厅邀请：两个已登录账号互相组队（区别于邀请码的注册态入组）
CREATE TABLE IF NOT EXISTS hall_invites (
  id SERIAL PRIMARY KEY,
  from_user_id INTEGER NOT NULL REFERENCES users(id),
  to_user_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending',   -- pending / accepted / declined / cancelled
  created_at TEXT NOT NULL,
  responded_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_hall_invites_to ON hall_invites(to_user_id, status);
CREATE INDEX IF NOT EXISTS idx_hall_invites_from ON hall_invites(from_user_id, status);

-- ===== zoowy v2：规划草案 / 任务状态机 / 提议卡片 / 会话摘要 =====

-- 规划草案：唯一草案/确认/写入链路。big_goal_id 非空时复用已有大目标、只建小目标
CREATE TABLE IF NOT EXISTS planning_drafts (
  id SERIAL PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  big_goal_id INTEGER REFERENCES big_goals(id),
  goal TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('stage', 'daily')),
  weekly_minutes INTEGER,
  revision INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL CHECK (status IN ('clarifying', 'ready', 'applied')),
  proposal JSONB NOT NULL,
  result JSONB
);
CREATE INDEX IF NOT EXISTS idx_planning_drafts_owner ON planning_drafts(owner_id, id DESC);

-- 会话压缩摘要：只进本轮 prompt，不写画像、不触发留痕
CREATE TABLE IF NOT EXISTS zoowy_compactions (
  session_id INTEGER PRIMARY KEY REFERENCES zoowy_sessions(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  through_message_id INTEGER NOT NULL,
  summary TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 单轮任务状态机：requestId 幂等 + 取消 + 结果回放
CREATE TABLE IF NOT EXISTS zoowy_turns (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  input JSONB NOT NULL,
  state TEXT NOT NULL,
  result JSONB,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, request_id)
);

-- 提议卡片：30 分钟新鲜度 + result 幂等
CREATE TABLE IF NOT EXISTS zoowy_offers (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id INTEGER NOT NULL REFERENCES zoowy_sessions(id),
  payload JSONB NOT NULL,
  result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ===== 小组共同目标：与双人绑定完全并行的多人维度 =====
-- 小组表显式带 group_id，不加 pair_id、不进 pairTables、不用 fp_set_pair_id 触发器。

-- 小组主表：公开可被搜索申请 / 私有；只标 status，永不物理删
CREATE TABLE IF NOT EXISTS groups (
  id SERIAL PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '🏕️',
  description TEXT NOT NULL DEFAULT '',
  is_public INTEGER NOT NULL DEFAULT 0,
  is_official INTEGER NOT NULL DEFAULT 0,   -- 0=普通小组，1=官方认证小组
  org_type TEXT NOT NULL DEFAULT '',        -- ''=无；class=班级；club=社团；college=学院
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_groups_status ON groups(status);

-- 成员：多对多（一人多组），区别于 pair_members 的 user_id UNIQUE
CREATE TABLE IF NOT EXISTS group_members (
  group_id INTEGER NOT NULL REFERENCES groups(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  role TEXT NOT NULL DEFAULT 'member',
  status TEXT NOT NULL DEFAULT 'active',
  joined_at TEXT NOT NULL,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_group_members_user ON group_members(user_id);

-- 加入申请：公开组搜索后申请，组长通过
CREATE TABLE IF NOT EXISTS group_applications (
  id SERIAL PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES groups(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  responded_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_group_apps_group ON group_applications(group_id, status);
CREATE INDEX IF NOT EXISTS idx_group_apps_user ON group_applications(user_id, status);

-- 共同目标：通用可配置计量（count / duration / checkin_days）
CREATE TABLE IF NOT EXISTS group_goals (
  id SERIAL PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES groups(id),
  created_by INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '🎯',
  description TEXT NOT NULL DEFAULT '',
  metric_type TEXT NOT NULL DEFAULT 'count',
  unit TEXT NOT NULL DEFAULT '次',
  target_value NUMERIC NOT NULL,
  start_date TEXT,
  end_date TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_group_goals_group ON group_goals(group_id, status);

-- 成员打卡贡献：小组专属流水（只增），绝不写 point_ledger
CREATE TABLE IF NOT EXISTS group_contributions (
  id SERIAL PRIMARY KEY,
  group_goal_id INTEGER NOT NULL REFERENCES group_goals(id),
  group_id INTEGER NOT NULL REFERENCES groups(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  amount NUMERIC NOT NULL,
  metric_type TEXT NOT NULL,
  contrib_date TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_group_contrib_goal ON group_contributions(group_goal_id, id);
CREATE INDEX IF NOT EXISTS idx_group_contrib_group_user ON group_contributions(group_id, user_id);
-- checkin_days 同日同人同目标唯一（并发去重兜底）
CREATE UNIQUE INDEX IF NOT EXISTS uq_group_contrib_checkin_day
  ON group_contributions(group_goal_id, user_id, contrib_date)
  WHERE metric_type = 'checkin_days';

-- 私密组邀请码：24h 有效、可多人使用（一个码拉一整个班），只标撤销不物理删
CREATE TABLE IF NOT EXISTS group_invites (
  code TEXT PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES groups(id),
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_group_invites_group ON group_invites(group_id);

-- ===== Tab1 日程表 / Tab2 公告板（自由委托 + 日程时间块）=====
-- 红线：todos 绝不写 point_ledger，不提供任何手工加分入口（AGENTS.md §7-1）。

-- 自由委托 / 待办：不绑死今天，不计监督积分
CREATE TABLE IF NOT EXISTS todos (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  date_tag TEXT NOT NULL DEFAULT 'anytime',   -- anytime | today | date
  due_date TEXT,                                -- date_tag='date' 时的指定日期（TEXT，对齐 §2 日期约定）
  estimated_minutes INTEGER NOT NULL DEFAULT 30,
  big_goal_id INTEGER,                          -- 可空，关联大目标（刻意不加 FK，对齐 point_ledger 轻约束风格）
  done INTEGER NOT NULL DEFAULT 0,              -- 0/1，布尔统一 INTEGER（§2）
  done_at TEXT,
  deleted_at TEXT,                              -- 软删除，NULL = 未删
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_todos_user ON todos(user_id, id DESC);

-- 日程时间块：拖拽排程的落点，按 Asia/Shanghai 日期存
CREATE TABLE IF NOT EXISTS schedule_blocks (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  block_date TEXT NOT NULL,                     -- 业务日期 'YYYY-MM-DD'（上海时区，TEXT 对齐 §2）
  start_min INTEGER NOT NULL,                   -- 当天起始分钟 0–1439
  duration_min INTEGER NOT NULL,                -- 时长 ≥ 15
  source_type TEXT NOT NULL DEFAULT 'custom',   -- daily | mini | todo | custom
  source_id INTEGER,                            -- 可空，关联 goals.id 或 todos.id（无 FK）
  title TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  remind INTEGER NOT NULL DEFAULT 0,            -- 0/1
  done INTEGER NOT NULL DEFAULT 0,              -- 0/1
  deleted_at TEXT,                              -- 软删除，NULL = 未删
  returned_at TEXT,                             -- 今日收成：退回手牌的时刻，区别于普通删除
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_schedule_blocks_user_date ON schedule_blocks(user_id, block_date);

-- 今日收成：完成/退回的撤销凭证（基于真实前后状态，不复活无关提醒）
CREATE TABLE IF NOT EXISTS harvest_actions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  block_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  before_state JSONB NOT NULL DEFAULT '{}',
  after_state JSONB NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  undone_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_harvest_actions_user ON harvest_actions(user_id, created_at DESC);

-- 个人排程预览与应用回执，应用记录可撤销。
CREATE TABLE IF NOT EXISTS schedule_proposals (
  id UUID PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  snapshot TEXT NOT NULL,
  options JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  selected_option TEXT,
  receipt JSONB,
  applied_at TIMESTAMPTZ,
  undone_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_schedule_proposals_user ON schedule_proposals(user_id, applied_at DESC);

CREATE TABLE IF NOT EXISTS schedule_reminder_settings (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  enabled BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS schedule_reminders (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  source_type TEXT NOT NULL CHECK (source_type IN ('todo', 'block')),
  source_id INTEGER NOT NULL,
  due_at TIMESTAMPTZ NOT NULL,
  overdue_at TIMESTAMPTZ NOT NULL,
  snoozed_until TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  revision INTEGER NOT NULL DEFAULT 0,
  UNIQUE (user_id, source_type, source_id, due_at, overdue_at)
);
CREATE INDEX IF NOT EXISTS idx_schedule_reminders_user ON schedule_reminders(user_id, due_at DESC) WHERE cancelled_at IS NULL;

-- ===== 校园积分：独立账 + 礼品兑换（学院联动方向）=====
-- 红线：与个人积分 point_ledger 完全隔离，学校发放是校园积分的合法来源，绝不混入个人账。

-- 校园积分账本：只增，学校发放 / 活动奖励入账，兑换扣分
CREATE TABLE IF NOT EXISTS campus_point_ledger (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  type TEXT NOT NULL,                 -- school_grant / activity_reward / gift_redeem
  ref_type TEXT NOT NULL DEFAULT '',
  ref_id INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_campus_point_ledger_user ON campus_point_ledger(user_id, id DESC);

-- 校园礼品：学校管理的商品目录（学生只兑换，不自建）
CREATE TABLE IF NOT EXISTS campus_gifts (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  emoji TEXT NOT NULL DEFAULT '🎁',
  image_id INTEGER,
  points_cost INTEGER NOT NULL,
  stock INTEGER,                      -- 库存；NULL = 不限；兑换一次 -1，减到 0 下架
  status TEXT NOT NULL DEFAULT 'active',   -- active / archived
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 校园礼品兑换记录：简化流程（扣分 → applied → 学校确认 done）
CREATE TABLE IF NOT EXISTS campus_redemptions (
  id SERIAL PRIMARY KEY,
  gift_id INTEGER NOT NULL REFERENCES campus_gifts(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  points_charged INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'applied',   -- applied / done / cancelled
  applied_at TEXT NOT NULL,
  fulfilled_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_campus_redemptions_user ON campus_redemptions(user_id, id DESC);

-- 校园积分审计：grant / approve / reject / void 全记录（谁/何时/对谁/金额/理由）
CREATE TABLE IF NOT EXISTS campus_audit (
  id SERIAL PRIMARY KEY,
  actor_id INTEGER NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,             -- grant / approve / reject / void
  target_user_id INTEGER,
  amount INTEGER,
  ref_type TEXT NOT NULL DEFAULT '',
  ref_id INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_campus_audit_target ON campus_audit(target_user_id);

-- ===== 学院活动：官方活动 / 参加 / 打卡 / 审核（审核通过自动发校园积分）=====

CREATE TABLE IF NOT EXISTS activities (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  emoji TEXT NOT NULL DEFAULT '📚',
  points_reward INTEGER NOT NULL DEFAULT 0,   -- 每次通过审核打卡发放的校园积分
  start_date TEXT,
  end_date TEXT,
  status TEXT NOT NULL DEFAULT 'active',      -- active / archived
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activities_status ON activities(status);

-- 参加记录（多对多）
CREATE TABLE IF NOT EXISTS activity_members (
  activity_id INTEGER NOT NULL REFERENCES activities(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  joined_at TEXT NOT NULL,
  PRIMARY KEY (activity_id, user_id)
);

-- 活动打卡：pending / approved / rejected；rejected 可补交重交（resubmit_of 关联原打卡）
CREATE TABLE IF NOT EXISTS activity_checkins (
  id SERIAL PRIMARY KEY,
  activity_id INTEGER NOT NULL REFERENCES activities(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  evidence_text TEXT NOT NULL DEFAULT '',
  evidence_ids TEXT NOT NULL DEFAULT '',      -- 逗号分隔图片 id（复用 uploads）
  status TEXT NOT NULL DEFAULT 'pending',
  reason TEXT NOT NULL DEFAULT '',
  resubmit_of INTEGER,
  reviewed_by INTEGER,
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_checkins_activity ON activity_checkins(activity_id, status);
CREATE INDEX IF NOT EXISTS idx_activity_checkins_user ON activity_checkins(user_id);
`;

// 打开连接池并建表（异步）。
async function openDb(connString, journal) {
  require('./write-guard').assertWriteAllowed();
  if (!journal) {
    const path = require('node:path');
    const dir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, '..', 'data');
    return require('./deletion-journal').withDeletionJournal(dir, guard => openDb(connString, guard));
  }
  journal?.assertCurrent();
  const pool = require('./lifecycle').lifecycle.pool(new Pool({ connectionString: connString, max: 10, connectionTimeoutMillis: 3000 }));
  // 建表
  const migration = await pool.connect();
  try {
    await migration.query('BEGIN');
    await migration.query("SET LOCAL lock_timeout = '5s'");
    await migration.query("SET LOCAL statement_timeout = '30s'");
    await migration.query('SELECT pg_advisory_xact_lock(734153, 0)');
  journal?.assertCurrent();
  await migration.query(SCHEMA);
  await migration.query('ALTER TABLE uploads ADD COLUMN IF NOT EXISTS operation_key TEXT');
  await migration.query('ALTER TABLE uploads ADD COLUMN IF NOT EXISTS content_hash TEXT');
  await migration.query('ALTER TABLE uploads ADD COLUMN IF NOT EXISTS byte_size BIGINT');
  await migration.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_upload_operation ON uploads(user_id, operation_key) WHERE operation_key IS NOT NULL');
  // Reversals do not erase positive source claims. Historical duplicates STOP
  // migration even when offset; never silently rewrite financial history.
  await migration.query("CREATE UNIQUE INDEX IF NOT EXISTS uq_stage_credit_source ON point_ledger(user_id, ref_type, ref_id) WHERE type='stage_credit' AND ref_type='verification' AND delta > 0");
  // activities 比 todos 后创建，待两表就绪再建立外键。旧卡无来源 ID，仅在首次迁移时匹配。
  await migration.query(`
    DO $migration$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='todos'::regclass
                     AND attname='activity_id' AND NOT attisdropped) THEN
        ALTER TABLE todos ADD COLUMN IF NOT EXISTS activity_id INTEGER REFERENCES activities(id);
        -- 只回填原始格式、与报名同一秒且双向唯一的卡，歧义记录不猜测。
        WITH matches AS (
          SELECT t.id, m.activity_id,
                 count(*) OVER (PARTITION BY t.id) AS matches_per_card,
                 count(*) OVER (PARTITION BY m.user_id,m.activity_id) AS cards_per_member
            FROM todos t JOIN activity_members m ON m.user_id=t.user_id
            JOIN activities a ON a.id=m.activity_id
           WHERE t.activity_id IS NULL AND t.title=a.title AND t.note='学院活动「'||a.title||'」'
             AND left(t.created_at,19)=left(m.joined_at,19)
        )
        UPDATE todos t SET activity_id=m.activity_id FROM matches m
         WHERE t.id=m.id AND m.matches_per_card=1 AND m.cards_per_member=1;
      END IF;
    END $migration$;
  `);
  // 迁移：老库补 custom_points 字段（幂等）
  await migration.query('ALTER TABLE goals ADD COLUMN IF NOT EXISTS custom_points INTEGER');
  await migration.query('ALTER TABLE schedule_blocks ADD COLUMN IF NOT EXISTS fixed BOOLEAN NOT NULL DEFAULT TRUE');
  await migration.query('ALTER TABLE schedule_blocks ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 0');
  await migration.query('ALTER TABLE todos ADD COLUMN IF NOT EXISTS schedule_deferred_until TEXT');
  await migration.query('ALTER TABLE schedule_blocks ADD COLUMN IF NOT EXISTS returned_at TEXT');
  // Only transitions observed by this version establish legacy completion provenance.
  await migration.query('ALTER TABLE schedule_blocks ADD COLUMN IF NOT EXISTS legacy_completed_at TEXT');
  await migration.query('ALTER TABLE schedule_blocks ADD COLUMN IF NOT EXISTS legacy_completed_revision INTEGER');
  await migration.query('ALTER TABLE schedule_reminders ADD COLUMN IF NOT EXISTS cancellation_reason TEXT');
  // 迁移：计划链字段（P0-2，与现有 status 状态机解耦；老目标四列全空 = 不在计划链）
  // 注意：不加 FK —— goals 建表早于 big_goals，纯列也符合本项目 point_ledger 的轻约束风格
  await migration.query('ALTER TABLE goals ADD COLUMN IF NOT EXISTS big_goal_id INTEGER');
  await migration.query('ALTER TABLE goals ADD COLUMN IF NOT EXISTS planned_date TEXT');
  await migration.query('ALTER TABLE goals ADD COLUMN IF NOT EXISTS plan_order INTEGER');
  await migration.query("ALTER TABLE goals ADD COLUMN IF NOT EXISTS plan_status TEXT");
  // 迁移：zoowy v2 草案应用时形成小目标前置依赖链（whtmo 引入，融合时补齐）
  await migration.query('ALTER TABLE goals ADD COLUMN IF NOT EXISTS prerequisite_goal_id INTEGER');
  // 迁移：画像块分享标记（P3：默认仅自己，主动分享后对方可见）
  await migration.query('ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS shared INTEGER NOT NULL DEFAULT 0');
  // partner_id 仅保留作回滚兼容，新代码一律读 pair_members
  await migration.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS partner_id INTEGER');
  // 迁移：多人化 —— 登录名 + 各业务表记录产生时所属组（可见性快照）
  await migration.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS login_name TEXT');
  // 迁移：AI 日报按用户开关，默认关（多人后避免按人数线性烧额度）
  await migration.query('ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS daily_enabled INTEGER NOT NULL DEFAULT 0');
  // 迁移：管理员标记（后台入口用，默认 0）
  await migration.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin INTEGER NOT NULL DEFAULT 0');
  // 迁移：校园角色细分 —— member / admin / school_reviewer（管理端鉴权用 role）
  await migration.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'member'");
  // 迁移：老管理员回填 role —— 历史账号只有 is_admin=1、role 仍默认 member，新接口 requireSchoolAdmin 会 403；
  // 幂等回填：is_admin=1 即学校管理员，补 role='admin'（改后不再是 member，不会重复触发）。
  await migration.query("UPDATE users SET role = 'admin' WHERE is_admin = 1 AND role = 'member'");
  // 迁移：首登强制改密标记 —— 发号脚本新建的账号置 1，登录后前端弹窗强制改密（改完置 0）
  await migration.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password INTEGER NOT NULL DEFAULT 0');
  // 迁移：微信式「状态」——单列 JSON（emoji/label/text/group/at），NULL = 没设；不改 SCHEMA 真源
  await migration.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS status TEXT');
  // 迁移：注册与配对改造 —— 邀请码绑人不绑组，pair_id 可空；两列记录待确认请求
  await migration.query('ALTER TABLE pair_invites ALTER COLUMN pair_id DROP NOT NULL');
  await migration.query('ALTER TABLE pair_invites ADD COLUMN IF NOT EXISTS requested_by INTEGER REFERENCES users(id)');
  await migration.query('ALTER TABLE pair_invites ADD COLUMN IF NOT EXISTS requested_at TEXT');
  // 迁移：zoowy v2 —— 草案支持复用已有大目标（幂等，与 SCHEMA 的列定义重复无害）
  await migration.query('ALTER TABLE planning_drafts ADD COLUMN IF NOT EXISTS big_goal_id INTEGER REFERENCES big_goals(id)');
  await migration.query('ALTER TABLE zoowy_sessions ADD COLUMN IF NOT EXISTS generation INTEGER NOT NULL DEFAULT 0');
  await migration.query("ALTER TABLE zoowy_turns ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'foreground' CHECK (kind IN ('foreground','background'))");
  await migration.query("ALTER TABLE zoowy_turns ADD COLUMN IF NOT EXISTS deadline_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '60 seconds')");
  await migration.query('ALTER TABLE zoowy_turns ADD COLUMN IF NOT EXISTS finished_at TIMESTAMPTZ');
  await migration.query('ALTER TABLE zoowy_turns ADD COLUMN IF NOT EXISTS session_id INTEGER');
  await migration.query('ALTER TABLE zoowy_turns ADD COLUMN IF NOT EXISTS session_generation INTEGER');
  await migration.query("ALTER TABLE zoowy_turns ADD COLUMN IF NOT EXISTS report JSONB NOT NULL DEFAULT '{}'");
  await migration.query('ALTER TABLE zoowy_turns ADD COLUMN IF NOT EXISTS input_hash TEXT');
  await migration.query('ALTER TABLE zoowy_turns ADD COLUMN IF NOT EXISTS cleared BOOLEAN NOT NULL DEFAULT FALSE');
  // Expired legacy rows cannot retain the foreground slot forever. New workers
  // fence every commit against this row and deadline, including after restart.
  await migration.query("UPDATE zoowy_turns SET state='failed',finished_at=NOW() WHERE state IN ('running','cancelling') AND deadline_at <= NOW()");
  const duplicate = await migration.query("SELECT user_id FROM zoowy_turns WHERE kind='foreground' AND state IN ('running','cancelling') GROUP BY user_id HAVING COUNT(*)>1");
  if (duplicate.rowCount) throw new Error('存在重复的活动 Agent 任务，请停止旧实例并等待任务过期后重启');
  await migration.query("CREATE UNIQUE INDEX IF NOT EXISTS uq_zoowy_active_foreground ON zoowy_turns(user_id) WHERE kind='foreground' AND state IN ('running','cancelling')");
  // 迁移：官方小组 —— 官方认证标记 + 班级/社团/学院分类
  await migration.query('ALTER TABLE groups ADD COLUMN IF NOT EXISTS is_official INTEGER NOT NULL DEFAULT 0');
  await migration.query("ALTER TABLE groups ADD COLUMN IF NOT EXISTS org_type TEXT NOT NULL DEFAULT ''");
  const pairTables = [
    'goals', 'check_ins', 'point_ledger', 'goal_milestones', 'verifications',
    'wish_items', 'wish_history', 'redemptions', 'uploads', 'usage_daily',
    'big_goals', 'user_profiles', 'profile_versions', 'plan_versions',
    'diaries', 'zoowy_sessions', 'zoowy_messages', 'ai_calls', 'user_settings',
    'profile_changes',
    'planning_drafts', 'zoowy_compactions', 'zoowy_turns', 'zoowy_offers',
    'todos', 'schedule_blocks',
  ];
  for (const t of pairTables) {
    await migration.query(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS pair_id INTEGER`);
  }
  // 所有业务记录 INSERT 时自动打上「产生时所属组」快照，避免漏改写入点
  await migration.query(`
    CREATE OR REPLACE FUNCTION fp_set_pair_id() RETURNS trigger AS $$
    DECLARE j jsonb; uid integer; pid integer;
    BEGIN
      IF NEW.pair_id IS NOT NULL THEN RETURN NEW; END IF;
      j := to_jsonb(NEW);
      uid := COALESCE((j->>'user_id')::integer, (j->>'owner_id')::integer,
                      (j->>'submitter_id')::integer, (j->>'changed_by')::integer);
      IF uid IS NOT NULL THEN
        SELECT pm.pair_id INTO pid FROM pair_members pm WHERE pm.user_id = uid;
      ELSIF (j ? 'goal_id') THEN
        SELECT g.pair_id INTO pid FROM goals g WHERE g.id = (j->>'goal_id')::integer;
      END IF;
      IF pid IS NOT NULL THEN NEW.pair_id := pid; END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);
  for (const t of pairTables) {
    await migration.query(`DROP TRIGGER IF EXISTS trg_${t}_pair ON ${t}`);
    await migration.query(`CREATE TRIGGER trg_${t}_pair BEFORE INSERT ON ${t} FOR EACH ROW EXECUTE FUNCTION fp_set_pair_id()`);
  }
    await migration.query("INSERT INTO settings(key,value) VALUES ('cutover_schema','1') ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value");
    journal?.assertCurrent();
    await migration.query('COMMIT');
  } catch (error) {
    await migration.query('ROLLBACK').catch(() => {});
    migration.release();
    await pool.end();
    throw error;
  }
  migration.release();
  return makeDb(pool);
}

// 统一异步 API，对齐原有 prepare().get()/.all()/.run() 语义。
function makeDb(pool, rootPool = pool, inTransaction = false) {
  async function query(sql, params) {
    if (currentRun()) {
      checkRun();
      if (inTransaction) return scopedQuery(pool, q(sql), params || [], rootPool);
      return tx(makeDb(pool), (c) => c.query(sql, params), { timeoutMs: 5000 });
    }
    const r = await pool.query(q(sql), params || []);
    return r;
  }
  return {
    pool,
    rootPool,
    inTransaction,
    // 单行或 undefined
    async get(sql, params) {
      const r = await query(sql, params);
      return r.rows[0];
    },
    // 多行
    async all(sql, params) {
      const r = await query(sql, params);
      return r.rows;
    },
    // 写入；返回 { changes, id }
    async run(sql, params) {
      const r = await query(sql, params);
      return { changes: r.rowCount, id: r.rows && r.rows[0] ? r.rows[0].id : undefined };
    },
    async exec(sql) {
      await query(sql);
    },
    query,
  };
}

// 只增不改不删：流水写入（含 balance_after 快照）。
async function ledgerAdd(db, { userId, delta, type, refType = '', refId = 0, note = '' }) {
  if (!db.inTransaction) return tx(db, (c) => ledgerAdd(c, { userId, delta, type, refType, refId, note }));
  await db.get('SELECT pg_advisory_xact_lock(7420, ?)', [userId]);
  const row = await db.get('SELECT COALESCE(SUM(delta), 0) AS bal FROM point_ledger WHERE user_id = ?', [userId]);
  const balanceAfter = Number(row.bal) + delta;
  const info = await db.run(
    `INSERT INTO point_ledger (user_id, delta, balance_after, type, ref_type, ref_id, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [userId, delta, balanceAfter, type, refType, refId, note, new Date().toISOString()]
  );
  return { id: Number(info.id), balanceAfter };
}

async function balanceOf(db, userId) {
  const row = await db.get('SELECT COALESCE(SUM(delta), 0) AS bal FROM point_ledger WHERE user_id = ?', [userId]);
  return Number(row.bal);
}

// 事务：fn 拿到一个专用 client，其上有与 db 相同的 get/all/run/exec/query 方法。
async function tx(db, fn, options = {}) {
  if (db.inTransaction) return fn(db);
  checkRun();
  const client = await db.pool.connect();
  const c = makeDb(client, db.rootPool || db.pool, true);
  let committing = false;
  try {
    await client.query('BEGIN');
    if (options.readOnly) await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await configureTransaction(client, options.timeoutMs || (currentRun() ? 5000 : 30000));
    const r = await fn(c);
    checkRun();
    committing = true;
    await client.query('COMMIT');
    return r;
  } catch (e) {
    if (committing && (!e.code || e.code.startsWith('08'))) {
      e.code = 'commit_unknown'; e.status = 503;
      e.message = '提交结果待确认，请查询原操作状态后再试';
      require('./lifecycle').lifecycle.holdUnknown('database commit');
    }
    try { await client.query('ROLLBACK'); }
    catch (_) { client._securityBroken = true; }
    throw e;
  } finally {
    client.release(Boolean(client._securityBroken));
  }
}

async function openRuntimeDb(connString) {
  const pool = require('./lifecycle').lifecycle.pool(new Pool({ connectionString: connString, max: 10, connectionTimeoutMillis: 3000 }));
  try {
    const result = await pool.query("SELECT value FROM settings WHERE key='cutover_schema'");
    if (result.rows[0]?.value !== '1') throw new Error('需要显式离线迁移，禁止正常启动时隐式建表');
    // Validate the required schedule source column before exposing a legacy database.
    try { await pool.query('SELECT activity_id FROM todos LIMIT 0'); }
    catch (error) {
      if (error.code !== '42703' && error.code !== '42P01') throw error;
      throw new Error('Missing todos.activity_id, run explicit offline migration first', { cause: error });
    }
    return makeDb(pool);
  } catch (error) { await pool.end(); throw error; }
}
module.exports = { openDb, openRuntimeDb, makeDb, ledgerAdd, balanceOf, tx, q };
