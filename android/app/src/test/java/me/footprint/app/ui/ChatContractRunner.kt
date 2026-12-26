package me.footprint.app.ui

import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.util.concurrent.LinkedBlockingQueue
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.jsonObject
import me.footprint.app.BuildConfig
import me.footprint.app.net.Api
import me.footprint.app.net.ApiException
import me.footprint.app.net.ChatTarget

/** 单独运行，仅在 handoff 构建中占用回环端口，不与学院联测共用后端。 */
object ChatContractRunner {
    @JvmStatic
    fun main(args: Array<String>) = runBlocking {
        check(BuildConfig.APPLICATION_ID == "me.footprint.app.handoff")
        check(Api.baseUrl() == "http://127.0.0.1:34871/")
        val requests = LinkedBlockingQueue<Triple<String, String, String>>()
        val responses = LinkedBlockingQueue<Pair<Int, String>>()
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 34871), 0)
        server.createContext("/api/chat") { exchange ->
            val body = exchange.requestBody.bufferedReader().use { it.readText() }
            requests.add(Triple(exchange.requestMethod, exchange.requestURI.toString(), body))
            val (code, json) = responses.poll() ?: (500 to "{}")
            val bytes = json.toByteArray()
            exchange.sendResponseHeaders(code, bytes.size.toLong())
            exchange.responseBody.use { it.write(bytes) }
        }
        server.start()
        try {
            val token = "synthetic"
            for (pair in listOf(20L, null)) {
                val field = pair?.let { ""","pairId":$it""" }.orEmpty()
                responses.add(200 to """{"partner":{"id":2}$field}""")
                val snapshot = Api.getChat(token)
                check(snapshot.pairId == pair)
                check(requests.remove() == Triple("GET", "/api/chat", ""))
                val to = ChatTarget(checkNotNull(snapshot.partner).id, snapshot.pairId)
                responses.add(200 to """{"messages":[{"id":8,"senderId":2}]}""")
                check(Api.getChatMessages(token, 9, to).single().id == 8L)
                val query = "/api/chat/messages?before=9&limit=40&expectedPartnerId=2" +
                    pair?.let { "&expectedPairId=$it" }.orEmpty()
                check(requests.remove() == Triple("GET", query, ""))
                responses.add(200 to """{"message":{"id":10,"senderId":1}}""")
                check(Api.sendChatMessage(token, "synthetic", to).id == 10L)
                responses.add(200 to """{"ok":true}""")
                Api.markChatRead(token, 10, to)
                for (path in listOf("messages", "read")) {
                    val (method, route, raw) = requests.remove()
                    check(method == "POST" && route == "/api/chat/$path")
                    val body = Api.json.parseToJsonElement(raw).jsonObject
                    check(body["expectedPartnerId"].toString() == "2")
                    check(body["expectedPairId"]?.toString() == pair?.toString())
                    if (path == "read") check(body["upToId"].toString() == "10")
                    else check(body["content"].toString() == """"synthetic"""")
                }
                println("PASS: Android loopback chat target query and both POST bodies, pairId=$pair")
            }
            responses.add(409 to """{"code":"CHAT_PAIR_CHANGED"}""")
            val error = runCatching { Api.sendChatMessage(token, "once", ChatTarget(2, 20)) }.exceptionOrNull()
            check(error is ApiException && error.code == 409 && error.serverCode == "CHAT_PAIR_CHANGED")
            check(requests.size == 1 && responses.isEmpty())
            println("PASS: Android loopback HTTP 409 CHAT_PAIR_CHANGED, one POST")
        } finally {
            server.stop(0)
        }
    }
}
