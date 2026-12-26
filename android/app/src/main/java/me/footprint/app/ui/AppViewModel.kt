package me.footprint.app.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import me.footprint.app.net.Api
import me.footprint.app.net.ApiException
import me.footprint.app.net.AppUsage
import me.footprint.app.net.ChatMessage
import me.footprint.app.net.ChatPartner
import me.footprint.app.net.ChatWebSocket
import me.footprint.app.net.HallState
import me.footprint.app.net.PairStatus
import me.footprint.app.net.PairInviteResult
import me.footprint.app.net.PartnerResponse
import me.footprint.app.net.Session
import me.footprint.app.net.UserDto
import me.footprint.app.usage.UsageAccess
import me.footprint.app.usage.UsageCollector
import me.footprint.app.usage.UsageReporter
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * 全局状态：登录态 + 首页数据。
 * 只有一个 ViewModel（M1 只有登录页/主页两个界面），不做更细的拆分。
 */
class AppViewModel(app: Application) : AndroidViewModel(app) {

    // ---------------- 登录 ----------------

    data class LoginState(
        val username: String = "",
        val busy: Boolean = false,
        val error: String? = null,
    )

    private val _login = MutableStateFlow(LoginState())
    val login: StateFlow<LoginState> = _login.asStateFlow()

    // ---------------- 注册 ----------------

    data class RegisterState(
        val username: String = "",
        val avatar: String = "🐱",
        val busy: Boolean = false,
        val error: String? = null,
    )

    private val _register = MutableStateFlow(RegisterState())
    val register: StateFlow<RegisterState> = _register.asStateFlow()

    // ---------------- 认证入口（访客点「登录/注册」跳转） ----------------

    /** null = 不显示认证页；"login" / "register" = 显示对应认证页 */
    private val _authMode = MutableStateFlow<String?>(null)
    val authMode: StateFlow<String?> = _authMode.asStateFlow()

    fun showAuth(mode: String) {
        _authMode.value = mode
    }

    fun closeAuth() {
        _authMode.value = null
    }

    // ---------------- 会话 ----------------

    private val _loggedIn = MutableStateFlow(Session.isLoggedIn(app))
    val loggedIn: StateFlow<Boolean> = _loggedIn.asStateFlow()

    /** 会话代数：登录、登出或直接切换账号都会递增，供 ParityScreen 等按会话重置状态 */
    val sessionGeneration: StateFlow<Long> = Session.generationFlow

    private fun scheduleKey(): ParitySessionKey {
        val token = Session.token(getApplication())
        return ParitySessionKey(token != null, Session.generation, token)
    }

    internal val schedule = ParitySessionController(scheduleKey(), onUnauthorized = ::expireLocalSession)

    /** 切页不能取消已送出的完成或撤销，否则服务端已写入，客户端却拿不到回执。 */
    internal fun runSchedule(key: ParitySessionKey, action: suspend ParitySessionController.() -> Unit) {
        viewModelScope.launch {
            if (key == schedule.sessionKey && key.generation == Session.generation) schedule.action()
        }
    }

    private val _myName = MutableStateFlow(Session.username(app).orEmpty())
    val myName: StateFlow<String> = _myName.asStateFlow()

    /** 使用情况访问权限：每次回到前台都要重新查（用户可能刚从系统设置回来） */
    private val _granted = MutableStateFlow(UsageAccess.isGranted(app))
    val granted: StateFlow<Boolean> = _granted.asStateFlow()

    // ---------------- 首页 ----------------

    /** 本人今天的本地采集结果；null = 还没采集过 */
    private val _mine = MutableStateFlow<UsageCollector.UsageSnapshot?>(null)
    val mine: StateFlow<UsageCollector.UsageSnapshot?> = _mine.asStateFlow()

    /** 对方数据；null = 还没拉过 */
    private val _partner = MutableStateFlow<PartnerResponse?>(null)
    val partner: StateFlow<PartnerResponse?> = _partner.asStateFlow()

    /** 本人上报状态提示（"已同步"/"未同步，下次进前台重试"） */
    private val _syncNote = MutableStateFlow<String?>(null)
    val syncNote: StateFlow<String?> = _syncNote.asStateFlow()

    private val _refreshing = MutableStateFlow(false)
    val refreshing: StateFlow<Boolean> = _refreshing.asStateFlow()

    private val _loadError = MutableStateFlow<String?>(null)
    val loadError: StateFlow<String?> = _loadError.asStateFlow()

