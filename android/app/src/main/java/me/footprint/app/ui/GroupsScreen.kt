package me.footprint.app.ui

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import me.footprint.app.net.Api
import me.footprint.app.net.ApiException
import me.footprint.app.net.GroupBrief
import me.footprint.app.net.GroupDetail
import me.footprint.app.net.GroupGoal
import me.footprint.app.net.GroupLeaderRow
import me.footprint.app.net.Session
import me.footprint.app.ui.theme.PixelColors
import me.footprint.app.ui.theme.PixelType

/**
 * 小组页：我的小组 + 搜索公开小组 + 建组入口 + 单组详情（共同目标/打卡贡献/排行榜）。
 * 对齐 Web 端 public/js/pages/groups.js（列表）与 group.js（单组详情）。
 *
 * 页面自己用 remember 管理状态、直接调 Api，token 走 Session.token(context)。
 * 底部 tab 顺序与 Web 一致：今天 / 目标 / 荔行 / 我的（本页是「荔行」里的「小组」子页签）。
 */

private fun fmtNum(n: Double): String {
  val v = if (n == Math.floor(n) && !n.isInfinite()) n.toLong() else Math.round(n * 10.0) / 10.0
  return String.format(java.util.Locale.CHINA, "%,d", v.toLong())
}

private fun fmtNumInt(n: Int): String = String.format(java.util.Locale.CHINA, "%,d", n)

/** 贡献折算分钟 → "X 小时 Y 分"（对齐 Web group.js fmtMinutes） */
private fun fmtMinutes(min: Double): String {
  val n = Math.round(min).toInt()
  return if (n >= 60) {
    val h = n / 60
    val m = n % 60
    if (m > 0) "$h 小时 $m 分" else "$h 小时"
  } else {
    "$n 分钟"
  }
}

private fun metricLabel(metricType: String): String = when (metricType) {
  "duration" -> "累计时长"
  "checkin_days" -> "打卡天数"
  else -> "累计次数"
}

@Composable
fun GroupsScreen(vm: AppViewModel) {
  val loggedIn by vm.loggedIn.collectAsStateWithLifecycle()
  if (!loggedIn) {
    GroupsGuest(vm = vm)
    return
  }
  val context = LocalContext.current
  val scope = rememberCoroutineScope()

  // 我的小组列表
  var groups by remember { mutableStateOf<List<GroupBrief>>(emptyList()) }
  var loading by remember { mutableStateOf(true) }
  var error by remember { mutableStateOf<String?>(null) }

  // 搜索
  var searchQuery by remember { mutableStateOf("") }
  var searchResults by remember { mutableStateOf<List<GroupBrief>>(emptyList()) }
  var searching by remember { mutableStateOf(false) }

  // 当前打开的单组详情（null = 列表视图）
  var openGroupId by remember { mutableStateOf<Long?>(null) }

  // 弹层状态
  var showCreate by remember { mutableStateOf(false) }
  var applyTarget by remember { mutableStateOf<GroupBrief?>(null) }

  suspend fun load() {
    val token = Session.token(context) ?: return
    loading = true
    error = null
    try {
      groups = Api.myGroups(token)
    } catch (e: Exception) {
      error = (e as? ApiException)?.message ?: e.message ?: "加载失败"
    } finally {
      loading = false
    }
  }

  suspend fun doSearch(q: String) {
    val token = Session.token(context) ?: return
    searching = true
    try {
      searchResults = Api.searchGroups(token, q)
    } catch (e: Exception) {
      searchResults = emptyList()
    } finally {
      searching = false
    }
  }

  LaunchedEffect(Unit) { load() }

  Screen {
    Column(
      modifier = Modifier
        .fillMaxWidth()
        .verticalScroll(rememberScrollState()),
    ) {
      // 页头
      GroupHeader(onCreate = { showCreate = true })
      Spacer(Modifier.height(12.dp))

      if (openGroupId != null) {
        // ---- 单组详情 ----
        GroupDetailView(
          groupId = openGroupId!!,
          onBack = { openGroupId = null; scope.launch { load() } },
          onChanged = { scope.launch { load() } },
        )
        Spacer(Modifier.height(24.dp))
        return@Column
      }

      // ---- 我的小组 ----
      SectionTitle(title = "我的小组", count = if (groups.isEmpty()) "" else "${groups.size} 个")
      Spacer(Modifier.height(8.dp))

      if (loading) {
        Text("加载中…", style = PixelType.Body, color = PixelColors.Ink3)
        Spacer(Modifier.height(12.dp))
      } else if (error != null) {
        Text("😿 $error", style = PixelType.Body, color = PixelColors.RedDeep)
        Spacer(Modifier.height(8.dp))
        PixelSmallButton(text = "重试", onClick = { scope.launch { load() } }, filled = false)
        Spacer(Modifier.height(12.dp))
      } else if (groups.isEmpty()) {
        EmptyHint(emoji = "🏕️", title = "还没加入任何小组", subtitle = "建一个，或搜一个公开小组申请加入")
      } else {
        for (g in groups) {
          GroupCard(g = g, onClick = { openGroupId = g.id })
          Spacer(Modifier.height(12.dp))
        }
      }

      PixelButton(
        text = "＋ 建小组",
        onClick = { showCreate = true },
        modifier = Modifier.fillMaxWidth(),
      )

      Spacer(Modifier.height(20.dp))

      // ---- 搜索公开小组 ----
      SectionTitle(title = "搜索公开小组")
      Spacer(Modifier.height(8.dp))
      PixelTextField(
        value = searchQuery,
        onValueChange = { v ->
          searchQuery = v
          val q = v.trim()
          if (q.isEmpty()) {
            searchResults = emptyList()
          } else {
            scope.launch { doSearch(q) }
          }
        },
        placeholder = "输入小组名搜索…",
        modifier = Modifier.fillMaxWidth(),
        maxLength = 40,
      )
      Spacer(Modifier.height(10.dp))

      if (searching) {
        Text("搜索中…", style = PixelType.Small, color = PixelColors.Ink3)
      } else if (searchQuery.isNotBlank() && searchResults.isEmpty()) {
        EmptyHint(emoji = "🔍", title = "没有找到匹配的小组", subtitle = "换个关键词试试，或直接建一个")
      } else {
        for (g in searchResults) {
          SearchCard(g = g, onApply = { applyTarget = g })
          Spacer(Modifier.height(12.dp))
        }
      }

      Spacer(Modifier.height(24.dp))
    }
  }

  // ---- 建组弹层 ----
  if (showCreate) {
    CreateGroupSheet(
      onDismiss = { showCreate = false },
      onSave = { name, emoji, description, isPublic ->
        scope.launch {
          val token = Session.token(context) ?: return@launch
          try {
            Api.createGroup(
              token,
              me.footprint.app.net.GroupCreatePayload(name, emoji, description, isPublic),
            )
            showCreate = false
            Toast.makeText(context, "小组已创建", Toast.LENGTH_SHORT).show()
            load()
          } catch (e: Exception) {
            Toast.makeText(context, (e as? ApiException)?.message ?: "创建失败", Toast.LENGTH_SHORT).show()
          }
        }
      },
    )
  }

  // ---- 申请加入弹层 ----
  applyTarget?.let { target ->
    ApplySheet(
      group = target,
      onDismiss = { applyTarget = null },
      onApply = { message ->
        scope.launch {
          val token = Session.token(context) ?: return@launch
          try {
            Api.applyGroup(token, target.id, message)
            applyTarget = null
            Toast.makeText(context, "申请已提交，等组长通过", Toast.LENGTH_SHORT).show()
            searchResults = emptyList()
          } catch (e: Exception) {
            Toast.makeText(context, (e as? ApiException)?.message ?: "申请失败", Toast.LENGTH_SHORT).show()
          }
        }
      },
    )
  }
}

