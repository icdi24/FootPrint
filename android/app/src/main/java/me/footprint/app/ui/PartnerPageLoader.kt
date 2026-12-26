package me.footprint.app.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import me.footprint.app.net.ApiException
import me.footprint.app.net.PartnerPageResponse
import me.footprint.app.net.StatusResponse
import me.footprint.app.net.UserStatus

/** 页面先确认新身份时保留本次页面。聊天先确认时由界面按新 key 补拉。 */
internal class PartnerPageLoader(private val chat: ChatSession) {
    data class Result(
        val owner: ChatSession.Key,
        val page: PartnerPageResponse? = null,
        val loading: Boolean = true,
        val error: String? = null,
        val partnerStatus: UserStatus? = null,
    )

    private var latest = 0L
    private var result by mutableStateOf<Result?>(null)

    fun forKey(key: ChatSession.Key) = result?.takeIf { it.owner == key }

    suspend fun load(
        owner: ChatSession.Key,
        fetch: suspend () -> PartnerPageResponse,
        status: suspend () -> StatusResponse,
        observe: (Long?, Long) -> Unit,
        retry: Boolean = true,
    ) {
        if (!chat.current(owner)) return
        val request = ++latest
        val order = chat.beginObservation()
        suspend fun reconcile() {
            if (retry) load(owner, fetch, status, observe, retry = false)
            else result = Result(owner, loading = false, error = "搭档已变化，请刷新")
        }
        result = Result(owner, page = forKey(owner)?.page)
        val page = try {
            fetch()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            currentCoroutineContext().ensureActive()
            if (!chat.current(owner) || request != latest) return
            val error = when ((e as? ApiException)?.code) {
                401 -> "登录已过期，请重新登录"
                404 -> {
                    if (chat.superseded(order, null)) return reconcile()
                    observe(null, order)
                    "还没有搭档"
                }
                else -> e.message ?: "加载失败"
            }
            result = Result(chat.key(), loading = false, error = error)
            return
        }
        currentCoroutineContext().ensureActive()
        if (!chat.current(owner) || request != latest) return
        if (chat.superseded(order, page.partner?.id)) return reconcile()
        observe(page.partner?.id, order)
        val accepted = Result(chat.key(), page, loading = false)
        result = accepted
        val user = page.partner ?: return
        val other = try {
            status().partner
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            return
        }
        currentCoroutineContext().ensureActive()
        if (request == latest && chat.current(accepted.owner) && other?.username == user.username) {
            result = accepted.copy(partnerStatus = other.status)
        }
    }
}