    private val homeState = HomeState({ Session.generation }, Api::getHome, Api::revoke, ::expireLocalSession)
    val home = homeState.home
    val homeError = homeState.error

    fun retryHome() = reloadHome(Session.generation, changed = false)

    internal fun reloadHome(generation: Long, changed: Boolean = true) {
        val token = Session.token(getApplication()) ?: return
        viewModelScope.launch { homeState.load(token, generation, changed) }
    }

    internal fun revokeCheckin(generation: Long, id: Long, onResult: (String?) -> Unit) {
        val token = Session.token(getApplication()) ?: return
        viewModelScope.launch { homeState.revokeCheckin(token, generation, id, onResult) }
    }

    // ---------------- 打卡 / 积分（与 Web 版同一套后端） ----------------

    /** 打卡进行中（防止连点） */
    private val _checkinBusy = MutableStateFlow<Long?>(null)
    val checkinBusy: StateFlow<Long?> = _checkinBusy.asStateFlow()

    /** 一次性的提示消息（打卡成功/失败），UI 显示后清空 */
    private val _toast = MutableStateFlow<String?>(null)
    val toast: StateFlow<String?> = _toast.asStateFlow()

    fun consumeToast() {
        _toast.value = null
    }

    // ---------------- 搭子私聊 ----------------

    private val _chatMessages = MutableStateFlow<List<ChatMessage>>(emptyList())
    val chatMessages: StateFlow<List<ChatMessage>> = _chatMessages.asStateFlow()

    private val _chatUnread = MutableStateFlow(0)
    val chatUnread: StateFlow<Int> = _chatUnread.asStateFlow()

    private val _chatPartner = MutableStateFlow<ChatPartner?>(null)
    val chatPartner: StateFlow<ChatPartner?> = _chatPartner.asStateFlow()

    /** 聊天数据是否已加载过（ChatScreen 据此区分「加载中」与「真的没消息」） */
    private val _chatLoaded = MutableStateFlow(false)
    val chatLoaded: StateFlow<Boolean> = _chatLoaded.asStateFlow()

    internal val chat = ChatSession { Session.generation }

    private fun clearChat() {
        chatOpen = false
        _chatMessages.value = emptyList()
        _chatUnread.value = 0
        _chatPartner.value = null
        _chatLoaded.value = false
    }

    internal fun observeChatPartner(id: Long?) {
        if (chat.observe(id)) {
            clearChat()
            connectChatWs()
        }
    }

    private var chatWs: ChatWebSocket? = null

    private fun connectChatWs() {
        val token = Session.token(getApplication()) ?: return
        val key = chat.key()
        chatWs?.disconnect()
        chatWs = ChatWebSocket(
            onMessage = { m, unread ->
                viewModelScope.launch {
                    if (!chat.current(key)) return@launch
                    val list = _chatMessages.value
                    if (list.none { it.id == m.id }) {
                        _chatMessages.value = list + m
                    }
                    // 未读数只在「发给搭档」的推送里带；同步自己其它端不带，不动红点
                    if (unread != null) {
                        if (chatOpen) {
                            // 聊天页正开着，直接标记已读，不亮红点
                            markChatRead(m.id)
                        } else {
                            _chatUnread.value = unread
                        }
                    }
                }
            },
            onAuthFailed = {
                viewModelScope.launch {
                    if (chat.current(key)) expireLocalSession()
                }
            },
        )
        chatWs?.connect(token)
    }

    private fun disconnectChatWs() {
        chatWs?.disconnect()
        chatWs = null
    }

    /** 拉取聊天历史 + 未读数（打开 ChatScreen 时 / 登录后调用）。
     *  对齐 Web：打开聊天即向服务端标记已读，且不要把未读数写回红点。 */
    fun loadChat() {
        val token = Session.token(getApplication()) ?: return
        val key = chat.key()
        viewModelScope.launch {
            try {
                val r = Api.getChat(token)
                if (!chat.current(key)) return@launch
                observeChatPartner(r.partner?.id)
                _chatPartner.value = r.partner
                _chatMessages.value = r.messages
                _chatLoaded.value = true
                if (chatOpen) {
                    // 聊天页开着：按 Web chat.js:54 清服务端未读 + 本地红点
                    val maxId = r.messages.maxOfOrNull { it.id }
                    markChatRead(maxId)
                } else {
                    _chatUnread.value = r.unread
                }
            } catch (e: Exception) {
                // 失败不打断已有数据，静默
            }
        }
    }

