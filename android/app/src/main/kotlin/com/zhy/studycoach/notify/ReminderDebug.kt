package com.zhy.studycoach.notify

import android.content.Context

/**
 * 调试入口：查看提醒链路状态、立即弹一次提醒。
 * 只在 DEBUG 构建里从 MainActivity 调用。
 */
object ReminderDebug {

    /** 立即走一遍完整链路：读数据 → 算文案 → 弹通知 */
    fun runOnce(context: Context): ReminderMessage.Content =
        ReminderScheduler.runNow(context)

    /** 打印当前排程状态 */
    fun describe(context: Context): String {
        val enabled = com.zhy.studycoach.data.Store(context).getSetting("remind", "1") == "1"
        val can = NotificationTray.canNotify(context)
        return "提醒开关=$enabled 通知权限=$can"
    }
}