// 关系层：小组查询与权限判定的唯一入口（对应 pair.js 角色）。
// 小组维度与双人绑定（pairs/pair_members）完全独立，互不感知、互不影响。

// 我加入的小组（active）列表，附带我在其中的角色与成员数（单次查询聚合，避免 N+1）
async function memberGroups(db, userId) {
  return db.all(
    `SELECT g.*, gm.role,
            (SELECT COUNT(*)::int FROM group_members m WHERE m.group_id = g.id AND m.status = 'active') AS member_count
       FROM groups g
       JOIN group_members gm ON gm.group_id = g.id
      WHERE gm.user_id = ? AND gm.status = 'active' AND g.status = 'active'
      ORDER BY g.id DESC`,
    [userId]
  );
}

// 是否是某组的 active 成员
async function memberOf(db, userId, groupId) {
  const r = await db.get(
    "SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ? AND status = 'active'",
    [groupId, userId]
  );
  return !!r;
}

// 组内角色：'owner' | 'member' | null（非 active 成员返回 null）
async function groupRole(db, groupId, userId) {
  const r = await db.get(
    "SELECT role FROM group_members WHERE group_id = ? AND user_id = ? AND status = 'active'",
    [groupId, userId]
  );
  return r ? r.role : null;
}

// 是否组长
async function groupOwner(db, groupId, userId) {
  return (await groupRole(db, groupId, userId)) === 'owner';
}

module.exports = { memberGroups, memberOf, groupRole, groupOwner };