    /** 滚到顶加载更早的历史（对齐 Web chat.js 的 ?before=&limit=40 分页） */
    fun loadChatMore(before: Long, onDone: (Int) -> Unit = {}) {
        val key = chat.key()
        val token = Session.token(getApplication()) ?: return
        viewModelScope.launch {
            try {
                val older = Api.getChatMessages(token, before)
                if (!chat.current(key)) return@launch
                if (older.isNotEmpty()) {
                    val cur = _chatMessages.value
                    val known = cur.map { it.id }.toHashSet()
                    _chatMessages.value = older.filter { it.id !in known } + cur
                }
                onDone(older.size)
            } catch (e: Exception) {
                if (chat.current(key)) onDone(0)
            }
        }
    }

    /** 发消息；成功回调 null，失败回调错误文案 */
    fun sendChatMessage(content: String, onDone: (String?) -> Unit) {
        val key = chat.key()
        val token = Session.token(getApplication()) ?: return
        val text = content.trim()
        if (text.isEmpty()) return
        viewModelScope.launch {
            try {
                val m = Api.sendChatMessage(token, text)
                if (!chat.current(key)) return@launch
                val list = _chatMessages.value
                if (list.none { it.id == m.id }) {
                    _chatMessages.value = list + m
                }
                onDone(null)
            } catch (e: Exception) {
                if (chat.current(key)) onDone(e.message ?: "发送失败")
            }
        }
    }

    /** 标记搭档发来的消息已读（打开 ChatScreen 后把红点清掉） */
    fun markChatRead(upToId: Long?) {
        val key = chat.key()
        val token = Session.token(getApplication()) ?: return
        viewModelScope.launch {
            try {
                Api.markChatRead(token, upToId)
            } catch (e: Exception) {
                // 静默
            } finally {
                if (chat.current(key)) _chatUnread.value = 0
            }
        }
    }

    /** 本地直接清未读红点（无需等网络） */
    fun clearChatUnread() {
        _chatUnread.value = 0
    }

    /** 聊天页是否处于打开状态（打开时收到推送直接已读、不亮红点） */
    private var chatOpen = false

    fun setChatOpen(open: Boolean) {
        chatOpen = open
        if (open) _chatUnread.value = 0
    }

    // ---------------- 匹配大厅 ----------------

    private val _hall = MutableStateFlow<HallState?>(null)
    val hall: StateFlow<HallState?> = _hall.asStateFlow()

    /** 拉取大厅全部状态（我的发布 + 收/发邀请 + 列表） */
    fun loadHall() {
        val token = Session.token(getApplication()) ?: return
        viewModelScope.launch {
            try {
                _hall.value = Api.getHall(token)
            } catch (e: Exception) {
                // 静默：大厅拿不到数据就保持旧状态
            }
        }
    }

    fun publishHall(note: String, onDone: (String?) -> Unit) {
        val token = Session.token(getApplication()) ?: return
        viewModelScope.launch {
            try {
                Api.publishHall(token, note)
                _hall.value = Api.getHall(token)
                onDone(null)
            } catch (e: Exception) {
                onDone(e.message ?: "发布失败")
            }
        }
    }

    fun withdrawHall(onDone: (String?) -> Unit) {
        val token = Session.token(getApplication()) ?: return
        viewModelScope.launch {
            try {
                Api.withdrawHall(token)
                _hall.value = Api.getHall(token)
                onDone(null)
            } catch (e: Exception) {
                onDone(e.message ?: "撤回失败")
            }
        }
    }

    fun inviteHall(toUserId: Long, onDone: (String?) -> Unit) {
        val token = Session.token(getApplication()) ?: return
        viewModelScope.launch {
            try {
                Api.inviteHall(token, toUserId)
                _hall.value = Api.getHall(token)
                onDone(null)
            } catch (e: Exception) {
                onDone(e.message ?: "邀请失败")
            }
        }
    }

    /** 接受邀请并组队；成功后刷新首页/搭档数据 */
    fun acceptHallInvite(id: Long, onDone: (String?) -> Unit) {
        val token = Session.token(getApplication()) ?: return
        viewModelScope.launch {
            try {
                Api.acceptHallInvite(token, id)
                _hall.value = null
                onDone(null)
                refreshAll()
            } catch (e: Exception) {
                onDone(e.message ?: "接受失败")
            }
        }
    }