// ---------------------------------------------------------------------------
// 单组详情
// ---------------------------------------------------------------------------

@Composable
private fun GroupDetailView(
  groupId: Long,
  onBack: () -> Unit,
  onChanged: () -> Unit,
) {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()

  var detail by remember { mutableStateOf<GroupDetail?>(null) }
  var loading by remember { mutableStateOf(true) }
  var error by remember { mutableStateOf<String?>(null) }

  // 弹层
  var showGoalCreate by remember { mutableStateOf(false) }
  var contributeTarget by remember { mutableStateOf<GroupGoal?>(null) }
  var showGroupBoard by remember { mutableStateOf(false) }
  var showGoalBoard by remember { mutableStateOf<GroupGoal?>(null) }
  var showInvite by remember { mutableStateOf(false) }
  var confirmLeave by remember { mutableStateOf(false) }
  var confirmDissolve by remember { mutableStateOf(false) }
  var showEdit by remember { mutableStateOf(false) }
  var joinByCode by remember { mutableStateOf(false) }

  suspend fun load() {
    val token = Session.token(context) ?: return
    loading = true
    error = null
    try {
      detail = Api.getGroup(token, groupId)
    } catch (e: Exception) {
      error = (e as? ApiException)?.message ?: e.message ?: "加载失败"
    } finally {
      loading = false
    }
  }

  LaunchedEffect(groupId) { load() }

  Column(Modifier.fillMaxWidth()) {
    // 返回栏
    Row(
      modifier = Modifier
        .fillMaxWidth()
        .clickable(interactionSource = null, indication = null, onClick = onBack)
        .padding(vertical = 6.dp),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      Text("‹ 返回", style = PixelType.Body, color = PixelColors.GreenDeep)
    }
    Spacer(Modifier.height(6.dp))

    if (loading) {
      Text("加载中…", style = PixelType.Body, color = PixelColors.Ink3)
      Spacer(Modifier.height(24.dp))
      return@Column
    }
    if (error != null || detail == null) {
      Text("😿 ${error ?: "加载失败"}", style = PixelType.Body, color = PixelColors.RedDeep)
      Spacer(Modifier.height(8.dp))
      PixelSmallButton(text = "重试", onClick = { scope.launch { load() } }, filled = false)
      Spacer(Modifier.height(24.dp))
      return@Column
    }

    val d = detail!!
    val isOwner = d.myRole == "owner"

    // 组头
    PixelPanel(modifier = Modifier.fillMaxWidth()) {
      Column(Modifier.padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
          Text(d.emoji, style = PixelType.Huge)
          Spacer(Modifier.width(12.dp))
          Column(Modifier.weight(1f)) {
            Text(d.name, style = PixelType.Title, color = PixelColors.Ink)
            Text(
              text = "${d.memberCount} 人 · ${if (isOwner) "我是组长" else "我是成员"}${if (d.isPublic) " · 公开组" else " · 私密组"}",
              style = PixelType.Small,
              color = PixelColors.Ink2,
            )
          }
        }
        if (d.description.isNotBlank()) {
          Spacer(Modifier.height(8.dp))
          Text(d.description, style = PixelType.Small, color = PixelColors.Ink2)
        }
      }
    }

    Spacer(Modifier.height(12.dp))

    // 总贡献榜
    PixelSmallButton(
      text = "🏆 总贡献榜",
      onClick = { showGroupBoard = true },
      filled = false,
      modifier = Modifier.fillMaxWidth(),
    )

    Spacer(Modifier.height(12.dp))

    // 邀请码（组长）
    if (isOwner) {
      PixelPanel(modifier = Modifier.fillMaxWidth(), background = PixelColors.OrangeSoft, borderColor = PixelColors.OrangeDeep) {
        Column(Modifier.padding(14.dp)) {
          Text("邀请码", style = PixelType.Body, color = PixelColors.OrangeDeep)
          Spacer(Modifier.height(4.dp))
          Text("私密组成员靠邀请码加入，24 小时有效、可多人使用。", style = PixelType.Small, color = PixelColors.Ink2)
          Spacer(Modifier.height(8.dp))
          PixelSmallButton(text = "生成 / 查看邀请码", onClick = { showInvite = true }, filled = true)
        }
      }
      Spacer(Modifier.height(12.dp))
    } else {
      // 成员可凭邀请码加入其它小组
      PixelSmallButton(
        text = "🎟️ 用邀请码加入小组",
        onClick = { joinByCode = true },
        filled = false,
        modifier = Modifier.fillMaxWidth(),
      )
      Spacer(Modifier.height(12.dp))
    }

    // 成员
    SectionTitle(title = "成员", count = "${d.memberCount} 人")
    Spacer(Modifier.height(8.dp))
    PixelPanel(modifier = Modifier.fillMaxWidth()) {
      Column(Modifier.padding(16.dp)) {
        for (m in d.members) {
          Row(
            modifier = Modifier.fillMaxWidth().dashedDivider().padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
          ) {
            Text(m.avatar ?: "🙂", style = PixelType.Title)
            Spacer(Modifier.width(8.dp))
            Column(Modifier.weight(1f)) {
              Text(
                text = m.username + if (m.role == "owner") " 👑" else "",
                style = PixelType.Body,
                color = PixelColors.Ink,
              )
              Text(
                text = if (m.status == "active") "贡献 ${fmtMinutes(m.contribution)}" else "已退出",
                style = PixelType.Small,
                color = PixelColors.Ink2,
              )
            }
          }
        }
      }
    }

    // 待处理申请（组长）
    if (isOwner && d.applications.isNotEmpty()) {
      Spacer(Modifier.height(12.dp))
      SectionTitle(title = "待处理申请", count = "${d.applications.size} 条")
      Spacer(Modifier.height(8.dp))
      for (a in d.applications) {
        PixelPanel(modifier = Modifier.fillMaxWidth()) {
          Column(Modifier.padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
              Text(a.avatar ?: "🙂", style = PixelType.Title)
              Spacer(Modifier.width(8.dp))
              Text(a.username, style = PixelType.Body, color = PixelColors.Ink)
            }
            if (a.message.isNotBlank()) {
              Spacer(Modifier.height(4.dp))
              Text(a.message, style = PixelType.Small, color = PixelColors.Ink2)
            }
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
              PixelSmallButton(
                text = "拒绝",
                onClick = {
                  scope.launch {
                    val token = Session.token(context) ?: return@launch
                    try {
                      Api.rejectGroupApplication(token, a.id)
                      Toast.makeText(context, "已拒绝", Toast.LENGTH_SHORT).show()
                      load()
                    } catch (e: Exception) {
                      Toast.makeText(context, (e as? ApiException)?.message ?: "操作失败", Toast.LENGTH_SHORT).show()
                    }
                  }
                },
                filled = false,
                modifier = Modifier.weight(1f),
              )
              PixelSmallButton(
                text = "通过",
                onClick = {
                  scope.launch {
                    val token = Session.token(context) ?: return@launch
                    try {
                      Api.approveGroupApplication(token, a.id)
                      Toast.makeText(context, "已通过", Toast.LENGTH_SHORT).show()
                      load()
                    } catch (e: Exception) {
                      Toast.makeText(context, (e as? ApiException)?.message ?: "操作失败", Toast.LENGTH_SHORT).show()
                    }
                  }
                },
                filled = true,
                modifier = Modifier.weight(1f),
              )
            }
          }
        }
        Spacer(Modifier.height(12.dp))
      }
    }

    // 共同目标
    Spacer(Modifier.height(4.dp))
    SectionTitle(title = "共同目标", count = if (d.goals.isEmpty()) "" else "${d.goals.size} 个")
    Spacer(Modifier.height(8.dp))
    if (d.goals.isEmpty()) {
      EmptyHint(emoji = "🎯", title = "还没有共同目标", subtitle = "建一个，大家一起打卡")
    } else {
      for (g in d.goals) {
        GoalCard(
          goal = g,
          onContribute = { contributeTarget = g },
          onBoard = { showGoalBoard = g },
        )
        Spacer(Modifier.height(12.dp))
      }
    }
    PixelButton(
      text = "＋ 建共同目标",
      onClick = { showGoalCreate = true },
      modifier = Modifier.fillMaxWidth(),
    )

    Spacer(Modifier.height(16.dp))

    // 底部操作
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
      if (isOwner) {
        PixelSmallButton(
          text = "编辑小组",
          onClick = { showEdit = true },
          filled = false,
          modifier = Modifier.weight(1f),
        )
        PixelSmallButton(
          text = "解散小组",
          onClick = { confirmDissolve = true },
          filled = false,
          modifier = Modifier.weight(1f),
        )
      } else {
        PixelSmallButton(
          text = "退出小组",
          onClick = { confirmLeave = true },
          filled = false,
          modifier = Modifier.weight(1f),
        )
      }
    }

    Spacer(Modifier.height(24.dp))
  }

  // ---- 弹层 ----
  if (showGoalCreate && detail != null) {
    CreateGoalSheet(
      onDismiss = { showGoalCreate = false },
      onSave = { title, metricType, unit, targetValue, description ->
        scope.launch {
          val token = Session.token(context) ?: return@launch
          try {
            Api.createGroupGoal(
              token,
              groupId,
              me.footprint.app.net.GroupGoalCreatePayload(title, metricType, unit, targetValue, description),
            )
            showGoalCreate = false
            Toast.makeText(context, "目标已创建", Toast.LENGTH_SHORT).show()
            load()
          } catch (e: Exception) {
            Toast.makeText(context, (e as? ApiException)?.message ?: "创建失败", Toast.LENGTH_SHORT).show()
          }
        }
      },
    )
  }

  contributeTarget?.let { goal ->
    ContributeSheet(
      goal = goal,
      onDismiss = { contributeTarget = null },
      onSubmit = { amount ->
        scope.launch {
          val token = Session.token(context) ?: return@launch
          try {
            val payload = if (goal.metricType == "checkin_days") {
              me.footprint.app.net.GroupContributePayload(null, null, "")
            } else {
              me.footprint.app.net.GroupContributePayload(amount, null, "")
            }
            val r = Api.contributeGroupGoal(token, groupId, goal.id, payload)
            contributeTarget = null
            val extra = if (r.achieved) " 🎉 目标达成！" else ""
            Toast.makeText(context, "贡献已记录$extra", Toast.LENGTH_SHORT).show()
            load()
          } catch (e: Exception) {
            Toast.makeText(context, (e as? ApiException)?.message ?: "打卡失败", Toast.LENGTH_SHORT).show()
          }
        }
      },
    )
  }

  if (showGroupBoard) {
    LeaderboardSheet(
      title = "总贡献榜",
      unit = "折算分钟",
      rows = null,
      groupId = groupId,
      goalId = null,
      onDismiss = { showGroupBoard = false },
      fmtValue = ::fmtMinutes,
    )
  }

  showGoalBoard?.let { goal ->
    LeaderboardSheet(
      title = "贡献榜",
      unit = goal.unit,
      rows = null,
      groupId = groupId,
      goalId = goal.id,
      onDismiss = { showGoalBoard = null },
      fmtValue = { v -> fmtNum(v) + " " + goal.unit },
    )
  }

  if (showInvite) {
    InviteSheet(
      groupId = groupId,
      onDismiss = { showInvite = false },
    )
  }

  if (joinByCode) {
    JoinByCodeSheet(
      onDismiss = { joinByCode = false },
      onSubmit = { code ->
        scope.launch {
          val token = Session.token(context) ?: return@launch
          try {
            Api.joinGroup(token, code)
            joinByCode = false
            Toast.makeText(context, "已加入小组", Toast.LENGTH_SHORT).show()
            load()
            onChanged()
          } catch (e: Exception) {
            Toast.makeText(context, (e as? ApiException)?.message ?: "加入失败", Toast.LENGTH_SHORT).show()
          }
        }
      },
    )
  }

  if (confirmLeave) {
    PixelConfirmDialog(
      title = "退出小组？",
      message = "退出后不再参与这个小组的打卡，确定吗？",
      okLabel = "退出",
      cancelLabel = "再想想",
      onOk = {
        confirmLeave = false
        scope.launch {
          val token = Session.token(context) ?: return@launch
          try {
            Api.leaveGroup(token, groupId)
            Toast.makeText(context, "已退出小组", Toast.LENGTH_SHORT).show()
            onBack()
          } catch (e: Exception) {
            Toast.makeText(context, (e as? ApiException)?.message ?: "退出失败", Toast.LENGTH_SHORT).show()
          }
        }
      },
      onCancel = { confirmLeave = false },
    )
  }

  if (confirmDissolve) {
    PixelConfirmDialog(
      title = "解散小组？",
      message = "解散后小组不可恢复，历史贡献会保留，确定吗？",
      okLabel = "解散",
      cancelLabel = "再想想",
      onOk = {
        confirmDissolve = false
        scope.launch {
          val token = Session.token(context) ?: return@launch
          try {
            Api.dissolveGroup(token, groupId)
            Toast.makeText(context, "已解散小组", Toast.LENGTH_SHORT).show()
            onBack()
          } catch (e: Exception) {
            Toast.makeText(context, (e as? ApiException)?.message ?: "解散失败", Toast.LENGTH_SHORT).show()
          }
        }
      },
      onCancel = { confirmDissolve = false },
    )
  }

  if (showEdit && detail != null) {
    CreateGroupSheet(
      editing = detail,
      onDismiss = { showEdit = false },
      onSave = { name, emoji, description, isPublic ->
        scope.launch {
          val token = Session.token(context) ?: return@launch
          try {
            Api.updateGroup(
              token,
              groupId,
              me.footprint.app.net.GroupCreatePayload(name, emoji, description, isPublic),
            )
            showEdit = false
            Toast.makeText(context, "已保存", Toast.LENGTH_SHORT).show()
            load()
          } catch (e: Exception) {
            Toast.makeText(context, (e as? ApiException)?.message ?: "保存失败", Toast.LENGTH_SHORT).show()
          }
        }
      },
    )
  }
}

