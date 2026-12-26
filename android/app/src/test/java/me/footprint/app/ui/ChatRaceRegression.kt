package me.footprint.app.ui

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import me.footprint.app.net.*
import me.footprint.app.net.ChatWebSocket.WsFrame
import me.footprint.app.ui.ChatSession.History

private fun msg(id: Long, sender: Long = 2) = ChatMessage(id, sender)
private fun snapshot(id: Long = 2, pair: Long? = 20, unread: Int = 0) =
    ChatResponse(ChatPartner(id), unread, listOf(msg(10, id)), pair)
private fun page(id: Long) = PartnerPageResponse(partner = UserDto(id, "user$id"))
private fun push(id: Long, unread: Int = 1, sender: Long = 2, pair: Long? = 20) =
    WsFrame("message", msg(id, sender), unread, pair)

internal suspend fun chatRaceRegression() = coroutineScope {
    fun <T> start(block: suspend () -> T) = async(start = CoroutineStart.UNDISPATCHED) { block() }

    for (chatFirst in listOf(true, false)) {
        var refresh = 0
        val chat = ChatSession { 1 }
        chat.load { snapshot() }
        val loader = PartnerPageLoader(chat)
        val chatGate = CompletableDeferred<ChatResponse>()
        val pageGate = CompletableDeferred<PartnerPageResponse>()
        suspend fun loadPage() = loader.load(chat.key(), { pageGate.await() }, { StatusResponse() },
            observe = { id, order -> if (chat.observe(id, order = order)) refresh++ })
        val history = start { chat.load { chatGate.await() } }
        val partner = start { loadPage() }
        suspend fun finishChat() { chatGate.complete(snapshot(3, 30)); history.await() }
        suspend fun finishPage() { pageGate.complete(page(3)); partner.await() }
        if (chatFirst) {
            finishChat()
            finishPage()
            check(loader.forKey(chat.key()) == null)
            loadPage() // LaunchedEffect(owner)
        } else {
            finishPage()
            finishChat()
            check(refresh == 1)
            chat.load { snapshot(3, 30) }
        }
        val shown = checkNotNull(loader.forKey(chat.key()))
        check(!shown.loading && shown.error == null && shown.page == page(3))
        check(chat.messages == listOf(msg(10, 3)))
        chat.open(3, shown.owner)
        check(chat.draft.value != null)
        println("PASS: concurrent partner and snapshot, chatFirst=$chatFirst, page and history retained")
    }

    var account = 1L
    var reloads = 0
    val chat = ChatSession(refresh = { reloads++ }) { account }
    val loader = PartnerPageLoader(chat)
    suspend fun loadPage(
        fetch: suspend () -> PartnerPageResponse = { page(2) },
        status: suspend () -> StatusResponse = { StatusResponse() },
    ) = loader.load(chat.key(), fetch, status, observe = { id, order -> chat.observe(id, order = order) })
    fun draft(id: Long = 2): ChatDraft {
        chat.open(id)
        return checkNotNull(chat.draft.value)
    }
    val initial = CompletableDeferred<ChatResponse>()
    val unknown = start { chat.load { initial.await() } }
    loadPage({ page(3) })
    val original = draft(3)
    original.input.value = "keep"
    initial.complete(snapshot())
    unknown.await()
    check(chat.active(original) && original.input.value == "keep" && chat.messages.isEmpty())
    chat.load { snapshot(3, 30) }
    check(chat.active(original) && chat.partner.value?.id == 3L)
    println("PASS: first page invalidates older unknown snapshot without erasing new draft")

    val error = CompletableDeferred<PartnerPageResponse>()
    val late404 = start { loadPage({ error.await() }) }
    chat.load { snapshot() }
    val status = CompletableDeferred<StatusResponse>()
    val lateStatus = start { loadPage(status = { status.await() }) }
    val ongoing = CompletableDeferred<PartnerPageResponse>()
    val current = start { loadPage({ ongoing.await() }) }
    error.completeExceptionally(ApiException("old", 404))
    late404.await()
    check(loader.forKey(chat.key())?.loading == true)
    ongoing.complete(page(2))
    current.await()
    status.complete(StatusResponse(partner = StatusPartner("user2", status = UserStatus(label = "old"))))
    lateStatus.await()
    check(loader.forKey(chat.key()) == PartnerPageLoader.Result(chat.key(), page(2), false))
    val staleStatusGate = CompletableDeferred<StatusResponse>()
    val staleStatus = start { loadPage(status = { staleStatusGate.await() }) }
    chat.load { snapshot(3, 30) }
    loadPage({ page(3) })
    staleStatusGate.complete(status.await())
    staleStatus.await()
    check(loader.forKey(chat.key())?.partnerStatus == null)
    println("PASS: stale 404, loading completion and status cannot overwrite newer page or switch")

    chat.load { snapshot() }
    val d = draft()
    val stale = CompletableDeferred<ChatResponse>()
    val late = start { chat.load { stale.await() } }
    loadPage()
    stale.complete(snapshot(3, 30))
    late.await()
    check(chat.active(d) && chat.partner.value?.id == 2L && reloads == 1)
    reloads = 0
    val notFound = CompletableDeferred<PartnerPageResponse>()
    var attempts = 0
    val lateError = start { loadPage({ if (++attempts == 1) notFound.await() else page(2) }) }
    chat.load { snapshot() }
    notFound.completeExceptionally(ApiException("stale", 404))
    lateError.await()
    check(attempts == 2 && loader.forKey(chat.key())?.page == page(2) && chat.active(d))
    val olderSnapshot = CompletableDeferred<ChatResponse>()
    val outdated = start { chat.load { olderSnapshot.await() } }
    chat.load { snapshot() }
    olderSnapshot.complete(snapshot(3, 30))
    outdated.await()
    check(chat.active(d) && chat.partner.value?.id == 2L && reloads == 0)
    println("PASS: newer same-partner confirmation fences older snapshot and 404 in both directions")

    val obsoletePair = CompletableDeferred<ChatResponse>()
    val oldPair = start { chat.load { obsoletePair.await() } }
    chat.observe(2, 20)
    obsoletePair.complete(snapshot(pair = 19))
    oldPair.await()
    check(chat.active(d) && reloads == 1)
    reloads = 0
    println("PASS: earlier snapshot cannot roll back a freshly confirmed pairId for the same partner")

    val delayed = CompletableDeferred<ChatResponse>()
    val oldSnapshot = start { chat.load { delayed.await() } }
    check(chat.more(d) { error("offline") } == History.RETRY)
    check(chat.more(d) { check(it == ChatTarget(2, 20)); listOf(msg(9)) } == History.ADDED)
    check(chat.more(d) { emptyList() } == History.END)
    println("PASS: history failure is retryable, only empty success ends pagination")

    d.input.value = "first"
    val ack = CompletableDeferred<ChatMessage>()
    val sending = start { chat.send(d) { text, target ->
        check(text == "first" && target == ChatTarget(2, 20))
        ack.await()
    } }
    check(d.sending.value && draft() === d)
    var duplicates = 0
    chat.send(d) { _, _ -> duplicates++; msg(99, 1) }
    check(duplicates == 0 && d.sending.value)
    d.input.value = "next"
    chat.push(chat.key(), push(13, 2), 1)
    chat.push(chat.key(), push(12), 1)
    chat.push(chat.key(), push(13, 1), 1)
    chat.push(chat.key(), WsFrame("pair_message", msg(11, 1), null, 20), 1)
    ack.complete(msg(11, 1))
    check(sending.await() == null && d.input.value == "next" && !d.sending.value)
    delayed.complete(snapshot())
    oldSnapshot.await()
    check(chat.messages.map { it.id } == (9L..13L).toList() && chat.unread.value == 2)
    println("PASS: delayed snapshot preserves pagination, send, duplicate and reversed pushes, badge and new input")

    chat.show(d)
    chat.read(d, 13) { error("offline") }
    check(chat.unread.value == 2)
    val readGate = CompletableDeferred<Unit>()
    val reading = start { chat.read(d, 13) { check(it == ChatTarget(2, 20)); readGate.await() } }
    chat.close(d)
    chat.push(chat.key(), push(14), 1)
    readGate.complete(Unit)
    reading.await()
    check(chat.unread.value == 1)
    val reopened = draft()
    chat.show(reopened)
    chat.read(reopened, 14) {}
    chat.push(chat.key(), push(14), 1)
    check(chat.unread.value == 0)
    println("PASS: failed and delayed read respect successful boundary and newer unread after close")

    val frame = Api.json.decodeFromString(WsFrame.serializer(),
        """{"type":"pair_message","pairId":20,"message":{"id":14,"senderId":2},"unread":1}""")
    check(frame == push(14).copy(type = "pair_message"))
    val previous = chat.key()
    chat.push(previous, push(15, sender = 3), 1)
    check(chat.checking && reloads == 1 && chat.messages.last().id == 14L)
    reopened.input.value = "private"
    check(chat.send(reopened) { _, _ -> error("wrong recipient") } != null)
    chat.load { snapshot() }
    val lateHistory = CompletableDeferred<List<ChatMessage>>()
    val pending = start { chat.more(reopened) { lateHistory.await() } }
    chat.push(previous, push(16, pair = 21).copy(type = "pair_message"), 1)
    check(chat.checking && chat.messages.last().id == 14L)
    chat.load { snapshot(pair = 21) }
    chat.open(2, previous)
    chat.push(previous, push(18), 1)
    lateHistory.complete(listOf(msg(7)))
    check(pending.await() == null && chat.messages == listOf(msg(10)) && chat.draft.value == null)
    val fresh = draft()
    chat.push(chat.key(), push(19, pair = 21).copy(type = "pair_message"), 1)
    check(chat.messages.last().id == 19L && fresh.input.value.isEmpty())
    println("PASS: foreign sender blocked, same-user re-pair drops old draft, button, socket and history")

    for (action in listOf("send", "read", "history")) {
        chat.load { snapshot() }
        val active = draft()
        active.input.value = "private"
        chat.show(active)
        var calls = 0
        val before = reloads
        fun conflict(): Nothing {
            calls++
            throw ApiException("changed", 409, "CHAT_PAIR_CHANGED")
        }
        when (action) {
            "send" -> chat.send(active) { _, _ -> conflict() }
            "read" -> chat.read(active, 10) { conflict() }
            else -> chat.more(active) { conflict() }
        }
        check(chat.draft.value == null && chat.messages.isEmpty() && calls == 1 && reloads == before + 1)
    }
    println("PASS: send/read/history conflicts clear identity and refresh once without replay")

    chat.observe(2, 20)
    chat.load { snapshot(pair = null) }
    chat.push(chat.key(), push(11, pair = null), 1)
    check(chat.messages.last().id == 11L && !chat.checking)
    chat.reset()
    chat.load { snapshot(pair = null) }
    val legacy = draft()
    chat.push(chat.key(), push(11, pair = null), 1)
    check(chat.messages.last().id == 11L)
    chat.push(chat.key(), push(12, pair = null).copy(type = "pair_message"), 1)
    check(chat.messages.last().id == 11L && chat.checking)
    chat.load { snapshot(pair = null) }
    val lateSend = CompletableDeferred<ChatMessage>()
    legacy.input.value = "old"
    val oldPost = start { chat.send(legacy) { _, target ->
        check(target == ChatTarget(2, null))
        lateSend.await()
    } }
    val oldKey = chat.key()
    account++
    chat.reset()
    chat.load { snapshot(3, 30) }
    chat.push(oldKey, push(12, pair = null), 1)
    lateSend.completeExceptionally(ApiException("changed", 409, "CHAT_PAIR_CHANGED"))
    check(oldPost.await() == null && chat.messages == listOf(msg(10, 3)))
    println("PASS: legacy message allowed, unbound pair_message rejected, late 409 and WS after login ignored")
}
