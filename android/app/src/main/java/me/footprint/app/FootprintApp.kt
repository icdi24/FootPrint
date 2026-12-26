// Application：首次绘制后注册 15 分钟周期 Worker（P2-#15/#16）。
// 不挂前台服务、不常驻；WorkManager 自己安排（Doze 下可能延迟几十分钟，A 档已接受）。
package me.footprint.app

import android.app.Application
import me.footprint.app.usage.DiarySync

class FootprintApp : Application() {
    private var diaryRegistered = false

    /** 只从主线程调用。旋转重建时无需再次提交，已有周期任务仍由 WorkManager 保留。 */
    fun registerDiaryOnce() {
        if (diaryRegistered) return
        DiarySync.register(this)
        diaryRegistered = true
    }
}