// ---------------------------------------------------------------------------
// 卡片与小组件
// ---------------------------------------------------------------------------

@Composable
private fun GroupHeader(onCreate: () -> Unit) {
  Row(
    modifier = Modifier.fillMaxWidth(),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.SpaceBetween,
  ) {
    Column {
      Text("🏕️ 小组", style = PixelType.Big, color = PixelColors.Ink)
      Text("和一群人朝同一个目标打卡", style = PixelType.Small, color = PixelColors.Ink3)
    }
  }
}

@Composable
private fun SectionTitle(title: String, count: String = "") {
  Row(
    modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
    horizontalArrangement = Arrangement.SpaceBetween,
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Row(verticalAlignment = Alignment.CenterVertically) {
      Box(modifier = Modifier.size(10.dp).background(PixelColors.Ink))
      Spacer(Modifier.width(8.dp))
      Text(title, style = PixelType.Title, color = PixelColors.Ink)
    }
    if (count.isNotBlank()) {
      Text(count, style = PixelType.Small, color = PixelColors.Ink2)
    }
  }
}

@Composable
private fun GroupCard(g: GroupBrief, onClick: () -> Unit) {
  PixelPanel(
    modifier = Modifier
      .fillMaxWidth()
      .clickable(interactionSource = null, indication = null, onClick = onClick),
  ) {
    Column(Modifier.padding(16.dp)) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text(g.emoji, style = PixelType.Big)
        Spacer(Modifier.width(8.dp))
        Column(Modifier.weight(1f)) {
          Text(g.name, style = PixelType.Title, color = PixelColors.Ink)
          Text(
            text = "${g.memberCount} 人 · ${if (g.myRole == "owner") "组长" else "成员"}",
            style = PixelType.Small,
            color = PixelColors.Ink2,
          )
        }
        Text("›", style = PixelType.Title, color = PixelColors.Ink3)
      }
      if (g.description.isNotBlank()) {
        Spacer(Modifier.height(6.dp))
        Text(g.description, style = PixelType.Small, color = PixelColors.Ink2)
      }
    }
  }
}

