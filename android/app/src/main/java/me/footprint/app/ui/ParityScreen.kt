package me.footprint.app.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import me.footprint.app.net.*
import me.footprint.app.ui.theme.PixelColors
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private val SHANGHAI_ZONE: ZoneId = ZoneId.of("Asia/Shanghai")
private val SHANGHAI_DATE_TIME: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")

private fun localDay() = LocalDate.now(SHANGHAI_ZONE).toString()
private fun clockMinute(n: Int) = "%02d:%02d".format(n / 60, n % 60)

internal fun formatShanghaiTime(iso: String): String =
    runCatching { Instant.parse(iso).atZone(SHANGHAI_ZONE).format(SHANGHAI_DATE_TIME) }
        .getOrElse { iso }

internal fun harvestReturnStateText(historyState: String?): String = when (historyState) {
    "completed" -> "已完成"
    "rescheduled" -> "已重新安排"
    "abandoned" -> "已放弃"
    "archived" -> "已归档"
    else -> "已退回"
}

/** 与手机版 Web public/js/harvest.js nextSlot 一致：过去日期返回 null；今天从 max(07:00, ceil15(now)) 起找空档，未来从 07:00 起。 */
internal fun findNextHarvestSlot(
    date: String,
    minutes: Int,
    busyRanges: List<Pair<Int, Int>>,
    now: Instant = Instant.now(),
): Int? {
    if (date.isBlank() || minutes < 15) return null
    val targetDate = runCatching { LocalDate.parse(date) }.getOrNull() ?: return null
    val shanghaiNow = now.atZone(SHANGHAI_ZONE)
    val today = shanghaiNow.toLocalDate()
    if (targetDate.isBefore(today)) return null
    val nowMin = shanghaiNow.hour * 60 + shanghaiNow.minute
    var cursor = if (targetDate == today) maxOf(7 * 60, ((nowMin + 14) / 15) * 15) else 7 * 60
    while (cursor + minutes <= 1440) {
        if (busyRanges.none { (s, e) -> cursor < e && s < cursor + minutes }) return cursor
        cursor += 15
    }
    return null
}

/** 与手机版 Web public/js/harvest.js 一致：remainingMinutes (>0) 优先，否则回退 durationMin；不把 1..14 强行抬到 15。 */
internal fun resolveHarvestQuickPlaceDuration(item: HarvestItemDto): Int =
    item.remainingMinutes.takeIf { it > 0 } ?: item.durationMin

internal data class ReturnedHarvestCard(
    val item: HarvestItemDto,
    val inPool: Boolean,
    val historyState: String,
    val stateText: String,
    val canQuickPlace: Boolean,
    val blockedReason: String? = null,
    val nextStartMin: Int? = null,
    val nextSlotText: String = "",
)

internal data class ParitySessionKey(
    val loggedIn: Boolean,
    val generation: Long,
    val token: String?,
) {
    val activeToken: String? get() = if (loggedIn) token?.takeIf { it.isNotBlank() } else null
    val isAuthenticated: Boolean get() = activeToken != null
}

internal interface ParityGateway {
    suspend fun getSchedule(token: String, date: String): ScheduleResponse
    suspend fun getHarvest(token: String, date: String): HarvestResponse
    suspend fun completeSchedule(token: String, block: ScheduleBlockDto): HarvestReceipt
    suspend fun completeHarvest(token: String, blockId: Long, revision: Int, mode: String = "segment"): HarvestReceipt
    suspend fun returnHarvest(token: String, blockId: Long, revision: Int): HarvestReceipt
    suspend fun undoSchedule(token: String, receipt: Long)
    suspend fun saveSchedule(token: String, payload: SchedulePayload, id: Long?)
    suspend fun removeSchedule(token: String, block: ScheduleBlockDto)
    suspend fun getPersonalTodos(token: String): PersonalTodos
    suspend fun savePersonalTodo(token: String, payload: PersonalTodoPayload, id: Long?)
    suspend fun togglePersonalTodo(token: String, todo: PersonalTodo)
    suspend fun removePersonalTodo(token: String, id: Long)
    suspend fun getJourney(token: String): JourneyResponse
    suspend fun getScheduleReminders(token: String): ScheduleReminders
    suspend fun enableScheduleReminders(token: String, enabled: Boolean): ScheduleReminders
    suspend fun changeScheduleReminder(token: String, reminder: ScheduleReminder, minutes: Int?): ScheduleReminders
}

