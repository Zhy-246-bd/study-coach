package com.zhy.studycoach.data

/**
 * 卷卷给的一条建议。
 *
 * 全部来自服务端根据真实数据算出的结果——
 * 客户端不生成文案，只负责展示和执行动作。
 */
data class PetAdvice(
    val kind: String,
    val title: String,
    val body: String,
    val reason: String,
    val actions: List<PetAction>,
    val data: Map<String, String> = emptyMap(),
)

/** 建议里的可执行动作 */
data class PetAction(
    val type: String,
    val label: String,
    val planId: String? = null,
    val index: Int? = null,
    val date: String? = null,
)

/**
 * 今日概览：首页和卷卷都要用。
 *
 * 这些数字全部来自服务端（/api/pet/advice），
 * 和网页端、专注页用的是同一套口径。
 */
data class PetSensing(
    val ready: Boolean,
    val hasAnyPlan: Boolean,
    val todayTotal: Int,
    val todayDone: Int,
    val todayRemaining: Int,
    val actualMinutes: Int,
    val recentRate: Int,
    val recentDue: Int,
    val recentDone: Int,
    val nearestTitle: String?,
    val nearestDaysLeft: Int?,
    val budgetHours: Double,
    val focusing: Boolean,
)

/** 计划调整的预览结果 */
data class PlanChangePreview(
    val type: String,
    val planId: String,
    val title: String,
    val summary: String,
    val changedDays: Int,
    val frozenDays: Int,
    val hoursBefore: Double,
    val hoursAfter: Double,
    /** 改动说明（日期 + 前后对照） */
    val samples: List<ChangeSample>,
    /** 完整的新计划 JSON，确认后原样提交 */
    val planJson: String,
)

data class ChangeSample(
    val date: String,
    val beforeCount: Int,
    val afterCount: Int,
    val beforeHours: Double,
    val afterHours: Double,
)

/** 可以撤销的调整 */
data class Undoable(val id: String, val summary: String)