@Composable
private fun SearchCard(g: GroupBrief, onApply: () -> Unit) {
  PixelPanel(modifier = Modifier.fillMaxWidth()) {
    Column(Modifier.padding(16.dp)) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text(g.emoji, style = PixelType.Big)
        Spacer(Modifier.width(8.dp))
        Column(Modifier.weight(1f)) {
          Text(g.name, style = PixelType.Title, color = PixelColors.Ink)
          Text("${g.memberCount} 人", style = PixelType.Small, color = PixelColors.Ink2)
        }
      }
      if (g.description.isNotBlank()) {
        Spacer(Modifier.height(6.dp))
        Text(g.description, style = PixelType.Small, color = PixelColors.Ink2)
      }
      Spacer(Modifier.height(10.dp))
      PixelSmallButton(text = "申请加入", onClick = onApply, filled = true, modifier = Modifier.fillMaxWidth())
    }
  }
}

@Composable
private fun GoalCard(goal: GroupGoal, onContribute: () -> Unit, onBoard: () -> Unit) {
  val pct = (goal.ratio * 100).toInt().coerceIn(0, 100)
  PixelPanel(modifier = Modifier.fillMaxWidth()) {
    Column(Modifier.padding(16.dp)) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text(goal.emoji, style = PixelType.Big)
        Spacer(Modifier.width(8.dp))
        Column(Modifier.weight(1f)) {
          Text(goal.title, style = PixelType.Title, color = PixelColors.Ink)
          Text(
            text = "${metricLabel(goal.metricType)} · 目标 ${fmtNum(goal.targetValue)} ${goal.unit}",
            style = PixelType.Small,
            color = PixelColors.Ink2,
          )
        }
      }
      Spacer(Modifier.height(10.dp))
      Text(
        text = "📈 ${fmtNum(goal.progress)} / ${fmtNum(goal.targetValue)} ${goal.unit} · $pct%",
        style = PixelType.Small,
        color = PixelColors.GreenDeep,
      )
      Spacer(Modifier.height(6.dp))
      PixelBar(
        fraction = (goal.ratio).toFloat(),
        modifier = Modifier.fillMaxWidth(),
        color = if (goal.ratio >= 1.0) PixelColors.Green else PixelColors.Orange,
      )
      Spacer(Modifier.height(12.dp))
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        PixelSmallButton(
          text = "贡献榜",
          onClick = onBoard,
          filled = false,
          modifier = Modifier.weight(1f),
        )
        PixelSmallButton(
          text = "打卡",
          onClick = onContribute,
          filled = true,
          modifier = Modifier.weight(1f),
        )
      }
    }
  }
}

