package me.footprint.app.ui

import androidx.compose.runtime.mutableStateOf

// 所有操作在主线程执行。搭档换走又换回来，之前的请求仍然过期。
internal class ChatSession(private val generation: () -> Long) {
    data class Key(val generation: Long, val revision: Long)
    private var revision = 0L
    private var known = false
    private var partner: Long? = null
    val draft = mutableStateOf<ChatDraft?>(null)

    fun key() = Key(generation(), revision)
    fun current(request: Key) = request == key()

    fun reset() {
        revision++
        known = false
        partner = null
        draft.value = null
    }

    fun observe(id: Long?): Boolean {
        val changed = known && id != partner
        if (changed) reset()
        known = true
        partner = id
        return changed
    }

    fun open(id: Long) {
        if (partner == id && draft.value == null) draft.value = ChatDraft()
    }
}
