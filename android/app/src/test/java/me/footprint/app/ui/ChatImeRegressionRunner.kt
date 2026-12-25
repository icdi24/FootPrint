package me.footprint.app.ui

import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import me.footprint.app.ui.theme.PixelType

/** 独立 JVM 入口，验证输入行的留白策略。实际窗口上报的 IME 边界仍需设备验收。 */
object ChatImeRegressionRunner {
    @JvmStatic
    fun main(args: Array<String>) {
        var checks = 0
        fun verify(name: String, ok: Boolean) {
            check(ok) { name }
            println("PASS: $name")
            checks++
        }

        with(Density(2.625f)) {
            // 原图 39、42 中输入框底边为 1495（不含），浮条顶为 1453，候选栏顶为 1517。
            val keyboardTop = 1517
            val stripTop = 1453
            val gap = chatComposerGapPx(2400 - keyboardTop, 63, 1000)
            val resting = 8.dp.roundToPx()
            verify(
                "field border and send shadow clear the floating strip",
                keyboardTop - gap + 3.dp.roundToPx() <= stripTop,
            )
            verify(
                "other docked keyboards lose at most one body line",
                chatComposerGapPx(1200, 126, 1000) == resting + PixelType.Body.lineHeight.roundToPx(),
            )
            verify("navigation bars alone stay compact", chatComposerGapPx(0, 126, 1000) == resting)
            verify("floating IME without bottom inset stays compact", chatComposerGapPx(63, 63, 1000) == resting)
            verify("animation counts only height beyond bars", chatComposerGapPx(73, 63, 1000) == resting + 10)
            verify("short window prioritizes multiline input", chatComposerGapPx(883, 63, 12) == 12)
            verify("no space left after input", chatComposerGapPx(883, 63, 0) == 0)
        }
        val normal = Density(1f).chatComposerGapPx(300, 0, 400)
        val large = Density(1f, fontScale = 1.25f).chatComposerGapPx(300, 0, 400)
        verify("scales with density and text size", normal == 30 && large > normal)
        println("CHAT IME REGRESSION CHECKS PASSED: $checks")
    }
}