@Composable
private fun EmptyHint(emoji: String, title: String, subtitle: String) {
  Column(
    modifier = Modifier.fillMaxWidth().padding(vertical = 24.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
  ) {
    Text(emoji, style = PixelType.Huge)
    Spacer(Modifier.height(8.dp))
    Text(title, style = PixelType.Title, color = PixelColors.Ink)
    Spacer(Modifier.height(6.dp))
    Text(subtitle, style = PixelType.Small, color = PixelColors.Ink2, textAlign = TextAlign.Center)
  }
}

// ---------------------------------------------------------------------------
// 弹层
// ---------------------------------------------------------------------------

/** 建组 / 编辑小组弹层（editing=null 表示新建） */
@Composable
private fun CreateGroupSheet(
  editing: GroupDetail? = null,
  onDismiss: () -> Unit,
  onSave: (name: String, emoji: String, description: String, isPublic: Boolean) -> Unit,
) {
  val context = LocalContext.current
  var name by remember { mutableStateOf(editing?.name ?: "") }
  var emoji by remember { mutableStateOf(editing?.emoji ?: "🏕️") }
  var description by remember { mutableStateOf(editing?.description ?: "") }
  var isPublic by remember { mutableStateOf(editing?.isPublic ?: true) }

  val groupEmojis = listOf("🏕️", "📚", "🏃", "⏰", "🎯", "💪", "🎨", "🎮")

  Box(
    modifier = Modifier
      .fillMaxSize()
      .background(Color(0x993B2E22))
      .clickable(interactionSource = null, indication = null, onClick = onDismiss),
    contentAlignment = Alignment.Center,
  ) {
    PixelPanel(modifier = Modifier.fillMaxWidth(0.9f)) {
      Column(
        modifier = Modifier
          .padding(16.dp)
          .verticalScroll(rememberScrollState())
          .clickable(interactionSource = null, indication = null, onClick = {}),
      ) {
        Text(if (editing == null) "建小组" else "编辑小组", style = PixelType.Title, color = PixelColors.Ink)
        Spacer(Modifier.height(14.dp))

        Text("组名（1–40 字）", style = PixelType.Small, color = PixelColors.Ink2)
        Spacer(Modifier.height(6.dp))
        PixelTextField(
          value = name,
          onValueChange = { name = it.take(40) },
          placeholder = "比如：考研冲刺组",
          modifier = Modifier.fillMaxWidth(),
          maxLength = 40,
        )

        Spacer(Modifier.height(12.dp))

        Text("小组图标（emoji）", style = PixelType.Small, color = PixelColors.Ink2)
        Spacer(Modifier.height(6.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          for (e in groupEmojis) {
            val selected = emoji == e
            Box(
              modifier = Modifier
                .background(if (selected) PixelColors.GreenSoft else PixelColors.Card)
                .pixelBorder(2.dp, if (selected) PixelColors.GreenDeep else PixelColors.Outline)
                .clickable(interactionSource = null, indication = null, onClick = { emoji = e })
                .padding(6.dp),
            ) {
              Text(e, style = PixelType.Body)
            }
          }
        }

        Spacer(Modifier.height(12.dp))

        Text("一句话介绍（选填）", style = PixelType.Small, color = PixelColors.Ink2)
        Spacer(Modifier.height(6.dp))
        PixelTextField(
          value = description,
          onValueChange = { description = it.take(500) },
          placeholder = "这个小组要一起做什么",
          modifier = Modifier.fillMaxWidth(),
          maxLength = 500,
        )

        Spacer(Modifier.height(12.dp))

        // 公开/私密切换
        Row(
          modifier = Modifier.fillMaxWidth(),
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Text("公开（可被搜索申请）", style = PixelType.Body, color = PixelColors.Ink)
          Spacer(Modifier.weight(1f))
          Box(
            modifier = Modifier
              .background(if (isPublic) PixelColors.GreenSoft else PixelColors.Bg2)
              .pixelBorder(2.dp, PixelColors.Outline)
              .clickable(interactionSource = null, indication = null, onClick = { isPublic = !isPublic })
              .padding(horizontal = 14.dp, vertical = 8.dp),
          ) {
            Text(if (isPublic) "✓ 公开" else "私密", style = PixelType.Small, color = PixelColors.Ink)
          }
        }

        Spacer(Modifier.height(16.dp))

        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
          PixelSmallButton(text = "取消", onClick = onDismiss, filled = false, modifier = Modifier.weight(1f))
          PixelButton(
            text = if (editing == null) "创建" else "保存",
            onClick = {
              val n = name.trim()
              if (n.isEmpty()) {
                Toast.makeText(context, "组名不能为空", Toast.LENGTH_SHORT).show()
              } else {
                onSave(n, emoji.ifBlank { "🏕️" }, description.trim(), isPublic)
              }
            },
            modifier = Modifier.weight(1f),
          )
        }
      }
    }
  }
}

/** 建共同目标弹层 */
@Composable
private fun CreateGoalSheet(
  onDismiss: () -> Unit,
  onSave: (title: String, metricType: String, unit: String, targetValue: Double, description: String) -> Unit,
) {
  val context = LocalContext.current
  var title by remember { mutableStateOf("") }
  var metricType by remember { mutableStateOf("count") }
  var unit by remember { mutableStateOf("") }
  var targetText by remember { mutableStateOf("") }
  var description by remember { mutableStateOf("") }

  Box(
    modifier = Modifier
      .fillMaxSize()
      .background(Color(0x993B2E22))
      .clickable(interactionSource = null, indication = null, onClick = onDismiss),
    contentAlignment = Alignment.Center,
  ) {
    PixelPanel(modifier = Modifier.fillMaxWidth(0.9f)) {
      Column(
        modifier = Modifier
          .padding(16.dp)
          .verticalScroll(rememberScrollState())
          .clickable(interactionSource = null, indication = null, onClick = {}),
      ) {
        Text("建共同目标", style = PixelType.Title, color = PixelColors.Ink)
        Spacer(Modifier.height(14.dp))

        Text("目标标题（1–40 字）", style = PixelType.Small, color = PixelColors.Ink2)
        Spacer(Modifier.height(6.dp))
        PixelTextField(
          value = title,
          onValueChange = { title = it.take(40) },
          placeholder = "比如：一起跑步 30 公里",
          modifier = Modifier.fillMaxWidth(),
          maxLength = 40,
        )

        Spacer(Modifier.height(12.dp))

        Text("计量方式", style = PixelType.Small, color = PixelColors.Ink2)
        Spacer(Modifier.height(6.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          for ((value, label) in listOf("count" to "次数", "duration" to "时长", "checkin_days" to "天数")) {
            val selected = metricType == value
            Box(
              modifier = Modifier
                .weight(1f)
                .background(if (selected) PixelColors.GreenSoft else PixelColors.Card)
                .pixelBorder(2.dp, if (selected) PixelColors.GreenDeep else PixelColors.Outline)
                .clickable(interactionSource = null, indication = null, onClick = { metricType = value })
                .padding(vertical = 10.dp),
              contentAlignment = Alignment.Center,
            ) {
              Text(label, style = PixelType.Body, color = if (selected) PixelColors.GreenDeep else PixelColors.Ink2)
            }
          }
        }

        Spacer(Modifier.height(12.dp))

        Text("单位（展示用）", style = PixelType.Small, color = PixelColors.Ink2)
        Spacer(Modifier.height(6.dp))
        PixelTextField(
          value = unit,
          onValueChange = { unit = it.take(20) },
          placeholder = "次 / 分钟 / 天 / 公里…",
          modifier = Modifier.fillMaxWidth(),
          maxLength = 20,
        )

        Spacer(Modifier.height(12.dp))

        Text("目标值", style = PixelType.Small, color = PixelColors.Ink2)
        Spacer(Modifier.height(6.dp))
        PixelTextField(
          value = targetText,
          onValueChange = { targetText = it },
          placeholder = "比如 30",
          modifier = Modifier.fillMaxWidth(),
        )

        Spacer(Modifier.height(12.dp))

        Text("描述（选填）", style = PixelType.Small, color = PixelColors.Ink2)
        Spacer(Modifier.height(6.dp))
        PixelTextField(
          value = description,
          onValueChange = { description = it.take(500) },
          placeholder = "目标说明",
          modifier = Modifier.fillMaxWidth(),
          maxLength = 500,
        )

        Spacer(Modifier.height(16.dp))

        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
          PixelSmallButton(text = "取消", onClick = onDismiss, filled = false, modifier = Modifier.weight(1f))
          PixelButton(
            text = "创建",
            onClick = {
              val t = title.trim()
              val tv = targetText.trim().toDoubleOrNull()
              when {
                t.isEmpty() -> Toast.makeText(context, "标题不能为空", Toast.LENGTH_SHORT).show()
                tv == null || tv <= 0 -> Toast.makeText(context, "目标值必须是正数", Toast.LENGTH_SHORT).show()
                else -> {
                  val u = unit.trim().ifBlank {
                    when (metricType) {
                      "duration" -> "分钟"
                      "checkin_days" -> "天"
                      else -> "次"
                    }
                  }
                  onSave(t, metricType, u, tv, description.trim())
                }
              }
            },
            modifier = Modifier.weight(1f),
          )
        }
      }
    }
  }
}

/** 打卡贡献弹层 */
@Composable
private fun ContributeSheet(
  goal: GroupGoal,
  onDismiss: () -> Unit,
  onSubmit: (amount: Double?) -> Unit,
) {
  val context = LocalContext.current
  var amountText by remember { mutableStateOf("") }

  Box(
    modifier = Modifier
      .fillMaxSize()
      .background(Color(0x993B2E22))
      .clickable(interactionSource = null, indication = null, onClick = onDismiss),
    contentAlignment = Alignment.Center,
  ) {
    PixelPanel(modifier = Modifier.fillMaxWidth(0.9f)) {
      Column(
        modifier = Modifier
          .padding(16.dp)
          .verticalScroll(rememberScrollState())
          .clickable(interactionSource = null, indication = null, onClick = {}),
      ) {
        Text("打卡贡献", style = PixelType.Title, color = PixelColors.Ink)
        Spacer(Modifier.height(14.dp))

        if (goal.metricType == "checkin_days") {
          Text(
            text = "给「${goal.title}」打卡今天（+1 天）",
            style = PixelType.Body,
            color = PixelColors.Ink,
          )
        } else {
          Text("本次贡献量（${goal.unit}）", style = PixelType.Small, color = PixelColors.Ink2)
          Spacer(Modifier.height(6.dp))
          PixelTextField(
            value = amountText,
            onValueChange = { amountText = it },
            placeholder = "1",
            modifier = Modifier.fillMaxWidth(),
          )
          Spacer(Modifier.height(6.dp))
          Text(
            text = if (goal.metricType == "duration") "时长按分钟数填写，例如 30" else "打卡次数，可大于 1",
            style = PixelType.Small,
            color = PixelColors.Ink3,
          )
        }

        Spacer(Modifier.height(16.dp))

        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
          PixelSmallButton(text = "取消", onClick = onDismiss, filled = false, modifier = Modifier.weight(1f))
          PixelButton(
            text = "提交",
            onClick = {
              if (goal.metricType == "checkin_days") {
                onSubmit(null)
              } else {
                val v = amountText.trim().toDoubleOrNull()
                if (v == null || v <= 0) {
                  Toast.makeText(context, "贡献量必须是正数", Toast.LENGTH_SHORT).show()
                } else {
                  onSubmit(v)
                }
              }
            },
            modifier = Modifier.weight(1f),
          )
        }
      }
    }
  }
}

