package me.footprint.app.ui

import android.content.Context
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import me.footprint.app.net.*
import me.footprint.app.ui.theme.PixelColors
import me.footprint.app.ui.theme.PixelType
import java.io.ByteArrayOutputStream
import java.util.UUID

private data class CampusPhoto(
    val uri: Uri, val key: String = UUID.randomUUID().toString(), val id: Long? = null,
)

private suspend fun uploadCampusPhoto(context: Context, token: String, photo: CampusPhoto): Long =
    withContext(Dispatchers.IO) {
        val resolver = context.contentResolver
        val ext = when (resolver.getType(photo.uri)) {
            "image/png" -> "png"
            "image/jpeg" -> "jpg"
            "image/webp" -> "webp"
            "image/gif" -> "gif"
            else -> error("请选择 JPG、PNG、WebP 或 GIF 图片")
        }
        val bytes = ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        val stream = resolver.openInputStream(photo.uri) ?: error("无法打开图片")
        stream.use {
            while (true) {
                val n = it.read(buffer)
                if (n < 0) break
                require(bytes.size() + n <= 10 * 1024 * 1024) { "每张图片不能超过 10 MB" }
                bytes.write(buffer, 0, n)
            }
        }
        require(bytes.size() > 0) { "图片为空" }
        Api.uploadEvidence(token, bytes.toByteArray(), ext, photo.key).id.also {
            check(it > 0) { "图片回执不完整，请重试" }
        }
    }

