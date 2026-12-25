package me.footprint.app.ui

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import me.footprint.app.net.ApiException
import me.footprint.app.net.HarvestItemDto
import me.footprint.app.net.HarvestReceipt
import me.footprint.app.net.HarvestResponse
import me.footprint.app.net.HarvestStats
import me.footprint.app.net.JourneyDay
import me.footprint.app.net.JourneyResponse
import me.footprint.app.net.PersonalTodo
import me.footprint.app.net.PersonalTodoPayload
import me.footprint.app.net.PersonalTodos
import me.footprint.app.net.ScheduleBlockDto
import me.footprint.app.net.SchedulePayload
import me.footprint.app.net.ScheduleReminder
import me.footprint.app.net.ScheduleReminders
import me.footprint.app.net.ScheduleResponse
import java.time.Instant

internal class FakeParityGateway : ParityGateway {
    val calls = mutableListOf<String>()
    val savedPayloads = mutableListOf<SchedulePayload>()
    var scheduleByToken: MutableMap<String, ScheduleResponse> = mutableMapOf()
    var harvestByToken: MutableMap<String, HarvestResponse> = mutableMapOf()
    var todosByToken: MutableMap<String, PersonalTodos> = mutableMapOf()
    var journeyByToken: MutableMap<String, JourneyResponse> = mutableMapOf()
    var remindersByToken: MutableMap<String, ScheduleReminders> = mutableMapOf()
    var nextUndoToken = 900L
    var pendingGate: CompletableDeferred<Unit>? = null
    var gatedToken: String? = null
    var mutationGate: CompletableDeferred<Unit>? = null
    var gatedMutationToken: String? = null
    var fail401Tokens = mutableSetOf<String>()

    override suspend fun getSchedule(token: String, date: String): ScheduleResponse {
        calls += "getSchedule:$token:$date"
        if (token == gatedToken) pendingGate?.await()
        if (token in fail401Tokens) throw ApiException("unauthorized", 401)
        return scheduleByToken[token] ?: ScheduleResponse()
    }

    override suspend fun getHarvest(token: String, date: String): HarvestResponse {
        calls += "getHarvest:$token:$date"
        if (token == gatedToken) pendingGate?.await()
        if (token in fail401Tokens) throw ApiException("unauthorized", 401)
        return harvestByToken[token] ?: HarvestResponse(date = date, isToday = true)
    }

    override suspend fun completeSchedule(token: String, block: ScheduleBlockDto): HarvestReceipt =
        completeHarvest(token, block.id, block.revision, "segment")

    override suspend fun completeHarvest(token: String, blockId: Long, revision: Int, mode: String): HarvestReceipt {
        calls += "completeHarvest:$token:$blockId:$revision:$mode"
        if (token == gatedMutationToken) mutationGate?.await()
        val cur = scheduleByToken[token] ?: ScheduleResponse()
        scheduleByToken[token] = cur.copy(
            blocks = cur.blocks.map { if (it.id == blockId) it.copy(done = true, revision = it.revision + 1) else it },
        )
        harvestByToken[token]?.let { h ->
            harvestByToken[token] = h.copy(
                yesterdayPending = h.yesterdayPending.filterNot { it.id == blockId },
            )
        }
        return HarvestReceipt(undoToken = nextUndoToken++)
    }

    override suspend fun returnHarvest(token: String, blockId: Long, revision: Int): HarvestReceipt {
        calls += "returnHarvest:$token:$blockId:$revision"
        if (token == gatedMutationToken) mutationGate?.await()
        harvestByToken[token]?.let { h ->
            harvestByToken[token] = h.copy(
                yesterdayPending = h.yesterdayPending.filterNot { it.id == blockId },
            )
        }
        return HarvestReceipt(undoToken = nextUndoToken++)
    }

    override suspend fun undoSchedule(token: String, receipt: Long) {
        calls += "undo:$token:$receipt"
        if (token == gatedMutationToken) mutationGate?.await()
        val cur = scheduleByToken[token] ?: ScheduleResponse()
        scheduleByToken[token] = cur.copy(
            blocks = cur.blocks.map { it.copy(done = false, revision = it.revision + 1) },
        )
    }

    override suspend fun saveSchedule(token: String, payload: SchedulePayload, id: Long?) {
        calls += "saveSchedule:$token:$id:${payload.block_date}:${payload.start_min}:${payload.duration_min}:${payload.source_type}:${payload.source_id}"
        savedPayloads += payload
    }

    override suspend fun removeSchedule(token: String, block: ScheduleBlockDto) {
        calls += "removeSchedule:$token:${block.id}"
    }

    override suspend fun getPersonalTodos(token: String): PersonalTodos {
        calls += "getTodos:$token"
        if (token in fail401Tokens) throw ApiException("unauthorized", 401)
        return todosByToken[token] ?: PersonalTodos()
    }

    override suspend fun savePersonalTodo(token: String, payload: PersonalTodoPayload, id: Long?) {
        calls += "saveTodo:$token:$id"
    }

    override suspend fun togglePersonalTodo(token: String, todo: PersonalTodo) {
        calls += "toggleTodo:$token:${todo.id}"
    }

    override suspend fun removePersonalTodo(token: String, id: Long) {
        calls += "removeTodo:$token:$id"
    }