/** 排行榜弹层（组级 unit=折算分钟 / 单目标 unit=目标单位） */
@Composable
private fun LeaderboardSheet(
  title: String,
  unit: String,
  rows: List<GroupLeaderRow>?,
  groupId: Long,
  goalId: Long?,
  onDismiss: () -> Unit,
  fmtValue: (Double) -> String,
) {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  var data by remember { mutableStateOf<List<GroupLeaderRow>>(rows ?: emptyList()) }
  var loading by remember { mutableStateOf(rows == null) }

  LaunchedEffect(groupId, goalId) {
    if (rows != null) return@LaunchedEffect
    val token = Session.token(context) ?: return@LaunchedEffect
    try {
      data = if (goalId == null) {
        Api.groupLeaderboard(token, groupId).leaderboard
      } else {
        Api.goalLeaderboard(token, groupId, goalId)
      }
    } catch (e: Exception) {
      data = emptyList()
    } finally {
      loading = false
    }
  }

  Box(
    modifier = Modifier
      .fillMaxSize()
      .background(Color(0x993B2E22))
      .clickable(interactionSource = null, indication = null, onClick = onDismiss),
    contentAlignment = Alignment.Center,
  ) {
    PixelPanel(modifier = Modifier.fillMaxWidth(0.9f)) {
      Column(
        modifier = Modifier
          .padding(16.dp)
          .verticalScroll(rememberScrollState())
          .clickable(interactionSource = null, indication = null, onClick = {}),
      ) {
        Text(title, style = PixelType.Title, color = PixelColors.Ink)
        Spacer(Modifier.height(14.dp))

        if (loading) {
          Text("加载中…", style = PixelType.Body, color = PixelColors.Ink3)
        } else if (data.isEmpty()) {
          Text("还没有人贡献", style = PixelType.Small, color = PixelColors.Ink2)
        } else {
          for ((i, r) in data.withIndex()) {
            Row(
              modifier = Modifier.fillMaxWidth().dashedDivider().padding(vertical = 8.dp),
              verticalAlignment = Alignment.CenterVertically,
            ) {
              Text(r.avatar ?: "🙂", style = PixelType.Title)
              Spacer(Modifier.width(8.dp))
              Text("${i + 1}. ${r.username}", style = PixelType.Body, color = PixelColors.Ink, modifier = Modifier.weight(1f))
              Text(fmtValue(r.total), style = PixelType.Small, color = PixelColors.GreenDeep)
            }
          }
        }

        Spacer(Modifier.height(16.dp))
        PixelSmallButton(text = "关闭", onClick = onDismiss, filled = false, modifier = Modifier.fillMaxWidth())
      }
    }
  }
}