private object ApiParityGateway : ParityGateway {
    override suspend fun getSchedule(token: String, date: String) = Api.getSchedule(token, date)
    override suspend fun getHarvest(token: String, date: String) = Api.getHarvest(token, date)
    override suspend fun completeSchedule(token: String, block: ScheduleBlockDto) = Api.completeSchedule(token, block)
    override suspend fun completeHarvest(token: String, blockId: Long, revision: Int, mode: String) =
        Api.completeHarvest(token, blockId, revision, mode)
    override suspend fun returnHarvest(token: String, blockId: Long, revision: Int) =
        Api.returnHarvest(token, blockId, revision)
    override suspend fun undoSchedule(token: String, receipt: Long) = Api.undoSchedule(token, receipt)
    override suspend fun saveSchedule(token: String, payload: SchedulePayload, id: Long?) = Api.saveSchedule(token, payload, id)
    override suspend fun removeSchedule(token: String, block: ScheduleBlockDto) = Api.removeSchedule(token, block)
    override suspend fun getPersonalTodos(token: String) = Api.getPersonalTodos(token)
    override suspend fun savePersonalTodo(token: String, payload: PersonalTodoPayload, id: Long?) = Api.savePersonalTodo(token, payload, id)
    override suspend fun togglePersonalTodo(token: String, todo: PersonalTodo) = Api.togglePersonalTodo(token, todo)
    override suspend fun removePersonalTodo(token: String, id: Long) = Api.removePersonalTodo(token, id)
    override suspend fun getJourney(token: String) = Api.getJourney(token)
    override suspend fun getScheduleReminders(token: String) = Api.getScheduleReminders(token)
    override suspend fun enableScheduleReminders(token: String, enabled: Boolean) = Api.enableScheduleReminders(token, enabled)
    override suspend fun changeScheduleReminder(token: String, reminder: ScheduleReminder, minutes: Int?) =
        Api.changeScheduleReminder(token, reminder, minutes)
}

internal data class CompletionReceipt(val token: Long, val revision: Int, val date: String)

private fun HarvestReceipt.validToken(): Long {
    check(undoToken > 0) { "服务端未返回有效撤销回执，请刷新日程" }
    return undoToken
}

