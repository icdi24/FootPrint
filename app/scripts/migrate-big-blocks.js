// 旧版大目标「排入日程」把 source_type 误写为 custom，导致拖回手牌被当成独立日程拒绝。
// 本迁移把这些块改回 big：仅认 source_id 指向本人未归档 big_goals 的 custom 块，
// 真正手动新建的独立块 source_id 为空，不会被误改。可重复运行（幂等）。
const { Pool } = require('pg');

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('需要 DATABASE_URL');
  const pool = new Pool({ connectionString: url });
  try {
    const res = await pool.query(`
      UPDATE schedule_blocks sb
         SET source_type = 'big'
       WHERE sb.source_type = 'custom'
         AND sb.source_id IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM big_goals g
            WHERE g.id = sb.source_id AND g.owner_id = sb.user_id AND g.status != 'archived'
         )
    `);
    console.log(`migrated ${res.rowCount} big-goal block(s)`);
  } finally {
    await pool.end();
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