/** 邀请码弹层 */
@Composable
private fun InviteSheet(groupId: Long, onDismiss: () -> Unit) {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  var code by remember { mutableStateOf<String?>(null) }
  var expiresAt by remember { mutableStateOf<String?>(null) }
  var loading by remember { mutableStateOf(true) }

  LaunchedEffect(groupId) {
    val token = Session.token(context) ?: return@LaunchedEffect
    try {
      val r = Api.createGroupInvite(token, groupId)
      code = r.code
      expiresAt = r.expiresAt
    } catch (e: Exception) {
      code = null
    } finally {
      loading = false
    }
  }

  Box(
    modifier = Modifier
      .fillMaxSize()
      .background(Color(0x993B2E22))
      .clickable(interactionSource = null, indication = null, onClick = onDismiss),
    contentAlignment = Alignment.Center,
  ) {
    PixelPanel(modifier = Modifier.fillMaxWidth(0.9f)) {
      Column(
        modifier = Modifier
          .padding(16.dp)
          .clickable(interactionSource = null, indication = null, onClick = {}),
      ) {
        Text("小组邀请码", style = PixelType.Title, color = PixelColors.Ink)
        Spacer(Modifier.height(14.dp))
        if (loading) {
          Text("生成中…", style = PixelType.Body, color = PixelColors.Ink3)
        } else if (code == null) {
          Text("生成失败", style = PixelType.Body, color = PixelColors.RedDeep)
        } else {
          Text(
            text = code!!,
            style = PixelType.BigMono,
            color = PixelColors.GreenDeep,
            modifier = Modifier.fillMaxWidth(),
          )
          Spacer(Modifier.height(6.dp))
          Text("24 小时内有效，可多人使用", style = PixelType.Small, color = PixelColors.Ink2)
        }
        Spacer(Modifier.height(16.dp))
        PixelSmallButton(text = "关闭", onClick = onDismiss, filled = false, modifier = Modifier.fillMaxWidth())
      }
    }
  }
}

