package me.footprint.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import me.footprint.app.ui.theme.PixelColors
import me.footprint.app.ui.theme.PixelType
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

/** 底部 4 个 Tab，与 Web 版底部导航一一对应（愿望单/小组/我们已并入「荔行」） */
enum class MainTab(val label: String, val icon: String) {
    Home("今天", "🏠"),
    Goals("目标", "◎"),
    Lixing("荔行", "👫"),
    Me("我的", "👤"),
}

const val DETAIL_SCHEDULE = "schedule"
const val DETAIL_TODOS = "todos"
const val DETAIL_JOURNEY = "journey"
const val DETAIL_REMINDERS = "reminders"

/** 主脚手架导航态：冷启动与点击「今天」默认落到 HomeScreen（detail = null），独立日程与深链通过 detail 显式进入。 */
data class MainNavState(
    val tab: MainTab = MainTab.Home,
    val detail: String? = null,
    val lixSub: String = LIX_PARTNER,
)

internal fun selectBottomTab(state: MainNavState, target: MainTab): MainNavState =
    state.copy(tab = target, detail = null)

internal fun selectSubEntry(state: MainNavState, detail: String?): MainNavState =
    state.copy(detail = detail)

internal fun navigateToTab(state: MainNavState, target: MainTab): MainNavState =
    state.copy(
        tab = target,
        detail = null,
        lixSub = if (target == MainTab.Lixing) LIX_PARTNER else state.lixSub,
    )

private fun parseQueryParams(rawQuery: String?): Map<String, String> {
    if (rawQuery.isNullOrBlank()) return emptyMap()
    val result = LinkedHashMap<String, String>()
    for (pair in rawQuery.split('&')) {
        if (pair.isBlank()) continue
        val idx = pair.indexOf('=')
        val rawKey = if (idx >= 0) pair.substring(0, idx) else pair
        val rawVal = if (idx >= 0) pair.substring(idx + 1) else ""
        val key = runCatching { URLDecoder.decode(rawKey, StandardCharsets.UTF_8.name()) }.getOrDefault(rawKey).trim().lowercase()
        val value = runCatching { URLDecoder.decode(rawVal, StandardCharsets.UTF_8.name()) }.getOrDefault(rawVal).trim().lowercase()
        if (key.isNotEmpty()) result[key] = value
    }
    return result
}

private fun routeFromDetailKey(raw: String?): MainNavState? = when (raw?.trim()?.lowercase()) {
    DETAIL_SCHEDULE -> MainNavState(tab = MainTab.Home, detail = DETAIL_SCHEDULE)
    DETAIL_TODOS -> MainNavState(tab = MainTab.Goals, detail = DETAIL_TODOS)
    DETAIL_JOURNEY -> MainNavState(tab = MainTab.Me, detail = DETAIL_JOURNEY)
    DETAIL_REMINDERS -> MainNavState(tab = MainTab.Home, detail = DETAIL_REMINDERS)
    else -> null
}

private fun routeFromTabKey(raw: String?): MainNavState? = when (raw?.trim()?.lowercase()) {
    "home", "today", "checkin" -> MainNavState(tab = MainTab.Home, detail = null)
    DETAIL_SCHEDULE -> MainNavState(tab = MainTab.Home, detail = DETAIL_SCHEDULE)
    "goals" -> MainNavState(tab = MainTab.Goals, detail = null)
    DETAIL_TODOS -> MainNavState(tab = MainTab.Goals, detail = DETAIL_TODOS)
    "lixing", LIX_PARTNER -> MainNavState(tab = MainTab.Lixing, detail = null, lixSub = LIX_PARTNER)
    LIX_WISH -> MainNavState(tab = MainTab.Lixing, detail = null, lixSub = LIX_WISH)
    LIX_GROUPS -> MainNavState(tab = MainTab.Lixing, detail = null, lixSub = LIX_GROUPS)
    "me", "diary" -> MainNavState(tab = MainTab.Me, detail = null)
    DETAIL_JOURNEY -> MainNavState(tab = MainTab.Me, detail = DETAIL_JOURNEY)
    DETAIL_REMINDERS -> MainNavState(tab = MainTab.Home, detail = DETAIL_REMINDERS)
    else -> null
}

/**
 * 解析启动入口与深链：
 * - 普通冷启动：默认「今天」打卡首页（MainTab.Home, detail = null），不劫持进日程
 * - 日报通知（open_diary=true）：落到「我的」页
 * - 独立日程 / 待办 / 历程 / 提醒与旧栏目深链（open_schedule / open_detail / tab / URI）：落到对应页签与子视图
 */