    override suspend fun getJourney(token: String): JourneyResponse {
        calls += "getJourney:$token"
        if (token in fail401Tokens) throw ApiException("unauthorized", 401)
        return journeyByToken[token] ?: JourneyResponse(today = "2026-12-19")
    }

    override suspend fun getScheduleReminders(token: String): ScheduleReminders {
        calls += "getReminders:$token"
        if (token in fail401Tokens) throw ApiException("unauthorized", 401)
        return remindersByToken[token] ?: ScheduleReminders()
    }

    override suspend fun enableScheduleReminders(token: String, enabled: Boolean): ScheduleReminders {
        calls += "enableReminders:$token:$enabled"
        if (token == gatedMutationToken) mutationGate?.await()
        return ScheduleReminders(enabled = enabled)
    }

    override suspend fun changeScheduleReminder(token: String, reminder: ScheduleReminder, minutes: Int?): ScheduleReminders {
        calls += "changeReminder:$token:${reminder.id}:$minutes"
        return ScheduleReminders(enabled = true)
    }
}

object ParityRegressionRunner {
    private var passed = 0

    private fun checkCase(name: String, block: () -> Unit) {
        block()
        passed += 1
        println("PASS: $name")
    }

    @JvmStatic
    fun main(args: Array<String>) {
        testGuestLoginLogoutAndAccountSwitch()
        testDirectAccountSwitchAndStaleResponseGuard()
        testActive401TriggersLogoutAndFormatsShanghaiTime()
        testColdLaunchAndTodayTabNeverHijackToSchedule()
        testStandaloneScheduleEntryAndDeepLinks()
        testHarvestContractYesterdayReturnedAndQuickPlace()
        testReusedControllerMutateGuardsStaleSessionWrites()
        println("ALL ANDROID REGRESSION CHECKS PASSED: $passed")
    }

    private fun testGuestLoginLogoutAndAccountSwitch() = runBlocking {
        val gw = FakeParityGateway().apply {
            scheduleByToken["tok-alpha"] = ScheduleResponse(
                blocks = listOf(ScheduleBlockDto(id = 11, title = "Alpha Block", blockDate = "2026-12-19", startMin = 600, durationMin = 30)),
            )
            todosByToken["tok-alpha"] = PersonalTodos(listOf(PersonalTodo(id = 21, title = "Alpha Todo")))
            journeyByToken["tok-alpha"] = JourneyResponse(
                today = "2026-12-19",
                days = listOf(JourneyDay(day = "2026-12-19", title = "Alpha Goal", minutes = 30, points = 18, checks = 1)),
            )
            remindersByToken["tok-alpha"] = ScheduleReminders(
                enabled = true,
                snoozed = listOf(ScheduleReminder(id = 31, revision = 1, title = "Alpha Reminder", dueAt = "2026-12-19T10:00:00Z", snoozedUntil = "2026-12-19T13:12:57.629Z")),
            )
            scheduleByToken["tok-beta"] = ScheduleResponse(
                blocks = listOf(ScheduleBlockDto(id = 12, title = "Beta Block", blockDate = "2026-12-19", startMin = 660, durationMin = 45)),
            )
            todosByToken["tok-beta"] = PersonalTodos(listOf(PersonalTodo(id = 22, title = "Beta Todo")))
        }
        val ctrl = ParitySessionController(
            initialSession = ParitySessionKey(loggedIn = false, generation = 0L, token = null),
            gateway = gw,
            todayProvider = { "2026-12-19" },
        )

        checkCase("guest starts unauthenticated and skips network load") {
            check(!ctrl.isAuthenticated)
            runBlocking { ctrl.load("schedule") }
            check(gw.calls.isEmpty())
            check(ctrl.schedule.blocks.isEmpty())
        }

        checkCase("guest -> login immediately authenticates and loads account A data") {
            val changed = ctrl.syncSession(ParitySessionKey(loggedIn = true, generation = 1L, token = "tok-alpha"))
            check(changed)
            check(ctrl.isAuthenticated)
            runBlocking {
                ctrl.load("schedule")
                ctrl.load("todos")
                ctrl.load("journey")
                ctrl.load("reminders")
            }
            check(ctrl.schedule.blocks.map { it.title } == listOf("Alpha Block"))
            check(ctrl.todos.map { it.title } == listOf("Alpha Todo"))
            check(ctrl.journey?.days?.single()?.title == "Alpha Goal")
            check(ctrl.reminders.enabled && ctrl.reminders.snoozed.single().title == "Alpha Reminder")
        }

        checkCase("complete block stores receipt scoped to current session") {
            ctrl.date = "2026-12-18"
            ctrl.blockEditor = ctrl.schedule.blocks.first()
            runBlocking { ctrl.completeOrUndo(ctrl.schedule.blocks.first()) }
            check(ctrl.schedule.blocks.first().done)
            check(ctrl.receipts.containsKey(11L))
        }

        checkCase("logout immediately clears account A data, receipts, dialogs, and date") {
            val changed = ctrl.syncSession(ParitySessionKey(loggedIn = false, generation = 2L, token = null))
            check(changed)
            check(!ctrl.isAuthenticated)
            check(ctrl.schedule.blocks.isEmpty())
            check(ctrl.todos.isEmpty())
            check(ctrl.journey == null)
            check(!ctrl.reminders.enabled && ctrl.reminders.reminders.isEmpty() && ctrl.reminders.snoozed.isEmpty())
            check(ctrl.receipts.isEmpty())
            check(ctrl.blockEditor == null)
            check(ctrl.error == null)
            check(ctrl.date == "2026-12-19")
        }

        checkCase("login as account B after logout loads fresh B data with zero A leakage") {
            val changed = ctrl.syncSession(ParitySessionKey(loggedIn = true, generation = 3L, token = "tok-beta"))
            check(changed)
            check(ctrl.isAuthenticated)
            runBlocking {
                ctrl.load("schedule")
                ctrl.load("todos")
            }
            check(ctrl.schedule.blocks.map { it.title } == listOf("Beta Block"))
            check(ctrl.todos.map { it.title } == listOf("Beta Todo"))
            check(ctrl.receipts.isEmpty())
        }
    }

