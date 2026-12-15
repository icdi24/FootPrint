package me.footprint.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.material3.Text
import me.footprint.app.ui.theme.PixelColors
import me.footprint.app.ui.theme.PixelType

/*
 * 「荔行」页：合并栏目。顶部一行子页签 搭档 / 愿望单 / 小组，
 * 三个子视图直接复用原有 PartnerScreen / WishScreen / GroupsScreen，页面内部逻辑一行不改。
 * 对齐手机 Web 与桌面工作台的「荔行」子页签（同一套木牌风格：选中绿底 + 像素描边）。
 */

const val LIX_PARTNER = "partner"
const val LIX_WISH = "wish"
const val LIX_GROUPS = "groups"

/** 子页签定义，顺序与 Web 一致：搭档（默认）/ 愿望单 / 小组 */
val LIX_SUBS: List<Pair<String, String>> = listOf(
    LIX_PARTNER to "搭档",
    LIX_WISH to "愿望单",
    LIX_GROUPS to "小组",
)

/**
 * 合并栏目容器。子页签选择由 MainScaffold 持有（rememberSaveable），
 * 切去别的底部 Tab 再切回来时保持原选择，首次进入默认「搭档」。
 */
@Composable
fun LixingScreen(
    vm: AppViewModel,
    sub: String,
    onSelectSub: (String) -> Unit,
    onOpenUsageSettings: () -> Unit,
    onGoMe: () -> Unit,
) {
    Column(modifier = Modifier.fillMaxSize()) {
        LixingTabs(selected = sub, onSelect = onSelectSub)
        Box(modifier = Modifier.weight(1f)) {
            when (sub) {
                LIX_WISH -> WishScreen(vm = vm)
                LIX_GROUPS -> GroupsScreen(vm = vm)
                else -> PartnerScreen(
                    vm = vm,
                    onOpenUsageSettings = onOpenUsageSettings,
                    onGoMe = onGoMe,
                )
            }
        }
    }
}

/** 三个子页签：等宽、选中绿底，未选白底 */
@Composable
private fun LixingTabs(selected: String, onSelect: (String) -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 16.dp, end = 16.dp, top = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        for ((key, label) in LIX_SUBS) {
            val on = key == (if (selected in listOf(LIX_PARTNER, LIX_WISH, LIX_GROUPS)) selected else LIX_PARTNER)
            Box(
                modifier = Modifier
                    .weight(1f)
                    .background(if (on) PixelColors.GreenSoft else PixelColors.Card)
                    .pixelBorder(2.dp, if (on) PixelColors.GreenDeep else PixelColors.Outline)
                    .clickable(interactionSource = null, indication = null) {
                        if (!on) onSelect(key)
                    }
                    .padding(vertical = 9.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = label,
                    style = PixelType.Body,
                    color = if (on) PixelColors.GreenDeep else PixelColors.Ink2,
                )
            }
        }
    }
}