    fun declineHallInvite(id: Long, onDone: (String?) -> Unit) {
        val token = Session.token(getApplication()) ?: return
        viewModelScope.launch {
            try {
                Api.declineHallInvite(token, id)
                _hall.value = Api.getHall(token)
                onDone(null)
            } catch (e: Exception) {
                onDone(e.message ?: "操作失败")
            }
        }
    }

    fun cancelHallInvite(id: Long, onDone: (String?) -> Unit) {
        val token = Session.token(getApplication()) ?: return
        viewModelScope.launch {
            try {
                Api.cancelHallInvite(token, id)
                _hall.value = Api.getHall(token)
                onDone(null)
            } catch (e: Exception) {
                onDone(e.message ?: "操作失败")
            }
        }
    }

    // ---------------- 邀请码配对（对齐 Web「我的 → 我的搭档」） ----------------

    private val _pairStatus = MutableStateFlow<PairStatus?>(null)
    val pairStatus: StateFlow<PairStatus?> = _pairStatus.asStateFlow()

    fun loadPair() {
        val key = chat.key()
        val token = Session.token(getApplication()) ?: return
        viewModelScope.launch {
            try {
                val status = Api.getPairStatus(token)
                if (!chat.current(key)) return@launch
                _pairStatus.value = status
                observeChatPartner(status.partner?.id)
            } catch (e: Exception) {
                // 静默：拿不到就保留旧状态
            }
        }
    }

    private fun refreshPair(onDone: (String?) -> Unit, err: String? = null) {
        loadPair()
        refreshAll()
        onDone(err)
    }

    fun ensurePairInvite(onDone: (String?) -> Unit) = pairAction(onDone, "取码失败") {
        Api.ensurePairInvite(token())
    }
    fun revokePairInvite(code: String, onDone: (String?) -> Unit) = pairAction(onDone, "换码失败") {
        Api.revokePairInvite(token(), code)
    }
    fun joinPair(code: String, onDone: (String?) -> Unit) = pairAction(onDone, "申请失败") {
        Api.joinPair(token(), code)
    }
    fun approvePairRequest(id: String, onDone: (String?) -> Unit) = pairAction(onDone, "同意失败") {
        Api.approvePairRequest(token(), id)
    }
    fun rejectPairRequest(id: String, onDone: (String?) -> Unit) = pairAction(onDone, "拒绝失败") {
        Api.rejectPairRequest(token(), id)
    }
    fun withdrawPairRequest(id: String, onDone: (String?) -> Unit) = pairAction(onDone, "撤回失败") {
        Api.withdrawPairRequest(token(), id)
    }
    fun unbindPair(onDone: (String?) -> Unit) = pairAction(onDone, "解绑失败") {
        Api.unbindPair(token())
    }

    private fun token(): String = Session.token(getApplication()) ?: throw ApiException("请先登录")

    private fun pairAction(onDone: (String?) -> Unit, failMsg: String, block: suspend () -> Unit) {
        viewModelScope.launch {
            try {
                block()
                refreshPair(onDone)
            } catch (e: Exception) {
                onDone(e.message ?: failMsg)
            }
        }
    }

    init {
        // 后台上报也可能因 401 清掉 Session。
        viewModelScope.launch {
            sessionGeneration.collect {
                if (_loggedIn.value && !Session.isLoggedIn(app)) clearLocalAccount()
            }
        }
        // 冷启动时若已登录（上次会话留存），也要把 WS 连上并拉一次未读
        if (_loggedIn.value) {
            connectChatWs()
            loadChat()
        }
    }

    // ---------------- 登录动作 ----------------

    fun onUsernameChange(v: String) {
        _login.value = _login.value.copy(username = v, error = null)
    }

    fun onRegisterUsernameChange(v: String) {
        _register.value = _register.value.copy(username = v, error = null)
    }

    fun onRegisterAvatarChange(avatar: String) {
        _register.value = _register.value.copy(avatar = avatar)
    }