@Composable
internal fun CampusScreen(token: String, generation: Long, back: () -> Unit) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var activities by remember { mutableStateOf(emptyList<CampusActivity>()) }
    var ledger by remember { mutableStateOf<CampusLedger?>(null) }
    var gifts by remember { mutableStateOf(emptyList<CampusGift>()) }
    var orders by remember { mutableStateOf(emptyList<CampusOrder>()) }
    var busy by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf("") }
    var tab by remember { mutableIntStateOf(0) }
    var editing by remember { mutableStateOf<Long?>(null) }
    var note by remember { mutableStateOf("") }
    val photos = remember { mutableStateListOf<CampusPhoto>() }
    fun current() = generation == Session.generation && Session.token(context) == token
    fun clearDraft() { editing = null; note = ""; photos.clear() }
    fun runAction(action: suspend () -> Unit) {
        if (busy || !current()) return
        busy = true
        notice = ""
        scope.launch {
            try {
                action()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (current()) notice = e.message ?: "操作失败，请刷新后重试"
            } finally {
                busy = false
            }
        }
    }
    suspend fun reload() {
        when (tab) {
            0 -> {
                val rows = Api.campusActivities(token)
                if (!current()) return
                activities = rows
                if (editing != null && rows.none { it.id == editing && it.canSubmit }) clearDraft()
            }
            1 -> ledger = Api.campusLedger(token)
            2 -> {
                gifts = Api.campusGifts(token)
                if (current()) orders = Api.campusOrders(token)
            }
        }
    }
    fun upload(photo: CampusPhoto) = runAction {
        val uploaded = uploadCampusPhoto(context, token, photo)
        val index = photos.indexOf(photo)
        if (current() && index >= 0) photos[index] = photo.copy(id = uploaded)
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null && current() && editing != null && !busy) {
            val photo = CampusPhoto(uri)
            photos.add(photo)
            upload(photo)
        }
    }
    BackHandler { if (editing == null) back() else if (!busy) clearDraft() }
    LaunchedEffect(tab) { runAction { reload() } }
    Screen {
        Column(Modifier.fillMaxSize().imePadding(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                PixelSmallButton("返回", onClick = back, filled = false)
                Text("学院活动", style = PixelType.Title, color = PixelColors.Ink)
                PixelSmallButton("刷新", onClick = { runAction { reload() } }, enabled = !busy)
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                listOf("活动", "校园积分", "礼品").forEachIndexed { i, name ->
                    PixelSmallButton(name, onClick = { tab = i }, filled = tab == i, enabled = !busy)
                }
            }
            if (busy || notice.isNotEmpty()) Text(if (busy) "处理中…" else notice, style = PixelType.Body, color = PixelColors.Ink)
            key(tab) {
                LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(12.dp),
                    contentPadding = PaddingValues(bottom = 24.dp)) {
                    when (tab) {
                        0 -> {
                            item { CampusLine("日程完成不计分。这里提交打卡，审核通过后计入校园积分。") }
                            if (activities.isEmpty() && !busy && notice.isEmpty()) item { CampusLine("暂无进行中的活动") }
                            items(activities, key = { it.id }) { a ->
                                val checkin = a.myCheckin
                                PixelPanel(Modifier.fillMaxWidth()) {
                                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                        Text(a.title, style = PixelType.Title, color = PixelColors.Ink)
                                        CampusLine("奖励 ${a.pointsReward} 分 · ${a.memberCount} 人参加")
                                        if (a.startDate != null || a.endDate != null) CampusLine("${a.startDate ?: "不限"} 至 ${a.endDate ?: "不限"}")
                                        a.description?.takeIf { it.isNotBlank() }?.let { CampusLine(it) }
                                        when (checkin?.status) {
                                            "pending" -> CampusLine("已提交 · 等待审核")
                                            "approved" -> CampusLine("审核已通过 · 入账请查看校园积分")
                                            "rejected" -> CampusLine("已驳回 · " + (checkin.reason ?: "请补充证据"))
                                        }
                                        if (!a.joined && a.status == "active") {
                                            PixelButton("参加活动", enabled = !busy, onClick = { runAction {
                                                Api.joinActivity(token, a.id)
                                                activities = activities.map { if (it.id == a.id) it.copy(joined = true) else it }
                                                if (current()) reload()
                                            } })
                                        } else if (a.canSubmit && editing != a.id) {
                                            PixelButton(if (checkin == null) "去打卡" else "重新提交",
                                                enabled = !busy && editing == null, onClick = { editing = a.id })
                                        } else if (editing == a.id && a.canSubmit) {
                                            PixelTextField(note, { if (!busy) note = it }, "填写说明或添加图片",
                                                maxLength = 500, singleLine = false)
                                            photos.forEachIndexed { i, p ->
                                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                                    CampusLine("图片 ${i + 1}" + if (p.id != null) " 已上传" else " 未就绪")
                                                    if (p.id == null) PixelSmallButton("重试", { upload(p) }, enabled = !busy)
                                                    PixelSmallButton("移除", { photos.remove(p) }, enabled = !busy, filled = false)
                                                }
                                            }
                                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                                PixelSmallButton("添加图片", { picker.launch("image/*") }, enabled = !busy)
                                                PixelSmallButton("取消", { clearDraft() }, enabled = !busy, filled = false)
                                            }
                                            val ready = photos.all { it.id != null } && (note.isNotBlank() || photos.isNotEmpty())
                                            PixelButton("提交打卡", enabled = ready && !busy, onClick = { runAction {
                                                val evidence = CampusEvidence(note.trim(), photos.map { requireNotNull(it.id) })
                                                try {
                                                    Api.submitActivity(token, a.id, evidence)
                                                } catch (e: ApiException) {
                                                    if (e.code == 409 && current()) reload()
                                                    throw e
                                                }
                                                if (current()) {
                                                    clearDraft()
                                                    activities = activities.filterNot { it.id == a.id }
                                                    reload()
                                                    notice = "已提交，等待审核"
                                                }
                                            } })
                                        }
                                    }
                                }
                            }
                        }
                        1 -> ledger?.let { account ->
                            item { CampusLine("校园积分余额 ${account.balance} 分 · 与个人积分分开计算") }
                            if (account.records.isEmpty()) item { CampusLine("暂无积分记录") }
                            items(account.records, key = { it.id }) { row ->
                                CampusLine("${row.createdAt.take(10)}  ${if (row.delta > 0) "+" else ""}${row.delta} 分  ${row.note.orEmpty()}")
                            }
                        }
                        2 -> {
                            item { CampusLine("礼品目录 · 当前仅供查看") }
                            items(gifts) { g -> CampusLine("${g.title} · ${g.pointsCost} 分 · 库存 ${g.stock ?: "不限"}") }
                            item { CampusLine(if (orders.isEmpty()) "暂无兑换记录" else "我的兑换记录") }
                            items(orders) { r ->
                                CampusLine("${r.appliedAt.take(10)}  ${r.giftTitle ?: "礼品"} · ${r.pointsCharged} 分 · " +
                                    when (r.status) { "fulfilled" -> "已领取"; "applied" -> "待领取"; else -> r.status })
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CampusLine(text: String) {
    Text(text, style = PixelType.Body, color = PixelColors.Ink)
}
