package me.footprint.app.net

import kotlinx.serialization.Serializable

@Serializable
data class CampusActivities(val activities: List<CampusActivity>)

@Serializable
data class CampusActivity(
    val id: Long, val title: String, val description: String? = null, val emoji: String? = null,
    val pointsReward: Int, val startDate: String? = null, val endDate: String? = null,
    val status: String, val memberCount: Int, val joined: Boolean, val myCheckin: CampusCheckin? = null,
) {
    val canSubmit: Boolean get() = joined && status == "active" &&
        (myCheckin == null || myCheckin.status == "rejected")
}

@Serializable
data class CampusCheckin(val id: Long, val status: String, val reason: String? = null)

@Serializable
data class CampusEvidence(val evidenceText: String, val evidenceIds: List<Long>) {
    init {
        require(evidenceText.length <= 500 && (evidenceText.isNotBlank() || evidenceIds.isNotEmpty()))
        require(evidenceIds.all { it in 1..Int.MAX_VALUE.toLong() } && evidenceIds.distinct() == evidenceIds)
    }
}

@Serializable
data class CampusLedger(val balance: Int, val records: List<CampusRecord>)

@Serializable
data class CampusRecord(val id: Long, val delta: Int, val type: String, val note: String? = null, val createdAt: String)

@Serializable
data class CampusGifts(val gifts: List<CampusGift>)

@Serializable
data class CampusGift(val id: Long, val title: String, val pointsCost: Int, val stock: Int? = null)

@Serializable
data class CampusOrders(val redemptions: List<CampusOrder>)

@Serializable
data class CampusOrder(
    val id: Long, val giftTitle: String? = null, val pointsCharged: Int, val status: String, val appliedAt: String,
)