    private fun testDirectAccountSwitchAndStaleResponseGuard() = runBlocking {
        val gate = CompletableDeferred<Unit>()
        var unauthorizedCount = 0
        val gw = FakeParityGateway().apply {
            scheduleByToken["tok-a"] = ScheduleResponse(
                blocks = listOf(ScheduleBlockDto(id = 1, title = "Stale A Block", blockDate = "2026-12-19", startMin = 540, durationMin = 30)),
            )
            harvestByToken["tok-a"] = HarvestResponse(
                date = "2026-12-19",
                isToday = true,
                yesterdayPending = listOf(HarvestItemDto(id = 71, title = "Stale A Yesterday", revision = 1, canReturn = true)),
            )
            scheduleByToken["tok-b"] = ScheduleResponse(
                blocks = listOf(ScheduleBlockDto(id = 2, title = "Fresh B Block", blockDate = "2026-12-19", startMin = 600, durationMin = 30)),
            )
            gatedToken = "tok-a"
            pendingGate = gate
            fail401Tokens += "tok-a"
        }
        val ctrl = ParitySessionController(
            initialSession = ParitySessionKey(loggedIn = true, generation = 1L, token = "tok-a"),
            gateway = gw,
            onUnauthorized = { unauthorizedCount += 1 },
            todayProvider = { "2026-12-19" },
        )
        ctrl.receipts[1L] = CompletionReceipt(777L, 2, "2026-12-20")

        val inFlightA = async(start = CoroutineStart.UNDISPATCHED) { ctrl.load("schedule") }
        check(gw.calls.last() == "getSchedule:tok-a:2026-12-19")

        checkCase("direct account switch A -> B while loggedIn stays true wipes A state and loads B") {
            val changed = ctrl.syncSession(ParitySessionKey(loggedIn = true, generation = 2L, token = "tok-b"))
            check(changed)
            check(ctrl.receipts.isEmpty())
            check(ctrl.schedule.blocks.isEmpty())
            runBlocking { ctrl.load("schedule") }
            check(ctrl.schedule.blocks.map { it.title } == listOf("Fresh B Block"))
        }

        gate.complete(Unit)
        inFlightA.await()

        checkCase("stale in-flight 401 from account A does not overwrite or log out account B") {
            check(unauthorizedCount == 0)
            check(ctrl.isAuthenticated)
            check(ctrl.error == null)
            check(ctrl.schedule.blocks.map { it.title } == listOf("Fresh B Block"))
            check(ctrl.harvest.yesterdayPending.isEmpty())
        }
    }

    private fun testActive401TriggersLogoutAndFormatsShanghaiTime() = runBlocking {
        var unauthorizedCount = 0
        val gw = FakeParityGateway().apply { fail401Tokens += "tok-expired" }
        val ctrl = ParitySessionController(
            initialSession = ParitySessionKey(loggedIn = true, generation = 5L, token = "tok-expired"),
            gateway = gw,
            onUnauthorized = { unauthorizedCount += 1 },
            todayProvider = { "2026-12-19" },
        )

        checkCase("active session 401 invokes onUnauthorized once") {
            runBlocking { ctrl.load("todos") }
            check(unauthorizedCount == 1)
            check(ctrl.error == "unauthorized")
        }

        checkCase("reminder snoozedUntil formats UTC ISO to Asia/Shanghai local time") {
            check(formatShanghaiTime("2026-12-19T13:12:57.629Z") == "2026-12-19 21:12")
            check(formatShanghaiTime("not-a-timestamp") == "not-a-timestamp")
        }
    }

