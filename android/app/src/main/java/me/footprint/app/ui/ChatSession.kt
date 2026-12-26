package me.footprint.app.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import me.footprint.app.net.ApiException
import me.footprint.app.net.ChatMessage
import me.footprint.app.net.ChatPartner
import me.footprint.app.net.ChatResponse
import me.footprint.app.net.ChatTarget
import me.footprint.app.net.ChatWebSocket.WsFrame

/** 登录、搭档和配对变化使旧请求与旧按钮失效。主线程串行提交。 */
internal class ChatSession(
    private val reconnect: () -> Unit = {},
    private val refresh: () -> Unit = {},
    private val markRead: (ChatDraft, Long) -> Unit = { _, _ -> },
    private val generation: () -> Long,
) {
    data class Key(val generation: Long, val revision: Long)
    private var revision by mutableStateOf(0L)
    private var account = generation()
    private var known = false
    private var partnerId: Long? = null
    private var pairId: Long? = null
    private var legacySnapshot = false
    private var observation = 0L
    private var confirmed = 0L
    private var confirmedPair = 0L
    private var snapshotSerial = 0L
    private var historySerial = 0L
    private var readThrough = 0L
    private var unreadThrough = 0L
    private var badgeVersion = 0L
    private val badge = MutableStateFlow(0)
    val unread = badge.asStateFlow()
    val draft = mutableStateOf<ChatDraft?>(null)
    var visible: ChatDraft? = null
        private set
    var messages by mutableStateOf(emptyList<ChatMessage>())
        private set
    private val chatPartner = MutableStateFlow<ChatPartner?>(null)
    val partner = chatPartner.asStateFlow()
    var loaded by mutableStateOf(false)
        private set
    var checking by mutableStateOf(false)
        private set
    var loadFailed by mutableStateOf(false)
        private set

    fun key() = Key(account, revision)
    fun current(request: Key) = request.generation == generation() && request == key()

    fun reset() {
        account = generation()
        revision++
        known = false
        partnerId = null
        pairId = null
        legacySnapshot = false
        draft.value = null
        visible = null
        messages = emptyList()
        chatPartner.value = null
        loaded = false
        checking = false
        loadFailed = false
        readThrough = 0L
        unreadThrough = 0L
        badge.value = 0
    }

    // 即使新请求确认的仍是同一人，先发出的旧请求也不能再切到另一人。
    fun beginObservation() = ++observation

    fun superseded(order: Long, id: Long?, pair: Long? = null) =
        (order < confirmed && id != partnerId) ||
            (order < confirmedPair && pair != null && pair != pairId)

    // 搭档页无 pairId，不能覆盖快照已确认的配对。
    fun observe(id: Long?, pair: Long? = null, order: Long = beginObservation()): Boolean {
        if (!current(key()) || superseded(order, id, pair)) return false
        confirmed = maxOf(confirmed, order)
        if (pair != null) confirmedPair = maxOf(confirmedPair, order)
        val changed = !known || partnerId != id ||
            (pair != null && pair != pairId && (loaded || pairId != null))
        if (changed) reset()
        known = true
        partnerId = id
        if (pair != null) pairId = pair
        if (changed) reconnect()
        return changed
    }

    fun open(id: Long, owner: Key = key()) {
        if (current(owner) && id > 0 && partnerId == id && draft.value == null) {
            draft.value = ChatDraft(owner)
        }
    }

    fun active(d: ChatDraft) = current(d.owner) && draft.value === d

    fun show(d: ChatDraft) {
        if (active(d)) visible = d
    }

    fun hide(d: ChatDraft) {
        if (visible === d) visible = null
    }

    fun close(d: ChatDraft) {
        hide(d)
        if (active(d)) draft.value = null
    }

    private fun target(d: ChatDraft): ChatTarget? {
        if (!active(d) || !loaded || checking) return null
        return ChatTarget(partnerId ?: return null, pairId)
    }

    private fun merge(items: List<ChatMessage>) {
        if (items.isEmpty()) return
        messages = (messages + items).distinctBy { it.id }.sortedBy { it.id }
    }

    private fun setBadge(count: Int, through: Long) {
        unreadThrough = through
        badge.value = count.coerceAtLeast(0)
        badgeVersion++
    }

    suspend fun load(fetch: suspend () -> ChatResponse) {
        val owner = key()
        val order = beginObservation()
        val serial = ++snapshotSerial
        val version = badgeVersion
        fun latest() = current(owner) && serial == snapshotSerial
        loadFailed = false
        val result = try {
            fetch().also {
                require(it.partner == null || it.partner.id > 0)
                require(it.pairId == null || it.pairId > 0)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            if (latest()) loadFailed = true
            return
        }
        if (!latest()) return
        val id = result.partner?.id
        if (superseded(order, id, result.pairId)) {
            refresh()
            return
        }
        val changed = observe(id, result.pairId, order)
        legacySnapshot = result.pairId == null
        chatPartner.value = result.partner
        loaded = true
        checking = false
        if (id == null) return
        merge(result.messages)
        val end = result.messages.maxOfOrNull { it.id } ?: 0L
        // 快照发出后发生已读或新推送时，不让旧计数覆盖增量。
        if (changed || (end >= unreadThrough && version == badgeVersion)) {
            setBadge(if (end <= readThrough) 0 else result.unread, end)
        }
        val last = messages.lastOrNull()?.id ?: return
        visible?.takeIf(::active)?.let { markRead(it, last) }
    }

    fun push(owner: Key, frame: WsFrame, myId: Long?) {
        if (!current(owner) || frame.type !in listOf("message", "pair_message")) return
        val m = frame.message ?: return
        val incoming = frame.unread != null
        val senderOk = if (incoming) m.senderId == partnerId
            else m.senderId != partnerId && m.senderId == myId
        // /pair/status 可能早已提供 pairId，但旧版 /chat 和 message 均不携带它。
        val samePair = if (frame.pairId == null) frame.type == "message" && legacySnapshot
            else frame.pairId > 0 && frame.pairId == pairId
        if (!loaded || partnerId == null || !senderOk || !samePair) {
            // 推送不能切换会话。等待快照确认，期间暂停发信、翻页和已读。
            checking = true
            snapshotSerial++
            refresh()
            return
        }
        merge(listOf(m))
        if (incoming && m.id > unreadThrough && m.id > readThrough) {
            setBadge(checkNotNull(frame.unread), m.id)
            visible?.takeIf(::active)?.let { markRead(it, m.id) }
        }
    }

    private fun conflict(owner: Key, e: Exception): Boolean {
        if (e is CancellationException) throw e
        if (!current(owner)) return true
        if (e !is ApiException || e.code != 409 || e.serverCode != "CHAT_PAIR_CHANGED") return false
        reset()
        reconnect()
        refresh() // 仅刷新身份，禁止重放请求。
        return true
    }

    enum class History { ADDED, END, RETRY }

    suspend fun more(d: ChatDraft, fetch: suspend (ChatTarget) -> List<ChatMessage>): History? {
        val to = target(d) ?: return if (active(d)) History.RETRY else null
        val serial = ++historySerial
        val older = try {
            fetch(to)
        } catch (e: Exception) {
            if (serial != historySerial || conflict(d.owner, e) || !active(d)) return null
            return History.RETRY
        }
        if (!active(d) || serial != historySerial) return null
        merge(older)
        return if (older.isEmpty()) History.END else History.ADDED
    }

    suspend fun send(d: ChatDraft, post: suspend (String, ChatTarget) -> ChatMessage): String? {
        val text = d.input.value.trim()
        if (text.isEmpty() || !active(d) || d.sending.value) return null
        val to = target(d) ?: return "请先刷新聊天记录"
        d.sending.value = true
        try {
            val message = post(text, to)
            if (current(d.owner)) merge(listOf(message))
            if (active(d) && d.input.value.trim() == text) d.input.value = ""
        } catch (e: Exception) {
            if (!conflict(d.owner, e) && active(d)) return e.message ?: "发送失败"
        } finally {
            if (active(d)) d.sending.value = false
        }
        return null
    }

    suspend fun read(d: ChatDraft, through: Long, post: suspend (ChatTarget) -> Unit) {
        val to = target(d) ?: return
        if (visible !== d || through <= readThrough) return
        try {
            post(to)
        } catch (e: Exception) {
            conflict(d.owner, e)
            return
        }
        if (!current(d.owner) || through <= readThrough) return
        readThrough = through
        val newer = messages.count { it.senderId == to.partnerId && it.id > through }
        setBadge(minOf(badge.value, newer), maxOf(unreadThrough, through))
    }
}
