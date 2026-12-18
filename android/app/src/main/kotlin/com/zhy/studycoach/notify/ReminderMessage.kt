package com.zhy.studycoach.notify

/**
 * 提醒文案的生成逻辑。
 *
 * 单独抽出来的原因：这是唯一需要"动脑子"的部分（说哪句话、要不要提醒），
 * 把它和「画通知」「定时调度」分开后，可以直接写单元测试，
 * 不用跑 Android 模拟器。
 *
 * 参考 Loop Habit Tracker (iSoron/uhabits) 的做法：
 * ReminderController 决定「该提醒什么」，NotificationTray 只负责「怎么显示」。
 */
object ReminderMessage {

    /** 提醒的分支：决定发不发、发什么 */
    data class Content(
        /** 标题 */
        val title: String,
        /** 正文 */
        val body: String,
        /** 是否值得打扰用户（false 就不发通知） */
        val shouldNotify: Boolean,
    )

    /**
     * @param done     今天已完成的任务数
     * @param total    今天总任务数
     * @param hasPlan  有没有正在进行的计划
     */
    fun contentFor(done: Int, total: Int, hasPlan: Boolean): Content {
        // 没有计划：不打扰
        if (!hasPlan || total <= 0) {
            return Content(
                title = "学习教练",
                body = "",
                shouldNotify = false,
            )
        }

        val remaining = (total - done).coerceAtLeast(0)

        return when {
            // 全部完成：给一句肯定，仍然发（相当于鼓励）
            remaining == 0 -> Content(
                title = "学习教练",
                body = "今天的任务都完成了，休息一下。",
                shouldNotify = true,
            )

            // 一项都没做：语气稍强
            done == 0 -> Content(
                title = "学习教练",
                body = "今天的 $total 项任务还没开始，现在动起来。",
                shouldNotify = true,
            )

            // 做了一部分：说还剩几项
            else -> Content(
                title = "学习教练",
                body = "今天还有 $remaining 项没打卡，现在开始还来得及。",
                shouldNotify = true,
            )
        }
    }
}