// 历程只从当前账号的有效记录汇总。不复用有分页上限、包含搭档的打卡列表。
const { todayStr } = require('./tz');

async function personalJourney(db, userId) {
  const today = todayStr();
  // 补卡归到打卡日，奖励、验收、愿望和待办按北京时间实际发生日计算。
  // 一次查询使用同一快照，避免验收及其积分入账被读成两个不同状态。
  const days = await db.all(
    `WITH events(day, kind, minutes, points, title) AS (
       SELECT c.check_date, 'check', c.duration_min, c.points, g.title
       FROM check_ins c JOIN goals g ON g.id = c.goal_id AND g.owner_id = c.user_id
       WHERE c.user_id = ? AND c.status = 'credited'
       UNION ALL
       SELECT to_char(v.decided_at::timestamptz AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD'),
              'stage', 0, 0, g.title
       FROM verifications v JOIN goals g ON g.id = v.goal_id AND g.owner_id = v.submitter_id
       WHERE v.submitter_id = ? AND v.status = 'approved'
       UNION ALL
       SELECT to_char(created_at::timestamptz AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD'),
              type, 0, delta, NULL
       FROM point_ledger WHERE user_id = ? AND type IN ('streak_bonus', 'stage_credit') AND delta > 0
       UNION ALL
       SELECT to_char(fulfilled_at::timestamptz AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD'),
              'wish', 0, 0, NULL
       FROM redemptions WHERE user_id = ? AND status = 'done'
       UNION ALL
       SELECT to_char(done_at::timestamptz AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD'),
              'todo', 0, 0, NULL
       FROM todos WHERE user_id = ? AND done = 1 AND deleted_at IS NULL
     )
     SELECT day, SUM(minutes)::int AS minutes, SUM(points)::int AS points,
            COUNT(*) FILTER (WHERE kind = 'check')::int AS checks,
            COUNT(*) FILTER (WHERE kind = 'stage')::int AS stages,
            COUNT(*) FILTER (WHERE kind = 'streak_bonus')::int AS bonuses,
            COUNT(*) FILTER (WHERE kind = 'wish')::int AS wishes,
            COUNT(*) FILTER (WHERE kind = 'todo')::int AS todos,
            (array_agg(title ORDER BY kind = 'stage' DESC, minutes DESC, title)
              FILTER (WHERE title IS NOT NULL))[1] AS title
     FROM events WHERE day <= ? GROUP BY day ORDER BY day`,
    [userId, userId, userId, userId, userId, today]
  );
  return { today, days };
}

module.exports = { personalJourney };
