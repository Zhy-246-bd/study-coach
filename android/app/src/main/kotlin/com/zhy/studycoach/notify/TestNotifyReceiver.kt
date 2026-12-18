package com.zhy.studycoach.notify

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * 测试用接收器：在 Manifest 里静态注册，
 * 可以直接用 adb 触发，立刻弹一次提醒，不用等到晚上 8 点。
 *
 * 用法：
 *   adb shell am broadcast -a com.zhy.studycoach.TEST_NOTIFY
 */
class TestNotifyReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val c = ReminderScheduler.runNow(context)
        android.util.Log.i(
            "Reminder",
            "测试广播 → 是否发送=${c.shouldNotify} 文案=${c.body}",
        )
    }
}