    private fun testColdLaunchAndTodayTabNeverHijackToSchedule() {
        checkCase("cold launch defaults to Today HomeScreen (detail == null), not schedule") {
            val state = resolveLaunchRoute()
            check(state.tab == MainTab.Home)
            check(state.detail == null)
            check(state.lixSub == LIX_PARTNER)
        }

        checkCase("tapping bottom Today tab from Goals or inside schedule/reminders returns to HomeScreen (detail == null)") {
            val fromGoals = selectBottomTab(MainNavState(tab = MainTab.Goals, detail = DETAIL_TODOS), MainTab.Home)
            check(fromGoals == MainNavState(tab = MainTab.Home, detail = null, lixSub = LIX_PARTNER))

            val fromSchedule = selectBottomTab(MainNavState(tab = MainTab.Home, detail = DETAIL_SCHEDULE), MainTab.Home)
            check(fromSchedule == MainNavState(tab = MainTab.Home, detail = null, lixSub = LIX_PARTNER))

            val fromReminders = selectBottomTab(MainNavState(tab = MainTab.Home, detail = DETAIL_REMINDERS), MainTab.Home)
            check(fromReminders == MainNavState(tab = MainTab.Home, detail = null, lixSub = LIX_PARTNER))
        }

        checkCase("internal tab navigation resets detail and maps Lixing to default partner sub-tab") {
            val toLixing = navigateToTab(MainNavState(tab = MainTab.Home, detail = DETAIL_SCHEDULE, lixSub = LIX_GROUPS), MainTab.Lixing)
            check(toLixing == MainNavState(tab = MainTab.Lixing, detail = null, lixSub = LIX_PARTNER))

            val toMe = navigateToTab(MainNavState(tab = MainTab.Lixing, detail = DETAIL_REMINDERS, lixSub = LIX_WISH), MainTab.Me)
            check(toMe == MainNavState(tab = MainTab.Me, detail = null, lixSub = LIX_WISH))
        }
    }

    private fun testStandaloneScheduleEntryAndDeepLinks() {
        checkCase("standalone schedule sub-entry opens schedule and Checkin sub-entry returns to Home") {
            val home = MainNavState(tab = MainTab.Home, detail = null)
            val schedule = selectSubEntry(home, DETAIL_SCHEDULE)
            check(schedule == MainNavState(tab = MainTab.Home, detail = DETAIL_SCHEDULE))
            val backHome = selectSubEntry(schedule, null)
            check(backHome == MainNavState(tab = MainTab.Home, detail = null))
        }

        checkCase("deep links preserve open_diary and support standalone schedule/parity/lixing routes") {
            check(resolveLaunchRoute(openDiary = true) == MainNavState(tab = MainTab.Me, detail = null))
            check(resolveLaunchRoute(openSchedule = true) == MainNavState(tab = MainTab.Home, detail = DETAIL_SCHEDULE))
            check(resolveLaunchRoute(openDetail = "schedule") == MainNavState(tab = MainTab.Home, detail = DETAIL_SCHEDULE))
            check(resolveLaunchRoute(openDetail = "todos") == MainNavState(tab = MainTab.Goals, detail = DETAIL_TODOS))
            check(resolveLaunchRoute(openDetail = "journey") == MainNavState(tab = MainTab.Me, detail = DETAIL_JOURNEY))
            check(resolveLaunchRoute(openDetail = "reminders") == MainNavState(tab = MainTab.Home, detail = DETAIL_REMINDERS))
            check(resolveLaunchRoute(tabParam = "schedule") == MainNavState(tab = MainTab.Home, detail = DETAIL_SCHEDULE))
            check(resolveLaunchRoute(tabParam = "today") == MainNavState(tab = MainTab.Home, detail = null))
            check(resolveLaunchRoute(tabParam = "wish") == MainNavState(tab = MainTab.Lixing, detail = null, lixSub = LIX_WISH))
            check(resolveLaunchRoute(tabParam = "groups") == MainNavState(tab = MainTab.Lixing, detail = null, lixSub = LIX_GROUPS))
            check(resolveLaunchRoute(tabParam = "partner") == MainNavState(tab = MainTab.Lixing, detail = null, lixSub = LIX_PARTNER))
            check(resolveLaunchRoute(uriString = "footprint://schedule") == MainNavState(tab = MainTab.Home, detail = DETAIL_SCHEDULE))
            check(resolveLaunchRoute(uriString = "footprint://app?tab=schedule") == MainNavState(tab = MainTab.Home, detail = DETAIL_SCHEDULE))
            check(resolveLaunchRoute(uriString = "footprint://app?tab=wish") == MainNavState(tab = MainTab.Lixing, detail = null, lixSub = LIX_WISH))
            check(resolveLaunchRoute(uriString = "footprint://app?detail=journey") == MainNavState(tab = MainTab.Me, detail = DETAIL_JOURNEY))
            check(resolveLaunchRoute(uriString = "https://example.com/?tab=reminders") == MainNavState(tab = MainTab.Home, detail = DETAIL_REMINDERS))
            check(resolveLaunchRoute(tabParam = "unknown-tab") == MainNavState(tab = MainTab.Home, detail = null))
        }
    }

