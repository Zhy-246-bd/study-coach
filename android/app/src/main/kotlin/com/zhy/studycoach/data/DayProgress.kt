package com.zhy.studycoach.data

import java.time.LocalDate
import java.time.format.DateTimeFormatter

/**
 * 今天的进度：投入时长、对比昨天/上周、连续天数。
 *
 * 数据和网页版口径保持一致，全部来自 checkins 表：
 *   actual_hours  这一项估计要多久（不是真实耗时，界面上写"约"）
 *   updated_at    最后一次点这个任务的时间
 */
data class DayProgress(
    val done: Int = 0,
    val total: Int = 0,
    /** 今天累计投入的分钟数（按估计时长累加） */
    val minutes: Int = 0,
    /** 昨天做了几项 */
    val yesterdayDone: Int = 0,
    val yesterdayMinutes: Int = 0,
    /** 上周同一天做了几项 */
    val lastWeekDone: Int = 0,
    val lastWeekMinutes: Int = 0,
    /** 连续打卡天数 */
    val streak: Int = 0,
)

object Progress {

    private val FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd")

    /** 把分钟数说成人话：45 → "约 45 分钟"，90 → "约 1.5 小时" */
    fun minutesText(minutes: Int): String = when {
        minutes <= 0 -> "0 分钟"
        minutes < 60 -> "约 $minutes 分钟"
        else -> {
            val h = Math.round(minutes / 6.0) / 10.0
            "约 ${if (h % 1.0 == 0.0) h.toInt().toString() else h.toString()} 小时"
        }
    }

    /**
     * 对比昨天，给一句人话。
     * 昨天完全没动过时不拿 0 去比，避免变成空泛的夸奖；返回 null 表示这行不显示。
     */
    fun compareText(p: DayProgress): String? {
        if (p.yesterdayDone == 0 && p.yesterdayMinutes == 0) {
            return if (p.done > 0) "昨天没动，今天开始了" else null
        }
        if (p.done == 0) return null

        val dDone = p.done - p.yesterdayDone
        val dMin = p.minutes - p.yesterdayMinutes

        return when {
            dDone > 0 && dMin > 0 -> "比昨天多做了 $dDone 项 · 多约 $dMin 分钟"
            dDone > 0 -> "比昨天多做了 $dDone 项"
            dDone < 0 -> "比昨天少做了 ${-dDone} 项"
            kotlin.math.abs(dMin) >= 10 ->
                if (dMin > 0) "项数和昨天一样，多约 $dMin 分钟"
                else "项数和昨天一样，少约 ${-dMin} 分钟"
            else -> "和昨天差不多"
        }
    }

    /** 对比上周同一天；没数据返回 null */
    fun weekCompareText(p: DayProgress): String? {
        if (p.lastWeekDone == 0) return null
        val d = p.done - p.lastWeekDone
        return when {
            d > 0 -> "上周这时候 ${p.lastWeekDone} 项，这次 ${p.done} 项"
            d < 0 -> "上周这时候做了 ${p.lastWeekDone} 项，这次 ${p.done} 项"
            else -> "和上周这时候一样，都是 ${p.done} 项"
        }
    }

    fun dateStr(d: LocalDate): String = d.format(FMT)

    fun today(): LocalDate = LocalDate.now()
}