package com.zhy.studycoach.data

import org.json.JSONObject

/**
 * 「每天学多久」的建议，来自 /api/plans/:id/suggest-load。
 *
 * 服务端会根据最近 7 天的完成率、断档天数、剩余天数算出一个倍数，
 * 有时还会调 AI 解释理由。enough=false 表示数据太少，不建议调整。
 */
data class LoadSuggestion(
    val enough: Boolean = false,
    /** 建议的负荷倍数（0.1–1.6），1.0 是原始计划量 */
    val load: Double = 1.0,
    /** 换算成的小时数，界面上直接显示 */
    val hours: Double = 0.0,
    /** 一句话理由 */
    val reason: String = "",
    /** 现在的小时数和倍数 */
    val currentHours: Double = 0.0,
    val currentLoad: Double = 1.0,
    // 依据的数字，界面上展开能看
    val due: Int = 0,
    val done: Int = 0,
    val rate: Int = 0,
    val daysMissed: Int = 0,
    val daysLeft: Int = 0,
) {
    /** 建议和现在差不多，就不用显示按钮了 */
    val isSameAsNow: Boolean
        get() = kotlin.math.abs(hours - currentHours) < 0.05

    companion object {
        fun from(o: JSONObject): LoadSuggestion {
            val cur = o.optJSONObject("current")
            val stats = o.optJSONObject("stats")
            return LoadSuggestion(
                enough = o.optBoolean("enough"),
                load = o.optDouble("load", 1.0),
                hours = o.optDouble("hours", 0.0),
                reason = o.str("reason"),
                currentHours = cur?.optDouble("hours", 0.0) ?: 0.0,
                currentLoad = cur?.optDouble("load", 1.0) ?: 1.0,
                due = stats?.optInt("due") ?: 0,
                done = stats?.optInt("done") ?: 0,
                rate = stats?.optInt("rate") ?: 0,
                daysMissed = stats?.optInt("daysMissed") ?: 0,
                daysLeft = stats?.optInt("daysLeft") ?: 0,
            )
        }
    }
}