internal class ParitySessionController(
    initialSession: ParitySessionKey = ParitySessionKey(loggedIn = false, generation = 0L, token = null),
    private val gateway: ParityGateway = ApiParityGateway,
    private val onUnauthorized: () -> Unit = {},
    private val todayProvider: () -> String = ::localDay,
    private val nowProvider: () -> Instant = Instant::now,
) {
    var sessionKey by mutableStateOf(initialSession)
        private set
    var date by mutableStateOf(todayProvider())
    var schedule by mutableStateOf(ScheduleResponse())
    var harvest by mutableStateOf(HarvestResponse())
    var todos by mutableStateOf(emptyList<PersonalTodo>())
    var journey by mutableStateOf<JourneyResponse?>(null)
    var reminders by mutableStateOf(ScheduleReminders())
    val receipts = mutableStateMapOf<Long, CompletionReceipt>()
    private var loadVersion = 0L
    var lastUndoToken by mutableStateOf<Long?>(null)
    var loading by mutableStateOf(false)
    var busy by mutableStateOf(false)
    var error by mutableStateOf<String?>(null)
    var blockEditor by mutableStateOf<ScheduleBlockDto?>(null)
    var todoEditor by mutableStateOf<PersonalTodo?>(null)
    var deleteBlock by mutableStateOf<ScheduleBlockDto?>(null)
    var deleteTodo by mutableStateOf<PersonalTodo?>(null)
    var wholeConfirmItem by mutableStateOf<HarvestItemDto?>(null)

    val isAuthenticated: Boolean get() = sessionKey.isAuthenticated

    val visibleYesterdayPending: List<HarvestItemDto>
        get() = if (harvest.isToday) harvest.yesterdayPending else emptyList()

    val harvestItemById: Map<Long, HarvestItemDto>
        get() = (harvest.pending + harvest.others + harvest.done).associateBy { it.id }

    private fun activeBusyRanges(targetDate: String): List<Pair<Int, Int>> {
        val seen = LinkedHashSet<Long>()
        val ranges = mutableListOf<Pair<Int, Int>>()
        (harvest.pending + harvest.others + harvest.done)
            .filter { it.date.isBlank() || it.date == targetDate }
            .forEach {
                seen.add(it.id)
                ranges += it.startMin to (it.startMin + it.durationMin)
            }
        schedule.blocks
            .filter { (it.blockDate.isBlank() || it.blockDate == targetDate) && it.id !in seen }
            .forEach { ranges += it.startMin to (it.startMin + it.durationMin) }
        return ranges
    }

    val returnedCards: List<ReturnedHarvestCard>
        get() {
            val targetDate = harvest.date.ifBlank { date }
            val busyRanges = activeBusyRanges(targetDate)
            val now = nowProvider()
            fun build(item: HarvestItemDto, inPool: Boolean): ReturnedHarvestCard {
                val state = item.historyState?.takeIf { it.isNotBlank() }
                    ?: if (item.rescheduled) "rescheduled" else "returned"
                val blocked = inPool && item.rescheduled
                val canQuick = inPool && !item.rescheduled
                val dur = resolveHarvestQuickPlaceDuration(item)
                val startMin = if (canQuick) findNextHarvestSlot(targetDate, dur, busyRanges, now) else null
                return ReturnedHarvestCard(
                    item = item,
                    inPool = inPool,
                    historyState = state,
                    stateText = harvestReturnStateText(state),
                    canQuickPlace = canQuick,
                    blockedReason = if (blocked) "该来源已有新安排" else null,
                    nextStartMin = startMin,
                    nextSlotText = startMin?.let(::clockMinute).orEmpty(),
                )
            }
            return harvest.returnedInPool.map { build(it, true) } +
                harvest.returnedHistory.map { build(it, false) }
        }

    /** 同步会话状态；登录、登出或切换账号时立即清空上一个会话的数据、回执、报错与弹层。 */
    fun syncSession(next: ParitySessionKey): Boolean {
        if (next == sessionKey) return false
        sessionKey = next
        resetSessionData()
        return true
    }

    private fun resetSessionData() {
        date = todayProvider()
        schedule = ScheduleResponse()
        harvest = HarvestResponse()
        todos = emptyList()
        journey = null
        reminders = ScheduleReminders()
        receipts.clear()
        lastUndoToken = null
        loading = false
        busy = false
        error = null
        closeEditors()
    }

    fun closeEditors() {
        blockEditor = null
        todoEditor = null
        deleteBlock = null
        deleteTodo = null
        wholeConfirmItem = null
    }

    suspend fun load(mode: String) {
        val reqKey = sessionKey
        val token = reqKey.activeToken ?: return
        val version = ++loadVersion
        val requestedDate = date
        fun current() = sessionKey == reqKey && version == loadVersion && date == requestedDate
        loading = true
        try {
            when (mode) {
                "schedule" -> {
                    val normalizedDate = LocalDate.parse(requestedDate).toString()
                    val data = gateway.getSchedule(token, normalizedDate)
                    if (!current()) return
                    val harvestData = gateway.getHarvest(token, normalizedDate)
                    if (!current()) return
                    // 只核对所查日期。切到别的日期不能丢掉原日的完成回执。
                    val blocks = data.blocks.associateBy { it.id }
                    receipts.toMap().forEach { (id, receipt) ->
                        val block = blocks[id]
                        if (receipt.date == normalizedDate &&
                            (block == null || !block.done || receipt.revision != block.revision)
                        ) forgetReceipt(receipt.token)
                    }
                    schedule = data
                    harvest = harvestData
                }
                "todos" -> {
                    val data = gateway.getPersonalTodos(token).todos
                    if (!current()) return
                    todos = data
                }
                "journey" -> {
                    val data = gateway.getJourney(token)
                    if (!current()) return
                    journey = data
                }
                "reminders" -> {
                    val data = gateway.getScheduleReminders(token)
                    if (!current()) return
                    reminders = data
                }
            }
            if (current()) error = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (!current()) return
            error = e.message ?: "加载失败"
            if (e is ApiException && e.code == 401) onUnauthorized()
        } finally {
            if (sessionKey == reqKey && version == loadVersion) loading = false
        }
    }

    suspend fun mutate(mode: String, action: suspend (String) -> Unit) {
        mutate(mode = mode, action = action, onSuccess = {})
    }

    suspend fun <T> mutate(
        mode: String,
        action: suspend (String) -> T,
        onConflict: () -> Unit = {},
        onSuccess: (T) -> Unit,
    ) {
        val reqKey = sessionKey
        val token = reqKey.activeToken ?: return
        if (busy) return
        busy = true
        loadVersion++
        loading = false
        try {
            val result = action(token)
            if (sessionKey != reqKey) return
            onSuccess(result)
            if (sessionKey == reqKey) load(mode)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (sessionKey != reqKey) return
            if (mode == "schedule" && e is ApiException && e.code == 409) {
                onConflict()
                load(mode)
                if (sessionKey != reqKey || error != null) return
            }
            error = e.message ?: "操作失败"
            if (e is ApiException && e.code == 401) onUnauthorized()
        } finally {
            if (sessionKey == reqKey) busy = false
        }
    }

    private fun forgetReceipt(token: Long) {
        if (lastUndoToken == token) lastUndoToken = null
        receipts.entries.removeAll { it.value.token == token }
    }

    private suspend fun undo(receipt: Long) {
        mutate(
            mode = "schedule",
            action = { token -> gateway.undoSchedule(token, receipt) },
            onConflict = { forgetReceipt(receipt) },
            onSuccess = { forgetReceipt(receipt) },
        )
    }

    fun canUndo(block: ScheduleBlockDto) = block.done && receipts[block.id]?.revision == block.revision

    suspend fun completeOrUndo(block: ScheduleBlockDto) {
        if (busy || !isAuthenticated) return
        if (block.done) {
            if (!canUndo(block)) {
                error = "本次会话没有该完成回执，无法撤销"
                return
            }
            undo(receipts.getValue(block.id).token)
        } else {
            mutate(
                mode = "schedule",
                action = { token -> gateway.completeSchedule(token, block).validToken() },
                onSuccess = { receipt ->
                    receipts[block.id] = CompletionReceipt(receipt, block.revision + 1, block.blockDate)
                    lastUndoToken = receipt
                },
            )
        }
    }

    suspend fun completeHarvestItem(item: HarvestItemDto, mode: String = "segment") {
        val safeMode = if (mode == "whole" && item.wholeAllowed) "whole" else "segment"
        mutate(
            mode = "schedule",
            action = { token -> gateway.completeHarvest(token, item.id, item.revision, safeMode).validToken() },
            onSuccess = { receipt ->
                receipts[item.id] = CompletionReceipt(receipt, item.revision + 1, item.date)
                lastUndoToken = receipt
            },
        )
    }

    suspend fun returnHarvestItem(item: HarvestItemDto) {
        if (!isAuthenticated || busy) return
        if (!item.canReturn) {
            error = "独立日程不可退回手牌，请改时或完成本块"
            return
        }
        mutate(
            mode = "schedule",
            action = { token -> gateway.returnHarvest(token, item.id, item.revision).validToken() },
            onSuccess = { receipt -> lastUndoToken = receipt },
        )
    }

    suspend fun undoLastAction() {
        val receipt = lastUndoToken ?: return
        undo(receipt)
    }

    suspend fun quickPlace(card: ReturnedHarvestCard) {
        if (!isAuthenticated || busy) return
        if (!card.inPool) return
        val fresh = harvest.returnedInPool.firstOrNull { it.id == card.item.id } ?: card.item
        if (card.item.rescheduled || fresh.rescheduled) {
            error = "该来源已有新安排"
            return
        }
        val sourceId = fresh.sourceId
        if (sourceId == null) {
            error = "该来源无法快捷排入"
            return
        }
        val targetDate = harvest.date.ifBlank { date }
        val dur = resolveHarvestQuickPlaceDuration(fresh)
        val startMin = findNextHarvestSlot(targetDate, dur, activeBusyRanges(targetDate), nowProvider())
        if (startMin == null) {
            error = "当天没有足够空档"
            return
        }
        mutate("schedule") { token ->
            gateway.saveSchedule(
                token,
                SchedulePayload(
                    title = fresh.title.ifBlank { "待排" },
                    block_date = targetDate,
                    start_min = startMin,
                    duration_min = dur,
                    source_type = fresh.sourceType,
                    source_id = sourceId,
                ),
                id = null,
            )
        }
    }
}

