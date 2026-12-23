package com.zhy.studycoach.data

import java.time.LocalDate
import java.time.format.DateTimeParseException

/**
 * 连续打卡计算。
 *
 * 算法参考 Loop Habit Tracker (iSoron/uhabits) 的 StreakList.kt：
 * 不采用「遇到漏打卡就归零」的遍历计数，而是先把所有打卡日期排好，
 * 再从头扫一遍，相邻日期差 1 天算同一段，断开了就记一段。
 *
 * 这样能同时得到：
 *   - 当前连续（最后一段是否延续到今天或昨天）
 *   - 历史最长（所有段里最长的那段）
 *
 * 日期一律用 java.time.LocalDate 处理：toEpochDay / ofEpochDay 互逆，
 * 且与时区无关（不会因为东八区而偏移一天）。
 *
 * 纯函数：不碰数据库、不碰界面，可以直接写单元测试。
 */
object Streaks {

    /** 一段连续打卡：[start] 和 [end] 都是 yyyy-MM-dd，含两端 */
    data class Span(val start: String, val end: String) {
        val days: Int
            get() = (daysBetween(start, end) + 1).toInt().coerceAtLeast(1)
    }

    data class Result(
        /** 当前连续天数（今天或昨天打了卡才算延续，否则为 0） */
        val current: Int,
        /** 历史最长连续天数 */
        val best: Int,
        /** 所有连续段，按时间从早到晚 */
        val spans: List<Span>,
    ) {
        companion object {
            val EMPTY = Result(0, 0, emptyList())
        }
    }

    /** yyyy-MM-dd → 从 1970-01-01 起的天数；解析失败返回 null */
    fun toEpochDay(date: String): Long? =
        try {
            LocalDate.parse(date).toEpochDay()
        } catch (e: DateTimeParseException) {
            null
        }

    /** 天数 → yyyy-MM-dd */
    fun fromEpochDay(day: Long): String = LocalDate.ofEpochDay(day).toString()

    private fun daysBetween(a: String, b: String): Long {
        val x = toEpochDay(a) ?: return 0
        val y = toEpochDay(b) ?: return 0
        return y - x
    }

    /**
     * @param dates 打过卡的日期（yyyy-MM-dd），允许重复、允许乱序
     * @param today 今天（yyyy-MM-dd），用于判断「当前连续」是否还成立
     */
    fun compute(dates: Collection<String>, today: String): Result {
        if (dates.isEmpty()) return Result.EMPTY

        // 1) 解析 → 去重 → 排序；非法的丢弃
        val sorted = dates.mapNotNull { toEpochDay(it) }.distinct().sorted()
        if (sorted.isEmpty()) return Result.EMPTY

        // 2) 扫一遍，相邻差 1 天归为同一段
        val spans = mutableListOf<Span>()
        var begin = sorted[0]
        var end = sorted[0]

        for (i in 1 until sorted.size) {
            val cur = sorted[i]
            if (cur == end + 1) {
                end = cur                 // 接着上一天，延长这一段
            } else {
                spans += Span(fromEpochDay(begin), fromEpochDay(end))
                begin = cur
                end = cur
            }
        }
        spans += Span(fromEpochDay(begin), fromEpochDay(end))

        // 3) 历史最长
        val best = spans.maxOf { it.days }

        // 4) 当前连续：最后一段的结束日必须是今天或昨天，否则已中断
        val todayDay = toEpochDay(today)
        val current = if (todayDay != null && (sorted.last() == todayDay || sorted.last() == todayDay - 1)) {
            spans.last().days
        } else {
            0
        }

        return Result(current, best, spans)
    }
}