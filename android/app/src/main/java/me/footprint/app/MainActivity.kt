package me.footprint.app

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.core.view.doOnPreDraw
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.launch
import me.footprint.app.ui.AppViewModel
import me.footprint.app.ui.AuthScreen
import me.footprint.app.ui.MainNavState
import me.footprint.app.ui.MainScaffold
import me.footprint.app.ui.ZoowyFloatButton
import me.footprint.app.ui.resolveLaunchRoute
import me.footprint.app.ui.theme.FootprintTheme
import me.footprint.app.ui.theme.PixelColors
import me.footprint.app.usage.UsageAccess
import me.footprint.app.usage.UsageReporter

/**
 * 唯一的 Activity。界面全部由 Compose 绘制。
 *
 * 前后台上报（文档 16.1 决策 4）：
 *   onStart（进前台）→ 上报一次今日累计
 *   onStop （切后台）→ 再上报一次
 * 上报内部带 60 秒节流，来回切 App 不会刷接口。
 */
class MainActivity : ComponentActivity() {

    private var launchRoute by mutableStateOf(MainNavState())
    private var launchRouteSeq by mutableIntStateOf(0)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        launchRoute = routeFromIntent(intent)
        requestNotificationPermission(launch = savedInstanceState == null)

        setContent {
            FootprintTheme {
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = PixelColors.Bg,
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .windowInsetsPadding(WindowInsets.systemBars),
                    ) {
                        RootScreen(
                            launchRoute = launchRoute,
                            launchRouteSeq = launchRouteSeq,
                        )
                    }
                }
            }
        }
        // 周期任务首次入队即可触发 onStartJob。等 Compose 首次绘制退出主线程再注册，
        // 防止冷启动的类加载与布局占用 JobService 的响应时间。
        val app = application as FootprintApp
        window.decorView.doOnPreDraw { view -> view.post { app.registerDiaryOnce() } }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        launchRoute = routeFromIntent(intent)
        launchRouteSeq += 1
    }

    private fun routeFromIntent(intent: Intent?): MainNavState = resolveLaunchRoute(
        openDiary = intent?.getBooleanExtra("open_diary", false) == true,
        openSchedule = intent?.getBooleanExtra("open_schedule", false) == true,
        openDetail = intent?.getStringExtra("open_detail"),
        tabParam = intent?.getStringExtra("tab"),
        uriString = intent?.dataString,
    )

    /** 日报通知权限（P2-#15）：API 33+ 运行时申请一次；被拒就降级站内红点，不再纠缠 */
    private fun requestNotificationPermission(launch: Boolean) {
        val permissions = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= 33) permissions += Manifest.permission.POST_NOTIFICATIONS
        val host = android.net.Uri.parse(BuildConfig.BASE_URL).host.orEmpty()
        val octets = host.split('.').mapNotNull { it.toIntOrNull() }
        val local = host.endsWith(".local") || (octets.size == 4 && (
            octets[0] == 10 || (octets[0] == 192 && octets[1] == 168) ||
                (octets[0] == 172 && octets[1] in 16..31)))
        if (BuildConfig.DEBUG && Build.VERSION.SDK_INT >= 37 && local) {
            permissions += "android.permission.ACCESS_LOCAL_NETWORK"
        }
        val missing = permissions.filter { checkSelfPermission(it) != android.content.pm.PackageManager.PERMISSION_GRANTED }
        if (missing.isNotEmpty()) {
            val launcher = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
                if (result["android.permission.ACCESS_LOCAL_NETWORK"] == false) {
                    android.widget.Toast.makeText(this, "未授权本地网络，开发后端无法连接；可在系统设置中授权后重试", android.widget.Toast.LENGTH_LONG).show()
                }
            }
            if (launch) launcher.launch(missing.toTypedArray())
        }
    }

    override fun onStart() {
        super.onStart()
        reportInBackground()
    }

    override fun onStop() {
        super.onStop()
        reportInBackground()
    }

    /** 上报不阻塞界面：用 lifecycleScope 起协程，结果只写本地标记 */
    private fun reportInBackground() {
        val ctx = applicationContext
        lifecycleScope.launch {
            UsageReporter.reportNow(ctx)
        }
    }
}

/**
 * 根界面：按登录态切换登录页 / 主页。
 *
 * 用 LifecycleEventObserver 监听 ON_START：
 * 从系统「使用情况访问」设置页返回时 Activity 不会重建，必须自己重新检测权限并刷新数据。
 */
@Composable
private fun RootScreen(
    launchRoute: MainNavState = MainNavState(),
    launchRouteSeq: Int = 0,
    vm: AppViewModel = viewModel(),
) {
    val loggedIn by vm.loggedIn.collectAsStateWithLifecycle()
    val authMode by vm.authMode.collectAsStateWithLifecycle()
    val lifecycleOwner = LocalLifecycleOwner.current
    val context = LocalContext.current

    DisposableEffect(lifecycleOwner, loggedIn) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_START) {
                vm.refreshGranted()
                vm.refreshAll()
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    // 访客可逛：始终显示主脚手架；未登录时各 Tab 显示空态 + 登录/注册入口，
    // 点登录/注册弹认证页（authMode 非空），成功或「返回逛逛」后收起。
    // 启动入口与深链（普通冷启动→今天打卡，open_diary→我的，open_schedule/open_detail/tab/URI→对应页）由 launchRoute 统一解析。
    Box(modifier = Modifier.fillMaxSize()) {
        MainScaffold(
            vm = vm,
            onOpenUsageSettings = { UsageAccess.openSettings(context) },
            launchRoute = launchRoute,
            launchRouteSeq = launchRouteSeq,
        )
        if (authMode != null) {
            AuthScreen(vm = vm)
        }
        // zoowy 常驻浮标（登录后显示，对齐 Web 版贴边小老鼠）
        ZoowyFloatButton(vm = vm)
    }
}
