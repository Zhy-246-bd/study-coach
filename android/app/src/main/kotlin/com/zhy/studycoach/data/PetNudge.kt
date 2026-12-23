package com.zhy.studycoach.data

import java.time.LocalTime

/**
 * 卷卷主动开口的判断规则。
 *
 * 网页版能监听鼠标键盘，Android 上没那么细，只判断两件真实能知道的事：
 *   1. App 打开着，但很久没点过任何东西
 *   2. 到了晚上还没开始 / 已经很晚还没做完
 *
 * 纯函数，方便测试；什么时候真的显示由界面决定。
 */
object PetNudge {

    /** 同一天同一种话只说一次，避免烦人 */
    data class Said(val idle: Boolean = false, val evening: Boolean = false, val late: Boolean = false) {
        fun mark(id: String): Said = when (id) {
            "idle" -> copy(idle = true)
            "evening" -> copy(evening = true)
            "late" -> copy(late = true)
            else -> this
        }

        fun has(id: String): Boolean = when (id) {
            "idle" -> idle
            "evening" -> evening
            "late" -> late
            else -> true
        }

        /** 存成字符串，方便放进 SharedPreferences */
        fun encode(): String = listOf(
            if (idle) "idle" else "",
            if (evening) "evening" else "",
            if (late) "late" else "",
        ).filter { it.isNotEmpty() }.joinToString(",")

        companion object {
            fun decode(raw: String): Said {
                val parts = raw.split(",").map { it.trim() }.filter { it.isNotEmpty() }
                return Said(
                    idle = "idle" in parts,
                    evening = "evening" in parts,
                    late = "late" in parts,
                )
            }
        }
    }

    /**
     * 空闲多少分钟算"没动静"。
     *
     * 正常是 45 分钟。调试时可以调小（见 IDLE_MINUTES 的读取逻辑），
     * 免得到验证这一步要真等一小时。
     */
    const val IDLE_MINUTES = 45L

    /**
     * 该不该说话。
     *
     * @param idleMinutes 距上次操作过了多少分钟
     * @param now         现在几点
     * @param total       今天一共几项
     * @param done        今天完成几项
     * @param said        今天已经说过哪些
     * @param idleThreshold 空闲多少分钟算久；默认用 IDLE_MINUTES，便于测试时调小
     * @return 要说的话；null 表示不说
     */
    fun decide(
        idleMinutes: Long,
        now: LocalTime,
        total: Int,
        done: Int,
        said: Said,
        idleThreshold: Long = IDLE_MINUTES,
    ): String? {
        val hour = now.hour

        // 今天压根没安排任务就别打扰——催"卡在哪了"会让人莫名其妙
        if (total <= 0) return null

        // 1. 长时间没动：最优先，说明人可能卡住了
        if (idleMinutes >= idleThreshold && !said.idle) {
            return "快一小时没动静了，卡在哪了？"
        }

        // 2. 晚上 8 点后还没开始
        if (hour >= 20 && done == 0 && !said.evening) {
            return "今天还没开始，还来得及。"
        }

        // 3. 晚上 10 点后做了一些但没做完
        if (hour >= 22 && done > 0 && done < total && !said.late) {
            return "这个点了，做完的就算数，剩下的明天也行。"
        }

        return null
    }

    /** 判断这句话对应哪个标记 */
    fun idOf(line: String): String = when {
        line.startsWith("快一小时") -> "idle"
        line.startsWith("今天还没开始") -> "evening"
        line.startsWith("这个点了") -> "late"
        else -> ""
    }
}