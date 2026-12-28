package com.zhy.studycoach.data

/**
 * 云端 ⇄ 本地 的同步。
 *
 * 设计目标是「两端看到同一份数据」，同时网络不好时不卡界面：
 *
 *   1. 先补推：把上次没推成功的打卡推上去
 *   2. 再拉列表：一次拿到云端所有计划的元数据（新服务端同时带 plan + checkins）
 *   3. 写详情：优先用列表接口一次带回的详情；旧服务端才逐份拉详情
 *   4. 清理：云端已删的计划，本地也删
 *
 * 冲突处理：
 *   - 打卡以「时间更晚的那次」为准。本地有待推送的，说明用户刚点过，
 *     拉详情时不覆盖那一项（见 Store.replaceCheckinsFromCloud）。
 *   - 计划内容以云端为准（排版、任务都是云端生成的，本地没有编辑入口）。
 */
class Syncer(
    private val store: Store,
    private val remote: Remote,
) {

    /**
     * 跑一次完整同步。
     *
     * 不会抛异常：网络错误都收进 report.errors，界面照常显示本地缓存。
     */
    suspend fun sync(): SyncReport {
        val errors = mutableListOf<String>()
        var pushed = 0

        // ---------- 1. 先补推本地积压的打卡 ----------
        // 顺序很重要：先把本地的变更送上去，再拉云端，
        // 这样拉下来的就是包含本地操作之后的最新状态。
        for (item in store.pendingCheckins()) {
            try {
                remote.pushCheckin(
                    planId = item.planId,
                    date = item.date,
                    taskIndex = item.taskIndex,
                    status = item.status,
                    hours = item.hours,
                )
                store.clearPending(item.planId, item.date, item.taskIndex)
                pushed += 1
            } catch (e: Exception) {
                // 一条失败就停：多半是断网，后面的推了也是白推。
                // 留在队列里，下次再试。
                val msg = e.message ?: "推送打卡失败"
                if (!msg.contains("登录已过期")) {
                    errors += msg
                } else {
                    errors += msg
                }
                break
            }
        }

        // 推送失败（通常是没网）就不用继续拉了
        if (errors.isNotEmpty()) {
            return SyncReport(checkinsPushed = pushed, errors = errors)
        }

        // ---------- 2. 拉云端计划列表 ----------
        val cloudList = try {
            remote.cloudPlanList()
        } catch (e: Exception) {
            return SyncReport(
                checkinsPushed = pushed,
                errors = listOf(e.message ?: "拉取计划列表失败"),
            )
        }

        // ---------- 3. 逐份拉详情，覆盖本地 ----------
        var added = 0
        var updated = 0
        val pullErrors = mutableListOf<String>()

        for (meta in cloudList) {
            try {
                // 列表接口已经带详情时直接用；旧服务端 / 缺字段时才回退逐份拉。
                val detail = if (meta.hasDetail && meta.planJson.isNotBlank()) {
                    CloudPlanDetail(
                        id = meta.id,
                        title = meta.title,
                        planJson = meta.planJson,
                        checkins = meta.checkins,
                    )
                } else {
                    remote.cloudPlanDetail(meta.id)
                }

                val isNew = store.upsertPlanFromCloud(
                    id = meta.id,
                    title = meta.title.ifBlank { detail.title },
                    startDate = meta.startDate,
                    totalDays = meta.totalDays,
                    planJson = detail.planJson,
                    archived = meta.archived,
                )
                if (isNew) added += 1 else updated += 1

                // 打卡单独覆盖（会跳过本地还没推上去的）
                store.replaceCheckinsFromCloud(
                    meta.id,
                    detail.checkins.map { Triple(it.date, it.taskIndex, it.status) },
                )
            } catch (e: Exception) {
                // 单份失败不影响其他计划
                pullErrors += "${meta.title.ifBlank { meta.id }}: ${e.message ?: "拉取失败"}"
            }
        }

        // ---------- 4. 云端已删的，本地也删 ----------
        val cloudIds = cloudList.map { it.id }.toSet()
        var removed = 0
        for (localId in store.allPlanIds()) {
            if (localId !in cloudIds) {
                store.removePlan(localId)
                removed += 1
            }
        }

        return SyncReport(
            plansPulled = cloudList.size,
            plansAdded = added,
            plansUpdated = updated,
            plansRemoved = removed,
            checkinsPushed = pushed,
            errors = pullErrors,
        )
    }

    /** 只推打卡，不拉计划。打卡后立刻调用，让云端尽快拿到。 */
    suspend fun pushOnly(): SyncReport {
        val errors = mutableListOf<String>()
        var pushed = 0

        for (item in store.pendingCheckins()) {
            try {
                remote.pushCheckin(
                    planId = item.planId,
                    date = item.date,
                    taskIndex = item.taskIndex,
                    status = item.status,
                    hours = item.hours,
                )
                store.clearPending(item.planId, item.date, item.taskIndex)
                pushed += 1
            } catch (e: Exception) {
                errors += e.message ?: "推送打卡失败"
                break
            }
        }

        return SyncReport(checkinsPushed = pushed, errors = errors)
    }
}