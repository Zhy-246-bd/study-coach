package com.zhy.studycoach.notify

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.zhy.studycoach.MainActivity

/**
 * 只负责「把一条消息画成系统通知并弹出来」。
 * 不关心文案从哪来、什么时候弹 —— 那是 ReminderScheduler 的事。
 *
 * 参考 Loop Habit Tracker 的 NotificationTray：职责单一，好替换。
 */
object NotificationTray {

    private const val CHANNEL_ID = "study_daily"
    private const val NOTIFY_ID = 1001

    /** 创建通知渠道（Android 8+ 必须，重复调用无副作用） */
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

    /** Android 13+ 需要用户授权通知 */
    fun canNotify(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
    }

    /**
     * 弹一条通知。点开跳到主界面。
     * @return true 表示真的发出去了
     */
    fun show(context: Context, content: ReminderMessage.Content): Boolean {
        if (!content.shouldNotify) return false
        ensureChannel(context)
        if (!canNotify(context)) return false

        // 点通知打开 App
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        val pending = PendingIntent.getActivity(context, 0, intent, flags)

        val n = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(content.title)
            .setContentText(content.body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(content.body))
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setContentIntent(pending)
            .setAutoCancel(true)
            .build()

        return runCatching {
            NotificationManagerCompat.from(context).notify(NOTIFY_ID, n)
            true
        }.getOrDefault(false)
    }

    /** 清掉当前这条提醒 */
    fun clear(context: Context) {
        runCatching { NotificationManagerCompat.from(context).cancel(NOTIFY_ID) }
    }
}