    private fun testHarvestContractYesterdayReturnedAndQuickPlace() = runBlocking {
        checkCase("harvest JSON contract decodes stats, yesterdayPending, returnedInPool, returnedHistory") {
            val raw = """
                {
                  "date": "2026-12-20",
                  "isToday": true,
                  "yesterday": "2026-12-19",
                  "stats": { "done": 1, "total": 3, "pending": 1, "yesterdayPending": 2 },
                  "pending": [{ "id": 101, "date": "2026-12-20", "startMin": 480, "durationMin": 30, "endMin": 510, "time": "08:00–08:30", "sourceType": "todo", "sourceId": 5, "title": "Pending Todo", "done": false, "revision": 2, "pastEnd": true, "wholeAllowed": true, "remainingMinutes": 0, "canReturn": true }],
                  "others": [],
                  "done": [{ "id": 102, "date": "2026-12-20", "startMin": 540, "durationMin": 30, "endMin": 570, "time": "09:00–09:30", "sourceType": "custom", "sourceId": null, "title": "Done Custom", "done": true, "revision": 1, "canReturn": false }],
                  "yesterdayPending": [
                    { "id": 88, "date": "2026-12-19", "startMin": 600, "durationMin": 30, "time": "10:00–10:30", "sourceType": "todo", "sourceId": 8, "title": "Yesterday Todo", "revision": 3, "canReturn": true },
                    { "id": 89, "date": "2026-12-19", "startMin": 660, "durationMin": 30, "time": "11:00–11:30", "sourceType": "custom", "sourceId": null, "title": "Yesterday Custom", "revision": 1, "canReturn": false }
                  ],
                  "returned": [],
                  "returnedInPool": [
                    { "id": 201, "date": "2026-12-20", "startMin": 720, "durationMin": 30, "sourceType": "todo", "sourceId": 10, "title": "Pool Returned", "remainingMinutes": 30, "rescheduled": false },
                    { "id": 202, "date": "2026-12-20", "startMin": 780, "durationMin": 30, "sourceType": "daily", "sourceId": 11, "title": "Pool Rescheduled", "remainingMinutes": 15, "rescheduled": true }
                  ],
                  "returnedHistory": [
                    { "id": 203, "title": "Hist Completed", "historyState": "completed" },
                    { "id": 204, "title": "Hist Rescheduled", "historyState": "rescheduled" },
                    { "id": 205, "title": "Hist Abandoned", "historyState": "abandoned" },
                    { "id": 206, "title": "Hist Archived", "historyState": "archived" },
                    { "id": 207, "title": "Hist Returned", "historyState": "returned" }
                  ],
                  "extraUnknownField": true
                }
            """.trimIndent()
            val json = Json {
                ignoreUnknownKeys = true
                encodeDefaults = true
                explicitNulls = false
            }
            val decoded = json.decodeFromString(HarvestResponse.serializer(), raw)
            check(decoded.date == "2026-12-20" && decoded.isToday)
            check(decoded.stats == HarvestStats(done = 1, total = 3, pending = 1, yesterdayPending = 2))
            check(decoded.pending.single().wholeAllowed)
            check(decoded.yesterdayPending.size == 2)
            check(decoded.returnedInPool.map { it.rescheduled } == listOf(false, true))
            check(decoded.returnedHistory.map { it.historyState } == listOf("completed", "rescheduled", "abandoned", "archived", "returned"))
        }

        // Fixed Shanghai clock: 2026-12-20 08:05 Asia/Shanghai = 2026-12-20T00:05:00Z
        val fixedNow = Instant.parse("2026-12-20T00:05:00Z")
        val gw = FakeParityGateway().apply {
            scheduleByToken["tok-h"] = ScheduleResponse(
                blocks = listOf(
                    ScheduleBlockDto(id = 101, blockDate = "2026-12-20", startMin = 495, durationMin = 30, sourceType = "todo", sourceId = 5, title = "Busy 08:15-08:45", revision = 2),
                ),
            )
            harvestByToken["tok-h"] = HarvestResponse(
                date = "2026-12-20",
                isToday = true,
                yesterday = "2026-12-19",
                stats = HarvestStats(done = 0, total = 1, pending = 1, yesterdayPending = 2),
                pending = listOf(
                    HarvestItemDto(id = 101, date = "2026-12-20", startMin = 495, durationMin = 30, time = "08:15–08:45", sourceType = "todo", sourceId = 5, title = "Busy 08:15-08:45", revision = 2, pastEnd = true, wholeAllowed = true, canReturn = true),
                ),
                yesterdayPending = listOf(
                    HarvestItemDto(id = 88, date = "2026-12-19", startMin = 600, durationMin = 30, time = "10:00–10:30", sourceType = "todo", sourceId = 8, title = "Yesterday Todo", revision = 3, canReturn = true),
                    HarvestItemDto(id = 89, date = "2026-12-19", startMin = 660, durationMin = 30, time = "11:00–11:30", sourceType = "custom", sourceId = null, title = "Yesterday Custom", revision = 1, canReturn = false),
                ),
                returnedInPool = listOf(
                    HarvestItemDto(id = 201, date = "2026-12-20", startMin = 720, durationMin = 30, sourceType = "todo", sourceId = 10, title = "Pool Returned", remainingMinutes = 30, rescheduled = false),
                    HarvestItemDto(id = 202, date = "2026-12-20", startMin = 780, durationMin = 30, sourceType = "daily", sourceId = 11, title = "Pool Rescheduled", remainingMinutes = 15, rescheduled = true),
                ),
                returnedHistory = listOf(
                    HarvestItemDto(id = 203, title = "Hist Completed", historyState = "completed"),
                    HarvestItemDto(id = 204, title = "Hist Rescheduled", historyState = "rescheduled"),
                    HarvestItemDto(id = 205, title = "Hist Abandoned", historyState = "abandoned"),
                    HarvestItemDto(id = 206, title = "Hist Archived", historyState = "archived"),
                    HarvestItemDto(id = 207, title = "Hist Returned", historyState = "returned"),
                ),
            )
        }
        val ctrl = ParitySessionController(
            initialSession = ParitySessionKey(loggedIn = true, generation = 1L, token = "tok-h"),
            gateway = gw,
            todayProvider = { "2026-12-20" },
            nowProvider = { fixedNow },
        )

        checkCase("returned cards map all 7 web/miniprogram states and block rescheduled quickPlace") {
            runBlocking { ctrl.load("schedule") }
            val cards = ctrl.returnedCards
            check(cards.map { Triple(it.item.id, it.historyState, it.stateText) } == listOf(
                Triple(201L, "returned", "已退回"),
                Triple(202L, "rescheduled", "已重新安排"),
                Triple(203L, "completed", "已完成"),
                Triple(204L, "rescheduled", "已重新安排"),
                Triple(205L, "abandoned", "已放弃"),
                Triple(206L, "archived", "已归档"),
                Triple(207L, "returned", "已退回"),
            ))
            // Normal inPool item (id=201) skips busy 08:15-08:45 (495..525) and picks 08:45 (525)
            check(cards[0].canQuickPlace)
            check(cards[0].blockedReason == null)
            check(cards[0].nextStartMin == 525)
            check(cards[0].nextSlotText == "08:45")
            // Mobile Web baseline: rescheduled=true inPool item MUST forbid quickPlace
            check(!cards[1].canQuickPlace)
            check(cards[1].blockedReason == "该来源已有新安排")
            check(cards[1].nextStartMin == null)
            // History items cannot quickPlace
            check(cards.drop(2).all { !it.canQuickPlace && it.nextStartMin == null })
        }

        checkCase("quickPlace intercepts rescheduled=true with Web error semantics and posts zero blocks") {
            val reschedCard = ctrl.returnedCards.first { it.item.id == 202L }
            val beforeSaves = gw.savedPayloads.size
            runBlocking { ctrl.quickPlace(reschedCard) }
            check(gw.savedPayloads.size == beforeSaves)
            check(ctrl.error == "该来源已有新安排")
        }

        checkCase("normal inPool returned card quickPlace posts valid /api/schedule/blocks payload") {
            val normalCard = ctrl.returnedCards.first { it.item.id == 201L }
            runBlocking { ctrl.quickPlace(normalCard) }
            check(ctrl.error == null)
            val posted = gw.savedPayloads.single()
            check(posted.block_date == "2026-12-20")
            check(posted.start_min == 525)
            check(posted.duration_min == 30)
            check(posted.source_type == "todo")
            check(posted.source_id == 10L)
            check(posted.title == "Pool Returned")
        }

        checkCase("findNextHarvestSlot rejects past date and full day, uses 07:00 floor on future date") {
            check(findNextHarvestSlot("2026-12-19", 30, emptyList(), fixedNow) == null)
            check(findNextHarvestSlot("2026-12-21", 30, emptyList(), fixedNow) == 420)
            check(findNextHarvestSlot("2026-12-20", 30, listOf(0 to 1440), fixedNow) == null)
        }

        checkCase("remainingMinutes 1..14 matches mobile web nextSlot=null and refuses quickPlace without inflating to 15") {
            val shortItems = listOf(
                HarvestItemDto(id = 301, date = "2026-12-20", startMin = 720, durationMin = 30, sourceType = "todo", sourceId = 31, title = "Rem 1", remainingMinutes = 1, rescheduled = false),
                HarvestItemDto(id = 302, date = "2026-12-20", startMin = 720, durationMin = 30, sourceType = "todo", sourceId = 32, title = "Rem 10", remainingMinutes = 10, rescheduled = false),
                HarvestItemDto(id = 303, date = "2026-12-20", startMin = 720, durationMin = 30, sourceType = "daily", sourceId = 33, title = "Rem 14", remainingMinutes = 14, rescheduled = false),
                HarvestItemDto(id = 304, date = "2026-12-20", startMin = 720, durationMin = 30, sourceType = "todo", sourceId = 34, title = "Rem 15", remainingMinutes = 15, rescheduled = false),
                HarvestItemDto(id = 305, date = "2026-12-20", startMin = 720, durationMin = 30, sourceType = "todo", sourceId = 35, title = "Rem 0 Fallback 30", remainingMinutes = 0, rescheduled = false),
                HarvestItemDto(id = 306, date = "2026-12-20", startMin = 720, durationMin = 10, sourceType = "todo", sourceId = 36, title = "Rem 0 Dur 10", remainingMinutes = 0, rescheduled = false),
                HarvestItemDto(id = 307, date = "2026-12-20", startMin = 720, durationMin = 0, sourceType = "todo", sourceId = 37, title = "Rem 0 Dur 0", remainingMinutes = 0, rescheduled = false),
            )
            check(shortItems.map(::resolveHarvestQuickPlaceDuration) == listOf(1, 10, 14, 15, 30, 10, 0))
            val savedHarvest = ctrl.harvest
            ctrl.harvest = savedHarvest.copy(returnedInPool = shortItems, returnedHistory = emptyList())
            val cards = ctrl.returnedCards.associateBy { it.item.id }

            // 1..14 and fallback <15 all yield nextStartMin == null (mobile web: nextSlot(minutes) returns null)
            for (id in listOf(301L, 302L, 303L, 306L, 307L)) {
                val c = cards.getValue(id)
                check(c.canQuickPlace)
                check(c.nextStartMin == null)
                check(c.nextSlotText.isEmpty())
                val beforeSaves = gw.savedPayloads.size
                ctrl.error = null
                runBlocking { ctrl.quickPlace(c) }
                check(gw.savedPayloads.size == beforeSaves)
                check(ctrl.error == "当天没有足够空档")
            }

            // Boundary 15 and remaining=0 fallback durationMin=30 succeed with exact durations
            val c15 = cards.getValue(304L)
            check(c15.nextStartMin == 525 && c15.nextSlotText == "08:45")
            ctrl.error = null
            runBlocking { ctrl.quickPlace(c15) }
            check(ctrl.error == null)
            check(gw.savedPayloads.last().duration_min == 15)

            ctrl.harvest = savedHarvest.copy(returnedInPool = shortItems, returnedHistory = emptyList())
            val cFallback = ctrl.returnedCards.first { it.item.id == 305L }
            check(cFallback.nextStartMin == 525 && cFallback.nextSlotText == "08:45")
            ctrl.error = null
            runBlocking { ctrl.quickPlace(cFallback) }
            check(ctrl.error == null)
            check(gw.savedPayloads.last().duration_min == 30)

            // Restore harvest for subsequent checks
            ctrl.harvest = savedHarvest
        }

        checkCase("yesterdayPending respects isToday and supports complete, return, undo, and custom guard") {
            check(ctrl.visibleYesterdayPending.size == 2)
            val yestTodo = ctrl.visibleYesterdayPending.first { it.id == 88L }
            val yestCustom = ctrl.visibleYesterdayPending.first { it.id == 89L }

            // Custom item cannot return
            runBlocking { ctrl.returnHarvestItem(yestCustom) }
            check(ctrl.error == "独立日程不可退回手牌，请改时或完成本块")
            check(gw.calls.none { it.startsWith("returnHarvest:tok-h:89:") })

            // Todo item can return and undo via lastUndoToken
            runBlocking { ctrl.returnHarvestItem(yestTodo) }
            check(gw.calls.any { it == "returnHarvest:tok-h:88:3" })
            val undoTok = ctrl.lastUndoToken
            check(undoTok != null)
            runBlocking { ctrl.undoLastAction() }
            check(gw.calls.any { it == "undo:tok-h:$undoTok" })
            check(ctrl.lastUndoToken == null)

            // Segment complete on yesterday item & whole complete only when wholeAllowed
            runBlocking { ctrl.completeHarvestItem(yestCustom, "whole") }
            check(gw.calls.any { it == "completeHarvest:tok-h:89:1:segment" })
            val todayWhole = ctrl.harvestItemById[101L]!!
            runBlocking { ctrl.completeHarvestItem(todayWhole, "whole") }
            check(gw.calls.any { it == "completeHarvest:tok-h:101:2:whole" })

            // Non-today suppresses yesterdayPending
            ctrl.harvest = ctrl.harvest.copy(isToday = false, yesterdayPending = listOf(yestTodo))
            check(ctrl.visibleYesterdayPending.isEmpty())
        }

        checkCase("logout wipes harvest state, yesterdayPending, returnedCards, and lastUndoToken") {
            ctrl.harvest = gw.harvestByToken["tok-h"]!!
            ctrl.lastUndoToken = 999L
            ctrl.wholeConfirmItem = ctrl.harvest.pending.first()
            ctrl.syncSession(ParitySessionKey(loggedIn = false, generation = 2L, token = null))
            check(ctrl.harvest == HarvestResponse())
            check(ctrl.visibleYesterdayPending.isEmpty())
            check(ctrl.returnedCards.isEmpty())
            check(ctrl.lastUndoToken == null)
            check(ctrl.wholeConfirmItem == null)
            // Guest quickPlace does not hit network
            val beforeCalls = gw.calls.size
            runBlocking {
                ctrl.quickPlace(
                    ReturnedHarvestCard(
                        item = HarvestItemDto(id = 201, sourceType = "todo", sourceId = 10, title = "Noop"),
                        inPool = true,
                        historyState = "returned",
                        stateText = "已退回",
                        canQuickPlace = true,
                        nextStartMin = 525,
                        nextSlotText = "08:45",
                    ),
                )
            }
            check(gw.calls.size == beforeCalls)
        }
    }

