package me.footprint.app.ui

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import me.footprint.app.net.ApiException
import me.footprint.app.net.HomeResponse

/** 主线程调用。前台刷新和打卡后的重读共用请求序号，只接受当前会话最新的一次。 */
internal class HomeState(
    private val generation: () -> Long,
    private val fetch: suspend (String) -> HomeResponse,
    private val revoke: suspend (String, Long) -> Boolean,
    private val onUnauthorized: () -> Unit,
) {
    private val _home = MutableStateFlow<HomeResponse?>(null)
    val home = _home.asStateFlow()
    private val _error = MutableStateFlow<String?>(null)
    val error = _error.asStateFlow()
    private var request = 0L
    // 已提交成功的 id 也保留到登出，避免从重建前的旧弹层再提交。
    private val submitted = mutableSetOf<Long>()

    fun clear() {
        request++
        _home.value = null
        _error.value = null
        submitted.clear()
    }

    suspend fun load(token: String, session: Long, changed: Boolean = false) {
        if (generation() != session) return
        val current = ++request
        if (changed) _home.value = null
        _error.value = null
        try {
            val data = fetch(token)
            if (generation() == session && request == current) _home.value = data
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (generation() != session || request != current) return
            if (e is ApiException && e.code == 401) onUnauthorized()
            else _error.value = e.message ?: "加载失败"
        }
    }

    suspend fun revokeCheckin(token: String, session: Long, id: Long, onResult: (String?) -> Unit) {
        if (generation() != session) return
        if (!submitted.add(id)) return onResult("这次打卡已提交撤销，请刷新后查看")
        try {
            check(revoke(token, id)) { "撤销失败" }
        } catch (e: CancellationException) {
            if (generation() == session) submitted.remove(id)
            throw e
        } catch (e: Exception) {
            if (generation() != session) return
            submitted.remove(id)
            if (e is ApiException && e.code == 401) onUnauthorized()
            else onResult(e.message ?: "撤销失败")
            return
        }
        if (generation() != session) return
        // 撤销已提交。读取失败只重试首页，不能重新提交撤销。
        _home.value = null
        onResult(null)
        load(token, session)
    }
}