/** Existing session transport and backend contracts; no points calculated on device. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ParityScreen(mode: String, vm: AppViewModel) {
    val context = LocalContext.current
    val loggedIn by vm.loggedIn.collectAsStateWithLifecycle()
    val sessionGeneration by vm.sessionGeneration.collectAsStateWithLifecycle()
    val token = remember(loggedIn, sessionGeneration) {
        if (loggedIn) Session.token(context) else null
    }
    val sessionKey = remember(loggedIn, sessionGeneration, token) {
        ParitySessionKey(loggedIn = loggedIn, generation = sessionGeneration, token = token)
    }

    if (!sessionKey.isAuthenticated) {
        Column(Modifier.padding(16.dp)) {
            Text("登录后查看个人内容")
            Button(onClick = { vm.showAuth("login") }) { Text("登录") }
        }
        return
    }

    if (mode == "schedule" && vm.schedule.sessionKey != sessionKey) return
    key(sessionKey, mode) {
        val scope = rememberCoroutineScope()
        val controller = if (mode == "schedule") vm.schedule else remember {
            ParitySessionController(
                initialSession = sessionKey,
                gateway = ApiParityGateway,
                onUnauthorized = vm::logout,
            )
        }
        DisposableEffect(controller) {
            onDispose { if (controller.sessionKey == sessionKey) controller.closeEditors() }
        }

        fun runSchedule(action: suspend ParitySessionController.() -> Unit) = vm.runSchedule(sessionKey, action)

        fun runMutate(action: suspend (String) -> Unit) {
            scope.launch { controller.mutate(mode, action) }
        }

        fun <T> runMutate(action: suspend (String) -> T, onSuccess: (T) -> Unit) {
            scope.launch { controller.mutate(mode, action, onSuccess = onSuccess) }
        }

        LaunchedEffect(mode, controller.date) { controller.load(mode) }

        Column(
            Modifier.fillMaxSize().background(PixelColors.Bg).verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(
                when (mode) {
                    "schedule" -> "日程与果园"
                    "todos" -> "自由委托与大目标待办"
                    "journey" -> "成就历程"
                    else -> "站内提醒"
                },
                style = MaterialTheme.typography.titleLarge,
            )
            Button(onClick = { scope.launch { controller.load(mode) } }, enabled = !controller.loading && !controller.busy) {
                Text("刷新")
            }
            if (controller.loading) Text("加载中…")
            controller.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            if (controller.busy) Text("正在保存…")
            when (mode) {
                "schedule" -> {
                    val harvestStats = controller.harvest.stats
                    val doneCount = if (controller.harvest.date.isNotBlank()) harvestStats.done else controller.schedule.blocks.count { it.done }
                    val totalCount = if (controller.harvest.date.isNotBlank()) harvestStats.total else controller.schedule.blocks.size
                    val harvestById = controller.harvestItemById
                    val yesterdayPending = controller.visibleYesterdayPending
                    val returnedCards = controller.returnedCards
                    Row {
                        TextButton(onClick = { controller.date = LocalDate.parse(controller.date).minusDays(1).toString() }) { Text("前一天") }
                        Text(controller.date, Modifier.padding(12.dp))
                        TextButton(onClick = { controller.date = LocalDate.parse(controller.date).plusDays(1).toString() }) { Text("后一天") }
                    }
                    Text("果园：已完成 $doneCount / $totalCount · ${harvestStats.pending} 项待处理")
                    Text("双击同一块完成，再次双击撤销本次会话完成。日程完成不产生积分。")
                    Row {
                        Button(onClick = { controller.blockEditor = ScheduleBlockDto(0, blockDate = controller.date, startMin = 540) }) { Text("新增日程") }
                        if (controller.lastUndoToken != null) {
                            Spacer(Modifier.width(8.dp))
                            TextButton(
                                onClick = { runSchedule { undoLastAction() } },
                                enabled = !controller.busy,
                            ) { Text("撤销上一步") }
                        }
                    }
                    controller.schedule.blocks.forEach { b ->
                        val harvestItem = harvestById[b.id]
                        Card(Modifier.fillMaxWidth().combinedClickable(onClick = {}, onDoubleClick = { runSchedule { completeOrUndo(b) } })) {
                            Column(Modifier.padding(12.dp)) {
                                Text("${clockMinute(b.startMin)}–${clockMinute(b.startMin + b.durationMin)} · ${b.title}")
                                Text(
                                    when {
                                        b.done -> "已完成"
                                        harvestItem?.pastEnd == true -> "待处理（已过时段）"
                                        else -> "待完成"
                                    },
                                )
                                if (b.note.isNotBlank()) Text(b.note)
                                Row {
                                    TextButton(
                                        onClick = { runSchedule { completeOrUndo(b) } },
                                        enabled = !controller.busy && (!b.done || controller.canUndo(b)),
                                    ) { Text(if (b.done) "撤销" else "完成本块") }
                                    if (!b.done && harvestItem?.wholeAllowed == true) {
                                        TextButton(
                                            onClick = { controller.wholeConfirmItem = harvestItem },
                                            enabled = !controller.busy,
                                        ) { Text("完成整项待办") }
                                    }
                                    if (!b.done && harvestItem?.canReturn == true) {
                                        TextButton(
                                            onClick = { runSchedule { returnHarvestItem(harvestItem) } },
                                            enabled = !controller.busy,
                                        ) { Text("退回手牌") }
                                    }
                                }
                                Row {
                                    TextButton(onClick = { controller.blockEditor = b }, enabled = !controller.busy) { Text("编辑") }
                                    TextButton(onClick = { controller.deleteBlock = b }, enabled = !controller.busy) { Text("移除") }
                                }
                            }
                        }
                    }
                    if (!controller.loading && controller.schedule.blocks.isEmpty()) Text("当天没有日程")
                    if (yesterdayPending.isNotEmpty()) {
                        Text("昨日待处理 · ${yesterdayPending.size}", style = MaterialTheme.typography.titleMedium)
                        yesterdayPending.forEach { item ->
                            Card(Modifier.fillMaxWidth()) {
                                Column(Modifier.padding(12.dp)) {
                                    val timeText = item.time.ifBlank { "${clockMinute(item.startMin)}–${clockMinute(item.startMin + item.durationMin)}" }
                                    val metaPrefix = item.label.takeIf { it.isNotBlank() }?.let { "$it · " }.orEmpty()
                                    Text(item.title)
                                    Text("${metaPrefix}${timeText} · 昨日待处理")
                                    Row {
                                        TextButton(
                                            onClick = { runSchedule { completeHarvestItem(item, "segment") } },
                                            enabled = !controller.busy,
                                        ) { Text("完成本段") }
                                        if (item.canReturn) {
                                            TextButton(
                                                onClick = { runSchedule { returnHarvestItem(item) } },
                                                enabled = !controller.busy,
                                            ) { Text("退回手牌") }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    if (returnedCards.isNotEmpty()) {
                        Text("退回记录 · ${returnedCards.size}", style = MaterialTheme.typography.titleMedium)
                        returnedCards.forEach { card ->
                            val item = card.item
                            Card(Modifier.fillMaxWidth()) {
                                Column(Modifier.padding(12.dp)) {
                                    val timeText = item.time.ifBlank { "${clockMinute(item.startMin)}–${clockMinute(item.startMin + item.durationMin)}" }
                                    val metaPrefix = item.label.takeIf { it.isNotBlank() }?.let { "$it · " }.orEmpty()
                                    Text(item.title)
                                    Text("${metaPrefix}${timeText} · ${card.stateText}")
                                    card.blockedReason?.let { reason ->
                                        Text(reason, style = MaterialTheme.typography.bodySmall)
                                    } ?: if (card.canQuickPlace) {
                                        TextButton(
                                            onClick = { scope.launch { controller.quickPlace(card) } },
                                            enabled = !controller.busy && card.nextStartMin != null,
                                        ) {
                                            Text(if (card.nextSlotText.isNotEmpty()) "排到 ${card.nextSlotText} →" else "暂无空档")
                                        }
                                    } else Unit
                                }
                            }
                        }
                    }
                    Text("待排手牌")
                    controller.schedule.pool.forEach { p ->
                        TextButton(onClick = {
                            controller.blockEditor = ScheduleBlockDto(
                                0,
                                blockDate = controller.date,
                                startMin = 540,
                                durationMin = p.remainingMinutes.coerceIn(15, 120),
                                sourceType = p.sourceType,
                                sourceId = p.id,
                                title = p.title,
                            )
                        }) { Text("${p.title} · 剩余 ${p.remainingMinutes} 分钟 · 排入") }
                    }
                }
                "todos" -> {
                    Button(onClick = { controller.todoEditor = PersonalTodo(0, "") }) { Text("新增待办") }
                    controller.todos.forEach { t ->
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(12.dp)) {
                                Text("${if (t.done) "✓" else "○"} ${t.title}")
                                Text("${t.estimatedMinutes} 分钟 · ${t.dueDate ?: "随时"} · 大目标 ${t.bigGoalId ?: "无"}")
                                if (t.note.isNotBlank()) Text(t.note)
                                Row {
                                    TextButton(onClick = { runMutate { tk -> Api.togglePersonalTodo(tk, t) } }, enabled = !controller.busy) {
                                        Text(if (t.done) "恢复待办" else "完成")
                                    }
                                    TextButton(onClick = { controller.todoEditor = t }) { Text("编辑") }
                                    TextButton(onClick = { controller.deleteTodo = t }) { Text("删除") }
                                }
                            }
                        }
                    }
                    if (!controller.loading && controller.todos.isEmpty()) Text("没有待办")
                }
                "journey" -> {
                    val days = controller.journey?.days.orEmpty()
                    Text("打卡 ${days.sumOf { it.checks }} 次 · 专注 ${days.sumOf { it.minutes }} 分钟 · 获得 ${days.sumOf { it.points }} 分")
                    days.asReversed().forEach { d ->
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(12.dp)) {
                                Text("${d.day} · ${d.title.orEmpty()}")
                                Text("打卡 ${d.checks} · 验收 ${d.stages} · 奖励 ${d.bonuses} · 愿望 ${d.wishes} · 待办 ${d.todos}")
                                Text("${d.minutes} 分钟 · ${d.points} 分")
                            }
                        }
                    }
                    if (!controller.loading && days.isEmpty()) Text("还没有有效的成就记录")
                }
                "reminders" -> {
                    Text("站内提醒在打开后刷新，不代表系统后台推送。")
                    Button(
                        onClick = {
                            runMutate(
                                action = { tk -> Api.enableScheduleReminders(tk, !controller.reminders.enabled) },
                                onSuccess = { controller.reminders = it },
                            )
                        },
                        enabled = !controller.busy,
                    ) { Text(if (controller.reminders.enabled) "关闭提醒" else "开启提醒") }
                    (controller.reminders.reminders + controller.reminders.snoozed).forEach { r ->
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(12.dp)) {
                                Text(r.title)
                                Text(r.snoozedUntil?.let { "已延后至 ${formatShanghaiTime(it)}" } ?: if (r.overdue) "逾期" else "到期")
                                Row {
                                    listOf(15, 60, 1440).forEach { m ->
                                        TextButton(
                                            onClick = {
                                                runMutate(
                                                    action = { tk -> Api.changeScheduleReminder(tk, r, m) },
                                                    onSuccess = { controller.reminders = it },
                                                )
                                            },
                                            enabled = !controller.busy,
                                        ) { Text("+$m 分") }
                                    }
                                }
                                TextButton(
                                    onClick = {
                                        runMutate(
                                            action = { tk -> Api.changeScheduleReminder(tk, r, null) },
                                            onSuccess = { controller.reminders = it },
                                        )
                                    },
                                    enabled = !controller.busy,
                                ) { Text("取消此提醒") }
                            }
                        }
                    }
                    if (!controller.loading && controller.reminders.reminders.isEmpty() && controller.reminders.snoozed.isEmpty()) {
                        Text("没有待处理的提醒")
                    }
                }
            }
        }

        controller.blockEditor?.let { b ->
            ScheduleEditDialog(b, controller.busy, { controller.blockEditor = null }) { payload ->
                runMutate(
                    action = { tk -> Api.saveSchedule(tk, payload, b.id.takeIf { it > 0 }) },
                    onSuccess = { controller.blockEditor = null },
                )
            }
        }
        controller.todoEditor?.let { t ->
            TodoEditDialog(t, controller.busy, { controller.todoEditor = null }) { payload ->
                runMutate(
                    action = { tk -> Api.savePersonalTodo(tk, payload, t.id.takeIf { it > 0 }) },
                    onSuccess = { controller.todoEditor = null },
                )
            }
        }
        controller.deleteBlock?.let { b ->
            AlertDialog(
                onDismissRequest = { controller.deleteBlock = null },
                title = { Text("移除日程") },
                text = { Text("来源任务会保留，确认移回手牌或删除自定义日程？") },
                confirmButton = {
                    TextButton(
                        onClick = {
                            runMutate(
                                action = { tk -> Api.removeSchedule(tk, b) },
                                onSuccess = { controller.deleteBlock = null },
                            )
                        },
                        enabled = !controller.busy,
                    ) { Text("确认") }
                },
                dismissButton = { TextButton(onClick = { controller.deleteBlock = null }) { Text("取消") } },
            )
        }
        controller.wholeConfirmItem?.let { item ->
            AlertDialog(
                onDismissRequest = { controller.wholeConfirmItem = null },
                title = { Text("完成整项待办") },
                text = { Text("同时完成该待办及全部分段，确认？") },
                confirmButton = {
                    TextButton(
                        onClick = {
                            controller.wholeConfirmItem = null
                            runSchedule { completeHarvestItem(item, "whole") }
                        },
                        enabled = !controller.busy,
                    ) { Text("确认") }
                },
                dismissButton = { TextButton(onClick = { controller.wholeConfirmItem = null }) { Text("取消") } },
            )
        }
        controller.deleteTodo?.let { t ->
            AlertDialog(
                onDismissRequest = { controller.deleteTodo = null },
                title = { Text("删除待办") },
                text = { Text("确认软删除此待办？") },
                confirmButton = {
                    TextButton(
                        onClick = {
                            runMutate(
                                action = { tk -> Api.removePersonalTodo(tk, t.id) },
                                onSuccess = { controller.deleteTodo = null },
                            )
                        },
                        enabled = !controller.busy,
                    ) { Text("确认") }
                },
                dismissButton = { TextButton(onClick = { controller.deleteTodo = null }) { Text("取消") } },
            )
        }
    }
}

@Composable
private fun ScheduleEditDialog(b: ScheduleBlockDto, busy: Boolean, close: () -> Unit, save: (SchedulePayload) -> Unit) {
    var title by remember(b) { mutableStateOf(b.title) }
    var time by remember(b) { mutableStateOf(clockMinute(b.startMin)) }
    var duration by remember(b) { mutableStateOf(b.durationMin.toString()) }
    var note by remember(b) { mutableStateOf(b.note) }
    var remind by remember(b) { mutableStateOf(b.remind) }
    val parts = time.split(":")
    val hour = parts.getOrNull(0)?.toIntOrNull()
    val minute = parts.getOrNull(1)?.toIntOrNull()
    val start = if(parts.size == 2 && hour in 0..23 && minute in 0..59) hour!! * 60 + minute!! else -1
    val length = duration.toIntOrNull() ?: 0
    val valid = title.isNotBlank() && start >= 0 && length >= 15 && start + length <= 1440
    AlertDialog(onDismissRequest=close, title={Text("日程安排")}, text={ Column(Modifier.verticalScroll(rememberScrollState())) {
        OutlinedTextField(title,{title=it},label={Text("名称")})
        OutlinedTextField(time,{time=it},label={Text("开始 HH:mm")})
        OutlinedTextField(duration,{duration=it},label={Text("时长（至少15分钟，不跨日）")})
        OutlinedTextField(note,{note=it},label={Text("说明")})
        Row { Checkbox(remind,{remind=it}); Text("提醒我") }
    }},confirmButton={TextButton(onClick={save(SchedulePayload(title.trim(),b.blockDate,start,length,b.sourceType,b.sourceId,note,remind,b.revision.takeIf{b.id>0}))},enabled=valid&&!busy){Text("保存")}},dismissButton={TextButton(onClick=close){Text("取消")}})
}

@Composable
private fun TodoEditDialog(t: PersonalTodo, busy: Boolean, close: () -> Unit, save: (PersonalTodoPayload) -> Unit) {
    var title by remember(t) { mutableStateOf(t.title) }
    var note by remember(t) { mutableStateOf(t.note) }
    var minutes by remember(t) { mutableStateOf(t.estimatedMinutes.toString()) }
    var big by remember(t) { mutableStateOf(t.bigGoalId?.toString().orEmpty()) }
    var date by remember(t) { mutableStateOf(t.dueDate.orEmpty()) }
    val valid = title.isNotBlank() && (minutes.toIntOrNull() ?: 0) in 1..1440 && (big.isBlank() || (big.toLongOrNull() ?: 0) > 0) && (date.isBlank() || runCatching { LocalDate.parse(date) }.isSuccess)
    AlertDialog(onDismissRequest=close,title={Text("待办")},text={Column(Modifier.verticalScroll(rememberScrollState())) {
        OutlinedTextField(title,{title=it},label={Text("名称")})
        OutlinedTextField(note,{note=it},label={Text("说明")})
        OutlinedTextField(minutes,{minutes=it},label={Text("预计分钟")})
        OutlinedTextField(big,{big=it},label={Text("关联大目标编号（可空）")})
        OutlinedTextField(date,{date=it},label={Text("到期 YYYY-MM-DD（可空）")})
    }},confirmButton={TextButton(onClick={save(PersonalTodoPayload(title.trim(),note,minutes.toInt(),big,if(date.isBlank())"anytime" else "date",date))},enabled=valid&&!busy){Text("保存")}},dismissButton={TextButton(onClick=close){Text("取消")}})
}
