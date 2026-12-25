package me.footprint.app.net

import kotlinx.serialization.Serializable

@Serializable data class HarvestReceipt(val undoToken: Long)
@Serializable data class HarvestStats(
    val done: Int = 0,
    val total: Int = 0,
    val pending: Int = 0,
    val yesterdayPending: Int = 0,
)
@Serializable data class HarvestItemDto(
    val id: Long,
    val date: String = "",
    val startMin: Int = 0,
    val durationMin: Int = 30,
    val endMin: Int = 0,
    val time: String = "",
    val sourceType: String = "custom",
    val sourceId: Long? = null,
    val title: String = "",
    val note: String = "",
    val done: Boolean = false,
    val revision: Int = 0,
    val remind: Boolean = false,
    val tone: String = "",
    val label: String = "",
    val pastEnd: Boolean = false,
    val sourceOverdue: Boolean = false,
    val sourceDone: Boolean = false,
    val action: String = "完成本块",
    val wholeAllowed: Boolean = false,
    val remainingMinutes: Int = 0,
    val returnedAt: String? = null,
    val canReturn: Boolean = false,
    val rescheduled: Boolean = false,
    val historyState: String? = null,
)
@Serializable data class HarvestResponse(
    val date: String = "",
    val isToday: Boolean = true,
    val yesterday: String = "",
    val stats: HarvestStats = HarvestStats(),
    val pending: List<HarvestItemDto> = emptyList(),
    val others: List<HarvestItemDto> = emptyList(),
    val done: List<HarvestItemDto> = emptyList(),
    val yesterdayPending: List<HarvestItemDto> = emptyList(),
    val returned: List<HarvestItemDto> = emptyList(),
    val returnedInPool: List<HarvestItemDto> = emptyList(),
    val returnedHistory: List<HarvestItemDto> = emptyList(),
)
@Serializable data class SchedulePayload(
    val title: String, val block_date: String, val start_min: Int, val duration_min: Int,
    val source_type: String? = null, val source_id: Long? = null, val note: String? = null,
    val remind: Boolean = false, val revision: Int? = null,
)
@Serializable data class PersonalTodo(
    val id: Long, val title: String, val note: String = "", val done: Boolean = false,
    val dueDate: String? = null, val estimatedMinutes: Int = 30, val bigGoalId: Long? = null,
)
@Serializable data class PersonalTodos(val todos: List<PersonalTodo> = emptyList())
@Serializable data class PersonalTodoPayload(
    val title: String, val note: String, val estimated_minutes: Int,
    val big_goal_id: String = "", val date_tag: String = "anytime", val due_date: String = "",
)
@Serializable data class JourneyDay(
    val day: String, val title: String? = null, val minutes: Int = 0, val points: Int = 0,
    val checks: Int = 0, val stages: Int = 0, val bonuses: Int = 0, val wishes: Int = 0, val todos: Int = 0,
)
@Serializable data class JourneyResponse(val today: String, val days: List<JourneyDay> = emptyList())
@Serializable data class ScheduleReminder(
    val id: Long, val revision: Int, val title: String, val overdue: Boolean = false,
    val dueAt: String, val snoozedUntil: String? = null,
)
@Serializable data class ScheduleReminders(
    val enabled: Boolean = false, val reminders: List<ScheduleReminder> = emptyList(),
    val snoozed: List<ScheduleReminder> = emptyList(),
)
