// 在已初始化的本机测试库运行。使用同名临时表，既不读取也不改动业务行。
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { makeDb } = require('../src/db');
const { personalJourney } = require('../src/journey');
const { todayStr, addDaysStr } = require('../src/tz');

async function run() {
  const connectionString = process.env.JOURNEY_TEST_DATABASE_URL;
  if (!connectionString || !['localhost', '127.0.0.1'].includes(new URL(connectionString).hostname)) {
    throw new Error('请将 JOURNEY_TEST_DATABASE_URL 指向已初始化的本机测试库');
  }
  const client = new Client({ connectionString });
  await client.connect();
  const db = makeDb(client);
  try {
    await client.query('BEGIN');
    for (const table of ['goals', 'check_ins', 'verifications', 'point_ledger', 'redemptions', 'todos']) {
      await client.query(`CREATE TEMP TABLE ${table} ON COMMIT DROP AS SELECT * FROM public.${table} WITH NO DATA`);
    }
    const today = todayStr();
    const yesterday = addDaysStr(today, -1);
    const midnight = yesterday + 'T16:00:00Z';
    assert.deepEqual(await personalJourney(db, 1), { today, days: [] });
    await db.run(`INSERT INTO goals (id, owner_id, title) VALUES
      (1,1,'练琴'),(2,1,'独奏'),(3,2,'别人的目标')`);
    await db.run(`INSERT INTO check_ins (goal_id, user_id, check_date, duration_min, points, status)
      SELECT 1, 1, to_char(?::date-i, 'YYYY-MM-DD'), 15, 5, 'credited' FROM generate_series(0,120) i`, [today]);
    await db.run(`INSERT INTO check_ins (goal_id, user_id, check_date, duration_min, points, status) VALUES
      (1,1,?,60,20,'revoked'), (1,1,?,60,20,'rejected'), (3,2,?,120,200,'credited')`, [today, today, today]);
    await db.run(`INSERT INTO verifications (goal_id, submitter_id, status, decided_at) VALUES
      (2,1,'approved',?), (2,1,'rejected',?), (3,2,'approved',?)`, [midnight, midnight, midnight]);
    await db.run(`INSERT INTO point_ledger (user_id, type, delta, created_at) VALUES
      (1,'checkin',5,?), (1,'stage_credit',20,?), (1,'streak_bonus',3,?),
      (1,'redeem_refund',50,?), (2,'streak_bonus',100,?)`, Array(5).fill(midnight));
    await db.run(`INSERT INTO todos (user_id, done, done_at, deleted_at) VALUES
      (1,1,?,NULL), (1,1,?,?), (1,0,?,NULL), (2,1,?,NULL)`, Array(5).fill(midnight));
    await db.run(`INSERT INTO redemptions (user_id, status, fulfilled_at) VALUES
      (1,'done',?), (1,'applied',NULL), (2,'done',?)`, [yesterday + 'T15:59:59Z', midnight]);

    const { days } = await personalJourney(db, 1);
    assert.equal(days.length, 121);
    assert.equal(days[0].day, addDaysStr(today, -120));
    assert.deepEqual(days.at(-2), {
      day: yesterday, title: '练琴', checks: 1, minutes: 15, points: 5, stages: 0, bonuses: 0, todos: 0, wishes: 1,
    });
    assert.deepEqual(days.at(-1), {
      day: today, title: '独奏', checks: 1, minutes: 15, points: 28, stages: 1, bonuses: 1, todos: 1, wishes: 0,
    });
    console.log('成就历程通过：本人隔离、121 天历史、打卡有效性、奖励去重、验收、待办、愿望及北京时间跨日。');
  } finally {
    try { await client.query('ROLLBACK'); } finally { await client.end(); }
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