    fun register(username: String, password: String, avatar: String) {
        val name = username.trim()
        if (name.isEmpty() || password.isEmpty()) {
            _register.value = _register.value.copy(error = "用户名和密码都要填")
            return
        }
        _register.value = _register.value.copy(busy = true, error = null)
        viewModelScope.launch {
            try {
                val resp = Api.register(name, password, avatar) { token ->
                    Session.saveToken(getApplication(), token)
                    Session.saveUsername(getApplication(), name)
                }
                clearAccountCaches()
                _myName.value = resp.user?.username ?: name
                _loggedIn.value = true
                _register.value = RegisterState()
                _authMode.value = null
                refreshAll()
                connectChatWs()
                loadChat()
            } catch (e: Exception) {
                _register.value = _register.value.copy(
                    busy = false,
                    error = e.message ?: "注册失败",
                )
            }
        }
    }

    fun login(username: String, password: String) {
        val name = username.trim()
        if (name.isEmpty() || password.isEmpty()) {
            _login.value = _login.value.copy(error = "用户名和密码都要填")
            return
        }
        _login.value = _login.value.copy(busy = true, error = null)
        viewModelScope.launch {
            try {
                val resp = Api.login(name, password) { token ->
                    Session.saveToken(getApplication(), token)
                    Session.saveUsername(getApplication(), name)
                }
                clearAccountCaches()
                _myName.value = resp.user?.username ?: name
                _loggedIn.value = true
                _login.value = _login.value.copy(busy = false, error = null)
                _authMode.value = null
                refreshAll()
                connectChatWs()
                loadChat()
            } catch (e: Exception) {
                _login.value = _login.value.copy(
                    busy = false,
                    error = e.message ?: "登录失败",
                )
            }
        }
    }

    /** 演示账号一键登录（对齐 Web 的演示账号按钮）：slot = "lizi" / "abai" */
    fun demoLogin(slot: String) {
        viewModelScope.launch {
            try {
                val resp = Api.demoLogin(slot) { token ->
                    Session.saveToken(getApplication(), token)
                }
                clearAccountCaches()
                val name = resp.user?.username.orEmpty()
                if (name.isNotEmpty()) Session.saveUsername(getApplication(), name)
                _myName.value = name
                _loggedIn.value = true
                _login.value = LoginState()
                _register.value = RegisterState()
                _authMode.value = null
                refreshAll()
                connectChatWs()
                loadChat()
                loadPair()
            } catch (e: Exception) {
                _login.value = _login.value.copy(busy = false, error = e.message ?: "演示登录失败")
            }
        }
    }

    /** 清空与当前账号绑定的内存缓存（切号或登出前调用，避免旧账号数据短暂残留） */
    private fun clearAccountCaches() {
        _mine.value = null
        _partner.value = null
        _syncNote.value = null
        homeState.clear()
        schedule.syncSession(scheduleKey())
        _refreshing.value = false
        _checkinBusy.value = null
        _toast.value = null
        _loadError.value = null
        _pairStatus.value = null
        chat.reset()
        clearChat()
        _hall.value = null
    }

    private fun expireLocalSession() {
        Session.clear(getApplication())
        clearLocalAccount()
    }

    private fun clearLocalAccount() {
        disconnectChatWs()
        _loggedIn.value = false
        _myName.value = ""
        clearAccountCaches()
    }

    fun logout() {
        // 对齐 Web：先通知服务端销毁会话与 WS（token 要在 clear 前取），失败也不阻塞本地清理
        val token = Session.token(getApplication())
        if (token != null) {
            viewModelScope.launch { Api.logout(token) }
        }
        expireLocalSession()
        _login.value = LoginState()
        _register.value = RegisterState()
        _authMode.value = null
    }

    /** 改用户名（对齐 Web me.js changeUsername → PATCH /api/me） */
    fun updateUsername(name: String, onDone: (String?) -> Unit) {
        val token = Session.token(getApplication()) ?: return
        viewModelScope.launch {
            try {
                val u = Api.updateUsername(token, name.trim())
                Session.saveUsername(getApplication(), u.username)
                _myName.value = u.username
                refreshAll()
                onDone(null)
            } catch (e: Exception) {
                onDone(e.message ?: "改名失败")
            }
        }
    }

    // ---------------- 刷新 / 上报 ----------------