fun resolveLaunchRoute(
    openDiary: Boolean = false,
    openSchedule: Boolean = false,
    openDetail: String? = null,
    tabParam: String? = null,
    uriString: String? = null,
): MainNavState {
    if (openDiary) return MainNavState(tab = MainTab.Me, detail = null)
    if (openSchedule) return MainNavState(tab = MainTab.Home, detail = DETAIL_SCHEDULE)

    routeFromDetailKey(openDetail)?.let { return it }
    routeFromTabKey(tabParam)?.let { return it }

    if (!uriString.isNullOrBlank()) {
        val parsed = runCatching { URI(uriString) }.getOrNull()
        if (parsed != null) {
            val query = parseQueryParams(parsed.rawQuery)
            routeFromDetailKey(query["detail"])?.let { return it }
            routeFromTabKey(query["tab"])?.let { return it }
            val segments = parsed.path.orEmpty().split('/').filter { it.isNotBlank() }
            for (seg in segments) {
                routeFromDetailKey(seg)?.let { return it }
                routeFromTabKey(seg)?.let { return it }
            }
            val host = parsed.host
            routeFromDetailKey(host)?.let { return it }
            routeFromTabKey(host)?.let { return it }
        }
    }

    return MainNavState(tab = MainTab.Home, detail = null, lixSub = LIX_PARTNER)
}

/**
 * 主脚手架：底部 Tab 导航 + 4 个页面切换（「荔行」内含搭档/愿望单/小组三个子页签）。
 * 各页面是独立的 Composable（GoalsScreen / LixingScreen / MeScreen），
 * 分别写在各自的文件里，由这里统一组装。
 */
@Composable
fun MainScaffold(
    vm: AppViewModel,
    onOpenUsageSettings: () -> Unit,
    initialTab: MainTab = MainTab.Home,
    initialDetail: String? = null,
    initialLixSub: String = LIX_PARTNER,
    launchRoute: MainNavState? = null,
    launchRouteSeq: Int = 0,
) {
    val startRoute = launchRoute ?: MainNavState(tab = initialTab, detail = initialDetail, lixSub = initialLixSub)
    var tab by rememberSaveable { mutableStateOf(startRoute.tab) }
    var detail by rememberSaveable { mutableStateOf(startRoute.detail) }
    // 「荔行」子页签选择提到这里，切去别的 Tab 再切回来仍保持；首次进入默认「搭档」
    var lixSub by rememberSaveable { mutableStateOf(startRoute.lixSub) }
    val chatUnread by vm.chatUnread.collectAsStateWithLifecycle()

    LaunchedEffect(launchRouteSeq) {
        if (launchRouteSeq > 0 && launchRoute != null) {
            tab = launchRoute.tab
            detail = launchRoute.detail
            lixSub = launchRoute.lixSub
        }
    }

    fun applyNav(next: MainNavState) {
        tab = next.tab
        detail = next.detail
        lixSub = next.lixSub
    }

    Box(modifier = Modifier.fillMaxSize().background(PixelColors.Bg)) {
        Column(modifier = Modifier.fillMaxSize()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(PixelColors.Bg)
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                when (tab) {
                    MainTab.Home -> {
                        SubEntryChip("打卡", selected = detail == null) {
                            applyNav(selectSubEntry(MainNavState(tab, detail, lixSub), null))
                        }
                        SubEntryChip("日程/果园", selected = detail == DETAIL_SCHEDULE) {
                            applyNav(selectSubEntry(MainNavState(tab, detail, lixSub), DETAIL_SCHEDULE))
                        }
                    }
                    MainTab.Goals -> {
                        SubEntryChip("目标/主线", selected = detail == null) {
                            applyNav(selectSubEntry(MainNavState(tab, detail, lixSub), null))
                        }
                        SubEntryChip("待办", selected = detail == DETAIL_TODOS) {
                            applyNav(selectSubEntry(MainNavState(tab, detail, lixSub), DETAIL_TODOS))
                        }
                    }
                    MainTab.Lixing -> {
                        SubEntryChip("荔行", selected = detail == null) {
                            applyNav(selectSubEntry(MainNavState(tab, detail, lixSub), null))
                        }
                    }
                    MainTab.Me -> {
                        SubEntryChip("我的", selected = detail == null) {
                            applyNav(selectSubEntry(MainNavState(tab, detail, lixSub), null))
                        }
                        SubEntryChip("成就历程", selected = detail == DETAIL_JOURNEY) {
                            applyNav(selectSubEntry(MainNavState(tab, detail, lixSub), DETAIL_JOURNEY))
                        }
                    }
                }
                Spacer(modifier = Modifier.weight(1f))
                SubEntryChip("提醒", selected = detail == DETAIL_REMINDERS) {
                    applyNav(selectSubEntry(MainNavState(tab, detail, lixSub), DETAIL_REMINDERS))
                }
            }
            Box(modifier = Modifier.weight(1f)) {
                val activeDetail = detail
                if (activeDetail != null) ParityScreen(activeDetail, vm) else when (tab) {
                    MainTab.Home -> HomeScreen(
                        vm = vm,
                        onOpenUsageSettings = onOpenUsageSettings,
                        onSelectTab = { target ->
                            // 旧栏目已并入「荔行」：外部跳「我们」一律落到荔行的「搭档」子页签
                            applyNav(navigateToTab(MainNavState(tab, detail, lixSub), target))
                        },
                    )
                    MainTab.Goals -> GoalsScreen(vm = vm)
                    MainTab.Lixing -> LixingScreen(
                        vm = vm,
                        sub = lixSub,
                        onSelectSub = { lixSub = it },
                        onOpenUsageSettings = onOpenUsageSettings,
                        onGoMe = { applyNav(navigateToTab(MainNavState(tab, detail, lixSub), MainTab.Me)) },
                    )
                    MainTab.Me -> MeScreen(vm = vm)
                }
            }
            BottomTabBar(
                current = tab,
                onSelect = { target -> applyNav(selectBottomTab(MainNavState(tab, detail, lixSub), target)) },
                chatUnread = chatUnread,
            )
        }
    }
}

