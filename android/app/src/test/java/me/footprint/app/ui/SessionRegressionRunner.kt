package me.footprint.app.ui

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import me.footprint.app.net.*

/** JVM 入口，使用模拟网关，不需要 Android 设备或测试账号。 */
object SessionRegressionRunner {
    @JvmStatic
    fun main(args: Array<String>) = runBlocking {
        chatRaceRegression()
        val checked = Todo(GoalRef(1), dueToday = true, checked = CheckedInfo(id = 7, points = 23))
        val before = HomeResponse(balance = 23, monthPoints = 23, todos = listOf(checked))
        val after = before.copy(balance = 0, todos = listOf(checked.copy(checked = null)))
        var account = 1L
        val chat = ChatSession { account }
        chat.observe(2)
        chat.open(2)
        val draft = checkNotNull(chat.draft.value)
        draft.input.value = "你好你好"
        draft.sending.value = true
        check(!chat.observe(2) && chat.draft.value === draft && draft.sending.value)
        chat.draft.value = null
        chat.open(2)
        check(chat.draft.value?.input?.value == "")
        println("PASS: rotation retains the same chat draft and pending send, closing discards both")
        var pendingChat = CompletableDeferred<Unit>()
        fun lateReply() = async(start = CoroutineStart.UNDISPATCHED) {
            val key = chat.key()
            pendingChat.await()
            chat.current(key)
        }
        val oldPartner = lateReply()
        check(chat.observe(null) && chat.draft.value == null)
        chat.observe(2)
        chat.open(2)
        pendingChat.complete(Unit)
        check(!oldPartner.await())
        pendingChat = CompletableDeferred()
        val oldAccount = lateReply()
        account++
        pendingChat.complete(Unit)
        check(!oldAccount.await())
        chat.reset()
        check(chat.draft.value == null)
        println("PASS: stale chat responses after unpair, re-pair or account switch are ignored")
        var generation = 1L
        var fetch: suspend () -> HomeResponse = { before }
        var revoke: suspend () -> Boolean = { true }
        var posts = 0
        var expired = 0
        val state = HomeState({ generation }, { fetch() }, { _, _ ->
            posts++
            revoke()
        }, { expired++ })
        state.load("a", generation)
        check(state.home.value == before)
        val stale = CompletableDeferred<HomeResponse>()
        fetch = { stale.await() }
        val oldRead = async(start = CoroutineStart.UNDISPATCHED) { state.load("a", generation) }
        val pending = CompletableDeferred<Boolean>()
        revoke = { pending.await() }
        var confirmed = false
        val write = async(start = CoroutineStart.UNDISPATCHED) {
            state.revokeCheckin("a", generation, 7) {
                check(it == null && state.home.value == null)
                confirmed = true
            }
        }
        state.revokeCheckin("a", generation, 7) { check(it != null) }
        check(posts == 1 && !confirmed && state.home.value == before)
        fetch = { after }
        pending.complete(true)
        write.await()
        stale.complete(before)
        oldRead.await()
        state.revokeCheckin("a", generation, 7) { check(it != null) }
        check(posts == 1)
        check(confirmed && state.home.value == after && state.error.value == null)
        println("PASS: single revoke, 23 to 0, checked to pending, month unchanged, stale read ignored")

        fetch = { throw ApiException("offline") }
        state.revokeCheckin("a", generation, 8) { check(it == null) }
        check(state.home.value == null && state.error.value == "offline")
        fetch = { after.copy(balance = 41) }
        state.load("a", generation)
        check(posts == 2 && state.home.value?.balance == 41 && state.error.value == null)
        revoke = { throw ApiException("denied", 400) }
        state.revokeCheckin("a", generation, 9) { check(it == "denied") }
        check(state.home.value?.balance == 41)
        println("PASS: failed read retries only GET and uses server balance, rejected revoke preserves state")

        val late = CompletableDeferred<Boolean>()
        revoke = { late.await() }
        val oldWrite = async(start = CoroutineStart.UNDISPATCHED) {
            state.revokeCheckin("a", generation, 9) { error("old callback") }
        }
        check(posts == 4)
        generation++
        state.clear()
        state.load("b", generation)
        late.completeExceptionally(ApiException("expired", 401))
        oldWrite.await()
        check(expired == 0 && state.home.value?.balance == 41)
        fetch = { throw ApiException("expired", 401) }
        state.load("b", generation)
        check(expired == 1)
        println("PASS: old 401 after switch is ignored, active 401 expires the session")

        val day = "2026-12-25"
        val block = ScheduleBlockDto(12, blockDate = day, revision = 3)
        val gateway = FakeParityGateway().apply {
            scheduleByToken["a"] = ScheduleResponse(listOf(block))
            scheduleByToken["b"] = ScheduleResponse(listOf(block.copy(id = 20)))
        }
        val login = ParitySessionKey(true, 1, "a")
        var undoError: ApiException? = null
        var delayedRead: CompletableDeferred<ScheduleResponse>? = null
        val controller = ParitySessionController(login, object : ParityGateway by gateway {
            override suspend fun undoSchedule(token: String, receipt: Long) {
                undoError?.let { throw it }
                gateway.undoSchedule(token, receipt)
            }
            override suspend fun getSchedule(token: String, date: String): ScheduleResponse =
                delayedRead?.await() ?: gateway.getSchedule(token, date)
        }, todayProvider = { day })
        val frozen = CompletableDeferred<ScheduleResponse>()
        delayedRead = frozen
        val oldSchedule = async(start = CoroutineStart.UNDISPATCHED) { controller.load("schedule") }
        delayedRead = null
        controller.completeOrUndo(block)
        controller.blockEditor = block
        controller.closeEditors()
        check(!controller.syncSession(login))
        controller.load("schedule")
        frozen.complete(ScheduleResponse(listOf(block)))
        oldSchedule.await()
        val done = controller.schedule.blocks.single()
        check(controller.blockEditor == null && controller.canUndo(done) && controller.lastUndoToken == 900L)
        println("PASS: page exit and reentry retain the server receipt and ignore stale same-session schedule")

        val gate = CompletableDeferred<Unit>()
        gateway.gatedMutationToken = "a"
        gateway.mutationGate = gate
        val undo = async(start = CoroutineStart.UNDISPATCHED) { controller.completeOrUndo(done) }
        controller.closeEditors()
        controller.load("schedule")
        controller.undoLastAction()
        gate.complete(Unit)
        undo.await()
        controller.undoLastAction()
        controller.completeOrUndo(done)
        check(gateway.calls.filter { it.startsWith("undo:") } == listOf("undo:a:900"))
        check(!controller.schedule.blocks.single().done && controller.receipts.isEmpty() && controller.lastUndoToken == null)
        println("PASS: concurrent and repeated block/last undo submit exactly once")

        controller.completeOrUndo(controller.schedule.blocks.single())
        undoError = ApiException("offline")
        controller.undoLastAction()
        check(controller.lastUndoToken == 901L && controller.error == "offline")
        undoError = ApiException("conflict", 409)
        controller.undoLastAction()
        check(controller.error == "conflict" && controller.schedule.blocks.single().done)
        check(controller.receipts.isEmpty() && controller.lastUndoToken == null)
        check(!controller.canUndo(controller.schedule.blocks.single()))
        println("PASS: transport error permits retry, conflict drops receipt and refreshes without local undo")

        gateway.scheduleByToken["a"] = ScheduleResponse(listOf(block))
        controller.completeOrUndo(block)
        gateway.scheduleByToken["a"] = ScheduleResponse(listOf(done.copy(revision = 6)))
        controller.load("schedule")
        check(controller.lastUndoToken == null && controller.receipts.isEmpty())
        controller.returnHarvestItem(HarvestItemDto(id = 13, revision = 1, canReturn = true))
        controller.closeEditors()
        controller.load("schedule")
        check(controller.lastUndoToken == 903L)
        controller.syncSession(ParitySessionKey(true, 2, "b"))
        check(controller.lastUndoToken == null && controller.receipts.isEmpty())
        controller.load("schedule")
        controller.completeOrUndo(controller.schedule.blocks.single())
        check(controller.lastUndoToken == 904L && controller.canUndo(controller.schedule.blocks.single()))
        controller.syncSession(ParitySessionKey(false, 3, null))
        check(controller.lastUndoToken == null && controller.receipts.isEmpty())
        controller.syncSession(ParitySessionKey(true, 4, "a"))
        controller.load("schedule")
        check(!controller.canUndo(controller.schedule.blocks.single()) && controller.lastUndoToken == null)
        println("PASS: revision change, switch, logout and relogin never reuse or reconstruct receipts")

        gateway.nextUndoToken = 0
        gateway.scheduleByToken["a"] = ScheduleResponse(listOf(block))
        controller.completeOrUndo(block)
        check(controller.error != null && controller.lastUndoToken == null && controller.receipts.isEmpty())
        controller.load("schedule")
        val unowned = controller.schedule.blocks.single()
        check(unowned.done && !controller.canUndo(unowned))
        val calls = gateway.calls.size
        controller.completeOrUndo(unowned)
        controller.undoLastAction()
        check(gateway.calls.size == calls)
        println("PASS: invalid receipt cannot enable undo or make a request for a completed block")
    }
}
