package com.zhy.studycoach.notify

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.zhy.studycoach.data.Store
import java.util.Calendar
import java.util.concurrent.TimeUnit

/**
 * 只负责「什么时候触发」。
 * 触发时把数据交给 ReminderMessage 算文案，再交给 NotificationTray 弹出来。
 */
object ReminderScheduler {

    private const val WORK_NAME = "daily-remind"
    const val REMIND_HOUR = 20

    /** 排一个每天 20:00 的周期任务 */
    fun schedule(context: Context) {
        NotificationTray.ensureChannel(context)

        val now = Calendar.getInstance()
        val target = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, REMIND_HOUR)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }
        if (!target.after(now)) target.add(Calendar.DAY_OF_YEAR, 1)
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
        NotificationTray.clear(context)
    }

    /** 立即执行一次（调试用，不改变周期任务） */
    fun runNow(context: Context): ReminderMessage.Content {
        val c = buildContent(context)
        NotificationTray.show(context, c)
        return c
    }

    /** 组装「今天该怎么提醒」 */
    internal fun buildContent(context: Context): ReminderMessage.Content {
        val store = Store(context)
        // 取最近在用的那份计划（列表已按创建时间倒序，取第一个）
        val plan = store.listPlans().firstOrNull()
            ?: return ReminderMessage.contentFor(0, 0, hasPlan = false)

        val (done, total) = store.todayCounts(plan)
        return ReminderMessage.contentFor(done, total, hasPlan = true)
    }
}

/** WorkManager 的执行体：只做三件事 —— 取数据、算文案、弹通知 */
class ReminderWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val ctx = applicationContext
        val content = ReminderScheduler.buildContent(ctx)
        NotificationTray.show(ctx, content)
        return Result.success()
    }
}

/**
 * 开机后 WorkManager 的周期任务会被系统清掉，需要重新排一次。
 * 之前只在 Manifest 里声明了 RECEIVE_BOOT_COMPLETED 权限却没人接收，等于白声明。
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        val enabled = Store(context).getSetting("remind", "1") == "1"
        if (enabled) ReminderScheduler.schedule(context)
    }
}