@Composable
private fun SubEntryChip(label: String, selected: Boolean, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .background(if (selected) PixelColors.GreenSoft else PixelColors.Card)
            .pixelBorder(2.dp, if (selected) PixelColors.GreenDeep else PixelColors.Outline)
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 6.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = label,
            style = PixelType.Small,
            color = if (selected) PixelColors.GreenDeep else PixelColors.Ink2,
        )
    }
}

@Composable
private fun BottomTabBar(current: MainTab, onSelect: (MainTab) -> Unit, chatUnread: Int) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(PixelColors.WoodLight)
            .woodGrain()
            .pixelBorderTop(),
        horizontalArrangement = Arrangement.SpaceEvenly,
    ) {
        for (t in MainTab.entries) {
            val selected = t == current
            Column(
                modifier = Modifier
                    .weight(1f)
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = { onSelect(t) },
                    )
                    .padding(vertical = 10.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                // 激活态：绿色滑块 + 金边（对齐 Web 木质皮肤的 tab-slider）
                Box(
                    modifier = Modifier
                        .height(6.dp)
                        .fillMaxWidth(0.4f)
                        .then(
                            if (selected) Modifier
                                .background(PixelColors.Green)
                                .pixelBorder(2.dp, PixelColors.Gold)
                            else Modifier.background(PixelColors.WoodLight)
                        ),
                )
                // 图标 + 未读红点角标（「荔行」tab 的搭子私聊未读）
                Box {
                    androidx.compose.material3.Text(
                        text = t.icon,
                        style = PixelType.Body,
                        color = if (selected) PixelColors.GreenDeep else PixelColors.Ink2,
                    )
                    if (t == MainTab.Lixing && chatUnread > 0) {
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .offset(x = 8.dp, y = (-4).dp)
                                .background(PixelColors.Red)
                                .pixelBorder(2.dp, PixelColors.Outline)
                                .padding(horizontal = 3.dp, vertical = 1.dp),
                        ) {
                            androidx.compose.material3.Text(
                                text = if (chatUnread > 99) "99+" else chatUnread.toString(),
                                style = PixelType.Small,
                                color = PixelColors.White,
                            )
                        }
                    }
                }
                androidx.compose.material3.Text(
                    text = t.label,
                    style = PixelType.Small,
                    color = if (selected) PixelColors.GreenDeep else PixelColors.Ink2,
                )
            }
        }
    }
}

/** 底部 Tab 顶部一条 3px 深木描边（对齐 Web 木质皮肤 tabbar border-top） */
private fun Modifier.pixelBorderTop(): Modifier = this.then(
    Modifier.drawBehind {
        drawRect(
            color = PixelColors.WoodDark,
            size = Size(size.width, 3.dp.toPx()),
        )
    }
)

/** 木纹：横向细纹 + 顶部奶油高光（对齐 Web tabbar 的 repeating-linear-gradient） */
private fun Modifier.woodGrain(): Modifier = this.then(
    Modifier.drawBehind {
        val dark = PixelColors.WoodDark.copy(alpha = 0.10f)
        var y = 2.dp.toPx()
        while (y < size.height) {
            drawRect(
                color = dark,
                topLeft = Offset(0f, y),
                size = Size(size.width, 2.dp.toPx()),
            )
            y += 8.dp.toPx()
        }
        // 顶部奶油高光
        drawRect(
            color = PixelColors.White.copy(alpha = 0.55f),
            size = Size(size.width, 3.dp.toPx()),
        )
    }
)
