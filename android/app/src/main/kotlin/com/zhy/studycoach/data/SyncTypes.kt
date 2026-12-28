package com.zhy.studycoach.data

/** 云端计划列表里的一项（通常会带详情和打卡；旧接口时只有元数据） */
data class CloudPlanMeta(
    val id: String,
    val title: String,
    val startDate: String,
    val totalDays: Int,
    val createdAt: String,
    /** 云端是否已归档（跟着账号走，换设备/重登也保留） */
    val archived: Boolean = false,
    /** 列表接口一次带回的完整计划 JSON（旧服务端没有这个字段） */
    val planJson: String = "",
    /** 列表接口一次带回的打卡记录 */
    val checkins: List<CloudCheckin> = emptyList(),
    /** 列表接口是否已经带了 plan + checkins，可以免去逐份详情请求 */
    val hasDetail: Boolean = false,
)

/** 云端单条打卡 */
data class CloudCheckin(
    val date: String,
    val taskIndex: Int,
    val status: String,
)

/** 云端一份计划的完整内容 */
data class CloudPlanDetail(
    val id: String,
    val title: String,
    /** 整份计划的 JSON，直接存进本地 plans.plan_json */
    val planJson: String,
    val checkins: List<CloudCheckin>,
)

/**
 * 一次打卡操作的待同步记录。
 *
 * 用户点了勾，本地立刻生效；如果当时没网或请求失败，
 * 就存进这里，下次打开 App 或联网时补推。
 */
data class PendingCheckin(
    val planId: String,
    val date: String,
    val taskIndex: Int,
    val status: String,
    val hours: Double?,
    /** 每加一条 +1，保证同一项任务的最新操作排在最后 */
    val seq: Long,
)

/**
 * 同步结果，给界面显示"刚更新了几份计划"之类的提示用。
 */
data class SyncReport(
    val plansPulled: Int = 0,
    val plansAdded: Int = 0,
    val plansUpdated: Int = 0,
    val plansRemoved: Int = 0,
    val checkinsPushed: Int = 0,
    val errors: List<String> = emptyList(),
) {
    val ok: Boolean get() = errors.isEmpty()

    /** 给用户看的一句话 */
    fun summary(): String = when {
        !ok -> errors.first()
        checkinsPushed > 0 && plansPulled > 0 -> "已同步 $plansPulled 份计划，补推 $checkinsPushed 条打卡"
        checkinsPushed > 0 -> "补推了 $checkinsPushed 条打卡"
        plansAdded > 0 && plansUpdated > 0 -> "新增 $plansAdded 份、更新 $plansUpdated 份计划"
        plansAdded > 0 -> "同步到 $plansAdded 份新计划"
        plansUpdated > 0 -> "更新了 $plansUpdated 份计划"
        plansPulled > 0 -> "计划已是最新"
        else -> "没有变化"
    }
}