    /** 回到前台时调用：先补报（节流 60 秒），再刷新两侧数据 */
    fun refreshAll() {
        if (!_loggedIn.value) return
        val reqGen = Session.generation
        viewModelScope.launch {
            _refreshing.value = true
            _loadError.value = null

            _granted.value = UsageAccess.isGranted(getApplication())

            // 1. 上报（进前台上报一次；失败只留标记，不弹窗不阻塞）
            val outcome = UsageReporter.reportNow(getApplication())
            if (Session.generation != reqGen) return@launch
            _syncNote.value = when (outcome) {
                is UsageReporter.Outcome.Reported -> null
                UsageReporter.Outcome.Skipped -> null
                is UsageReporter.Outcome.Failed -> "未同步：${outcome.message}"
                is UsageReporter.Outcome.Ignored -> if (outcome.reason.contains("权限")) {
                    "未开启使用情况访问，数据不会同步"
                } else {
                    null
                }
            }

            // 2. 本地采集（未授权时 grant=false，页面显示空态而不是 0）
            _mine.value = UsageCollector.collect(getApplication())

            // 3. 对方数据
            val token = Session.token(getApplication())
            if (token != null && Session.generation == reqGen) {
                try {
                    val partnerResp = Api.getPartner(token)
                    if (Session.generation != reqGen) return@launch
                    _partner.value = partnerResp
                } catch (e: ApiException) {
                    if (Session.generation != reqGen) return@launch
                    if (e.code == 401) {
                        expireLocalSession()
                        _refreshing.value = false
                        return@launch
                    } else if (e.code == 404) {
                        // 还没有搭档，属于正常情况，不算错误
                        _partner.value = null
                    } else {
                        _loadError.value = e.message
                    }
                } catch (e: Exception) {
                    if (Session.generation != reqGen) return@launch
                    _loadError.value = e.message ?: "加载失败"
                }

                // 4. 首页聚合（打卡/积分）。失败要能重试，不能静默（对齐 Web 首页错误态）
                homeState.load(token, reqGen)
            }

            if (Session.generation == reqGen) {
                _refreshing.value = false
            }
        }
    }

    /** 给某个日常目标打卡；成功后自动刷新首页与流水 */
    fun checkin(goalId: Long, durationMin: Int?, evidenceText: String?, evidenceId: Long? = null) {
        val generation = Session.generation
        val token = Session.token(getApplication()) ?: return
        if (_checkinBusy.value != null) return
        _checkinBusy.value = goalId
        viewModelScope.launch {
            try {
                val r = Api.checkin(token, goalId, durationMin, evidenceText, evidenceId)
                if (generation != Session.generation) return@launch
                val bonus = if (r.bonuses.isNotEmpty()) "（${r.bonusText()}）" else ""
                _toast.value = "打卡成功，+${r.points} 分已入账$bonus"
                refreshAll()
            } catch (e: Exception) {
                if (generation == Session.generation) _toast.value = e.message ?: "打卡失败"
            } finally {
                if (generation == Session.generation) _checkinBusy.value = null
            }
        }
    }

    /** 从系统设置返回时只更新权限状态，数据交给 refreshAll */
    fun refreshGranted() {
        _granted.value = UsageAccess.isGranted(getApplication())
    }

    companion object {
        private val DISPLAY_ZONE: ZoneId = ZoneId.of("Asia/Shanghai")
        private val HM: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

        /** 从任意时间串里抓 "HH:mm"，后端万一是 "2026-11-03 10:00:00" 这种非 ISO 也能显示 */
        private val HM_REGEX = Regex("""\d{2}:\d{2}""")

        /** 秒 → "X 小时 Y 分"；不足 1 分钟给"不到 1 分钟"（这里只用于服务端/自己的真实数据） */
        fun humanDuration(seconds: Long): String {
            if (seconds <= 0L) return "0 分钟"
            if (seconds < 60L) return "不到 1 分钟"
            val h = seconds / 3600L
            val m = (seconds % 3600L) / 60L
            return when {
                h > 0 && m > 0 -> "$h 小时 $m 分"
                h > 0 -> "$h 小时"
                else -> "$m 分钟"
            }
        }

        /** 后端 lastReportAt 是 ISO 时间，转成上海时区的 HH:mm（对方页显示"ta 最近一次同步于 HH:mm"） */
        fun clockOf(iso: String?): String? {
            if (iso.isNullOrBlank()) return null
            return try {
                Instant.parse(iso).atZone(DISPLAY_ZONE).format(HM)
            } catch (e: Exception) {
                // 后端偶尔会给 "2026-11-03 10:00:00" 这种带空格的格式，简单截一个冒号时间兜底
                val m = HM_REGEX.find(iso)
                m?.value
            }
        }

        /** 取前 n 个（页面只列前 5） */
        fun top(apps: List<AppUsage>, n: Int = 5): List<AppUsage> = apps.take(n)
    }
}
