package com.zhy.studycoach

import android.Manifest
import android.os.Build
import android.os.Bundle
import android.view.MotionEvent
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.ViewModelProvider
import com.zhy.studycoach.notify.ReminderDebug
import com.zhy.studycoach.notify.ReminderScheduler
import com.zhy.studycoach.ui.AppVm
import com.zhy.studycoach.ui.StudyCoachApp

class MainActivity : ComponentActivity() {

    /**
     * 和 Compose 里 viewModel() 拿到的是同一个实例。
     * 这里持有它的目的：在 Activity 层面报告"用户在操作""App 进出前台"，
     * 让卷卷的主动提醒不会误判。
     */
    private lateinit var vm: AppVm

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // 让内容延伸到状态栏/导航栏下面，再配合各页面的 imePadding 做键盘避让
        enableEdgeToEdge()

        vm = ViewModelProvider(this)[AppVm::class.java]

        setContent {
            StudyCoachApp(vm)
            NotificationPermission()
            ReminderBootstrap()
        }
    }

    /**
     * 任何触摸都算"人在操作"。
     *
     * 只靠界面里显式调 touch() 是不够的：用户可能在计划页、我的页翻很久，
     * 那些页面没调，回到「今天」页就会被误判成"一小时没动"。
     */
    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        if (::vm.isInitialized) vm.touch()
        return super.dispatchTouchEvent(ev)
    }

    override fun onResume() {
        super.onResume()
        // 从后台回来：重置计时，别一进来就弹"卡在哪了"
        if (::vm.isInitialized) vm.onAppForeground()
    }

    override fun onPause() {
        super.onPause()
        // 切走了就不该继续算空闲时间
        if (::vm.isInitialized) vm.onAppBackground()
    }
}

/**
 * App 启动时：把提醒排上（幂等，重复调用不会产生多条任务），
 * 并打一行日志说明当前状态，方便在 logcat 里确认提醒是否真的在跑。
 */
@Composable
private fun ReminderBootstrap() {
    val ctx = LocalContext.current
    LaunchedEffect(Unit) {
        ReminderScheduler.schedule(ctx)
        android.util.Log.i("Reminder", "启动检查: " + ReminderDebug.describe(ctx))
    }
}

/** Android 13+ 需要用户授权才能发通知；拒绝也不影响其他功能。 */
@Composable
private fun NotificationPermission() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return

    val launcher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { /* 同意与否都不阻塞使用 */ }

    LaunchedEffect(Unit) {
        launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
    }
}