/** 邀请码加入弹层 */
@Composable
private fun JoinByCodeSheet(onDismiss: () -> Unit, onSubmit: (String) -> Unit) {
  val context = LocalContext.current
  var code by remember { mutableStateOf("") }

  Box(
    modifier = Modifier
      .fillMaxSize()
      .background(Color(0x993B2E22))
      .clickable(interactionSource = null, indication = null, onClick = onDismiss),
    contentAlignment = Alignment.Center,
  ) {
    PixelPanel(modifier = Modifier.fillMaxWidth(0.9f)) {
      Column(
        modifier = Modifier
          .padding(16.dp)
          .clickable(interactionSource = null, indication = null, onClick = {}),
      ) {
        Text("用邀请码加入小组", style = PixelType.Title, color = PixelColors.Ink)
        Spacer(Modifier.height(14.dp))
        PixelTextField(
          value = code,
          onValueChange = { code = it.uppercase() },
          placeholder = "输入 12 位邀请码",
          modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(16.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
          PixelSmallButton(text = "取消", onClick = onDismiss, filled = false, modifier = Modifier.weight(1f))
          PixelButton(
            text = "加入",
            onClick = {
              val c = code.trim()
              if (c.isEmpty()) {
                Toast.makeText(context, "请填邀请码", Toast.LENGTH_SHORT).show()
              } else {
                onSubmit(c)
              }
            },
            modifier = Modifier.weight(1f),
          )
        }
      }
    }
  }
}

/** 申请加入弹层 */
@Composable
private fun ApplySheet(group: GroupBrief, onDismiss: () -> Unit, onApply: (String) -> Unit) {
  var message by remember { mutableStateOf("") }

  Box(
    modifier = Modifier
      .fillMaxSize()
      .background(Color(0x993B2E22))
      .clickable(interactionSource = null, indication = null, onClick = onDismiss),
    contentAlignment = Alignment.Center,
  ) {
    PixelPanel(modifier = Modifier.fillMaxWidth(0.9f)) {
      Column(
        modifier = Modifier
          .padding(16.dp)
          .verticalScroll(rememberScrollState())
          .clickable(interactionSource = null, indication = null, onClick = {}),
      ) {
        Text("申请加入「${group.name}」", style = PixelType.Title, color = PixelColors.Ink)
        Spacer(Modifier.height(14.dp))
        Text("申请附言（选填，最多 200 字）", style = PixelType.Small, color = PixelColors.Ink2)
        Spacer(Modifier.height(6.dp))
        PixelTextField(
          value = message,
          onValueChange = { message = it.take(200) },
          placeholder = "简单介绍一下自己",
          modifier = Modifier.fillMaxWidth(),
          maxLength = 200,
        )
        Spacer(Modifier.height(16.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
          PixelSmallButton(text = "取消", onClick = onDismiss, filled = false, modifier = Modifier.weight(1f))
          PixelButton(
            text = "提交申请",
            onClick = { onApply(message.trim()) },
            modifier = Modifier.weight(1f),
          )
        }
      }
    }
  }
}

/** 游客态 */
@Composable
private fun GroupsGuest(vm: AppViewModel) {
  Screen {
    Column(
      modifier = Modifier
        .fillMaxWidth()
        .verticalScroll(rememberScrollState()),
    ) {
      GroupHeader(onCreate = { vm.showAuth("login") })
      Spacer(Modifier.height(12.dp))
      EmptyHint(emoji = "🏕️", title = "登录后才能加入小组", subtitle = "和一群人朝同一个目标打卡，看小组整体进度")
      Spacer(Modifier.height(8.dp))
      PixelButton(
        text = "登录 / 注册",
        onClick = { vm.showAuth("login") },
        modifier = Modifier.align(Alignment.CenterHorizontally),
      )
      Spacer(Modifier.height(24.dp))
    }
  }
}