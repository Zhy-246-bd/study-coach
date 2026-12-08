package com.zhy.studycoach.notify

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.zhy.studycoach.data.Store
import java.util.Calendar
import java.util.concurrent.TimeUnit

/** 每天 20:00 提醒一次：今天还有几项没打卡。 */
class ReminderWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val remaining = Reminder.remainingToday(applicationContext)
        Reminder.notify(applicationContext, remaining)
        return Result.success()
    }
}

object Reminder {
    private const val CHANNEL_ID = "study_daily"
    private const val WORK_NAME = "daily-remind"

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val mgr = context.getSystemService(NotificationManager::class.java) ?: return
        if (mgr.getNotificationChannel(CHANNEL_ID) == null) {
            val ch = NotificationChannel(
                CHANNEL_ID,
                "每日学习提醒",
                NotificationManager.IMPORTANCE_DEFAULT,
            ).apply { description = "每天提醒还有哪些任务没打卡" }
            mgr.createNotificationChannel(ch)
        }
    }

    fun canNotify(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
    }

    fun remainingToday(context: Context): Int {
        val store = Store(context)
        val plan = store.listPlans().firstOrNull() ?: return 0
        val (done, total) = store.todayCounts(plan)
        return (total - done).coerceAtLeast(0)
    }

    fun notify(context: Context, remaining: Int) {
        ensureChannel(context)
        if (!canNotify(context)) return

        val text = when {
            remaining <= 0 -> "今天的任务都完成了，休息一下。"
            else -> "今天还有 $remaining 项没打卡，现在开始还来得及。"
        }

        val n = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("学习教练")
            .setContentText(text)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .build()

        runCatching {
            NotificationManagerCompat.from(context).notify(1001, n)
        }
    }

    /** 排一个每天 20:00 的周期任务 */
    fun schedule(context: Context) {
        ensureChannel(context)

        val now = Calendar.getInstance()
        val target = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, 20)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
        }
        if (target.before(now)) target.add(Calendar.DAY_OF_YEAR, 1)
        val delay = target.timeInMillis - now.timeInMillis

        val req = PeriodicWorkRequestBuilder<ReminderWorker>(1, TimeUnit.DAYS)
            .setInitialDelay(delay, TimeUnit.MILLISECONDS)
            .build()

        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            WORK_NAME,
            ExistingPeriodicWorkPolicy.UPDATE,
            req,
        )
    }

    fun cancel(context: Context) {
        WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME)
    }
}