    private fun testReusedControllerMutateGuardsStaleSessionWrites() {
        checkCase("reused controller drops stale in-flight completeHarvest/returnHarvest/undo/mutate callbacks after syncSession") {
            runBlocking {
                // 1. Stale in-flight completeHarvestItem from account A must not leak receipt/lastUndoToken into account B
                val gate1 = CompletableDeferred<Unit>()
                val gw = FakeParityGateway().apply {
                    scheduleByToken["tok-a"] = ScheduleResponse(
                        blocks = listOf(ScheduleBlockDto(id = 10, title = "A Block", blockDate = "2026-12-20", startMin = 540, durationMin = 30, revision = 1)),
                    )
                    scheduleByToken["tok-b"] = ScheduleResponse(
                        blocks = listOf(ScheduleBlockDto(id = 20, title = "B Block", blockDate = "2026-12-20", startMin = 600, durationMin = 30, revision = 1)),
                    )
                    gatedMutationToken = "tok-a"
                    mutationGate = gate1
                }
                val ctrl = ParitySessionController(
                    initialSession = ParitySessionKey(loggedIn = true, generation = 1L, token = "tok-a"),
                    gateway = gw,
                    todayProvider = { "2026-12-20" },
                )
                val staleComplete = async(start = CoroutineStart.UNDISPATCHED) {
                    ctrl.completeHarvestItem(HarvestItemDto(id = 10, revision = 1, canReturn = true), "segment")
                }
                check(gw.calls.last() == "completeHarvest:tok-a:10:1:segment")
                ctrl.syncSession(ParitySessionKey(loggedIn = true, generation = 2L, token = "tok-b"))
                ctrl.load("schedule")
                ctrl.receipts[20L] = CompletionReceipt(555L, 2, "2026-12-20")
                ctrl.lastUndoToken = 555L
                val callsBeforeRelease = gw.calls.size

                gate1.complete(Unit)
                staleComplete.await()

                check(!ctrl.receipts.containsKey(10L))
                check(ctrl.receipts[20L]?.token == 555L)
                check(ctrl.lastUndoToken == 555L)
                check(ctrl.schedule.blocks.map { it.title } == listOf("B Block"))
                check(gw.calls.drop(callsBeforeRelease).none { it.contains("tok-a") })

                // 2. Stale in-flight returnHarvestItem from account A must not overwrite account B lastUndoToken
                val gate2 = CompletableDeferred<Unit>()
                gw.mutationGate = gate2
                ctrl.syncSession(ParitySessionKey(loggedIn = true, generation = 3L, token = "tok-a"))
                val staleReturn = async(start = CoroutineStart.UNDISPATCHED) {
                    ctrl.returnHarvestItem(HarvestItemDto(id = 10, revision = 1, canReturn = true))
                }
                check(gw.calls.last() == "returnHarvest:tok-a:10:1")
                ctrl.syncSession(ParitySessionKey(loggedIn = true, generation = 4L, token = "tok-b"))
                ctrl.lastUndoToken = 666L
                gate2.complete(Unit)
                staleReturn.await()
                check(ctrl.lastUndoToken == 666L)

                // 3. Stale in-flight undoLastAction from account A must not clear account B lastUndoToken/receipts
                val gate3 = CompletableDeferred<Unit>()
                gw.mutationGate = gate3
                ctrl.syncSession(ParitySessionKey(loggedIn = true, generation = 5L, token = "tok-a"))
                ctrl.lastUndoToken = 777L
                ctrl.receipts[10L] = CompletionReceipt(777L, 2, "2026-12-20")
                val staleUndo = async(start = CoroutineStart.UNDISPATCHED) { ctrl.undoLastAction() }
                check(gw.calls.last() == "undo:tok-a:777")
                ctrl.syncSession(ParitySessionKey(loggedIn = true, generation = 6L, token = "tok-b"))
                ctrl.lastUndoToken = 888L
                ctrl.receipts[20L] = CompletionReceipt(888L, 2, "2026-12-20")
                gate3.complete(Unit)
                staleUndo.await()
                check(ctrl.lastUndoToken == 888L)
                check(ctrl.receipts[20L]?.token == 888L)

                // 4. Stale in-flight generic mutate(mode, action, onSuccess) must not invoke onSuccess on new session
                val gate4 = CompletableDeferred<Unit>()
                gw.mutationGate = gate4
                ctrl.syncSession(ParitySessionKey(loggedIn = true, generation = 7L, token = "tok-a"))
                var onSuccessCalled = false
                val staleMutate = async(start = CoroutineStart.UNDISPATCHED) {
                    ctrl.mutate(
                        mode = "reminders",
                        action = { tk -> gw.enableScheduleReminders(tk, true) },
                        onSuccess = {
                            onSuccessCalled = true
                            ctrl.reminders = it
                        },
                    )
                }
                check(gw.calls.last() == "enableReminders:tok-a:true")
                ctrl.syncSession(ParitySessionKey(loggedIn = true, generation = 8L, token = "tok-b"))
                ctrl.reminders = ScheduleReminders(enabled = false)
                gate4.complete(Unit)
                staleMutate.await()
                check(!onSuccessCalled)
                check(!ctrl.reminders.enabled)

                // 5. Stale in-flight completeOrUndo (complete) must not leak into new session
                val gate5 = CompletableDeferred<Unit>()
                gw.mutationGate = gate5
                ctrl.syncSession(ParitySessionKey(loggedIn = true, generation = 9L, token = "tok-a"))
                val staleBlockComplete = async(start = CoroutineStart.UNDISPATCHED) {
                    ctrl.completeOrUndo(ScheduleBlockDto(id = 10, title = "A Block", blockDate = "2026-12-20", startMin = 540, durationMin = 30, done = false, revision = 1))
                }
                check(gw.calls.last() == "completeHarvest:tok-a:10:1:segment")
                ctrl.syncSession(ParitySessionKey(loggedIn = true, generation = 10L, token = "tok-b"))
                ctrl.receipts[20L] = CompletionReceipt(999L, 2, "2026-12-20")
                ctrl.lastUndoToken = 999L
                gate5.complete(Unit)
                staleBlockComplete.await()
                check(!ctrl.receipts.containsKey(10L))
                check(ctrl.receipts[20L]?.token == 999L)
                check(ctrl.lastUndoToken == 999L)
            }
        }
    }
}
