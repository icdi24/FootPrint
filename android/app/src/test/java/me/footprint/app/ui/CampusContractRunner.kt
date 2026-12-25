package me.footprint.app.ui

import kotlinx.coroutines.runBlocking
import me.footprint.app.BuildConfig
import me.footprint.app.net.Api
import me.footprint.app.net.ApiException
import me.footprint.app.net.CampusEvidence
import java.util.Base64
import java.util.UUID

/** Run only from the synthetic Node integration fixture. No stored accounts or device state. */
object CampusContractRunner {
    @JvmStatic
    fun main(args: Array<String>) = runBlocking {
        check(BuildConfig.APPLICATION_ID == "me.footprint.app.handoff")
        check(Api.baseUrl() == "http://127.0.0.1:34871/")
        val token = readln()
        val id = readln().toLong()
        val image = Base64.getDecoder().decode(readln())
        suspend fun activity() = Api.campusActivities(token).single { it.id == id }
        val before = activity()
        check(before.title == "Android 合成活动" && !before.joined && !before.canSubmit)
        Api.joinActivity(token, id)
        check(activity().canSubmit)
        check(runCatching { CampusEvidence("  ", emptyList()) }.isFailure)
        val key = UUID.randomUUID().toString()
        val first = Api.uploadEvidence(token, image, "png", key)
        val retry = Api.uploadEvidence(token, image, "png", key)
        check(first.id > 0 && first.id == retry.id)
        val evidence = CampusEvidence("来自隔离回归", listOf(retry.id))
        Api.submitActivity(token, id, evidence)
        val pending = activity()
        check(!pending.canSubmit && pending.myCheckin?.status == "pending")
        check(pending.copy(myCheckin = pending.myCheckin!!.copy(status = "rejected")).canSubmit)
        val duplicate = runCatching { Api.submitActivity(token, id, evidence) }.exceptionOrNull()
        check(duplicate is ApiException && duplicate.code == 409)
        val ledger = Api.campusLedger(token)
        check(ledger.balance == 0 && ledger.records.size == 2 && ledger.records.sumOf { it.delta } == 0)
        Api.campusGifts(token)
        check(Api.campusOrders(token).isEmpty())
        println("PASS Android campus HTTP: join, receipt replay, image check-in, pending, 409, ledger and catalog")
    }
}
