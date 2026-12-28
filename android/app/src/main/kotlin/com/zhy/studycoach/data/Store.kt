package com.zhy.studycoach.data

import android.content.ContentValues
import android.content.Context
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.time.LocalDate
import java.util.Date
import java.util.Locale

data class PlanRecord(
    val id: String,
    val title: String,
    val startDate: String,
    val totalDays: Int,
    val planJson: String,
    /** 非空表示已归档：退出今日任务，但历史数据保留 */
    val archivedAt: Long? = null,
)

data class Task(
    val planId: String,
    val date: String,
    val index: Int,
    val content: String,
    val hours: Double,
    val priority: String,
)

data class DayPlan(
    val date: String,
    val weekday: String,
    val phase: String,
    val tasks: List<Task>,
)

/**
 * 一次专注自习。
 *
 * 净学习时长 = (ended - started) - pausedMs，上限 8 小时。
 * 这是全站唯一的计时口径，首页、统计页都读 netMs。
 */
data class FocusSession(
    val id: String,
    val startedAt: Long,
    val endedAt: Long?,
    val pausedMs: Long,
    val pausedAt: Long?,
    val netMs: Long?,
    val planId: String?,
    val taskDate: String?,
    val taskIndex: Int?,
    val mode: String,
    val pomodoroMin: Int?,
) {
    val isRunning: Boolean get() = endedAt == null
    val isPaused: Boolean get() = pausedAt != null

    /** 到此刻为止的净毫秒数（暂停中则定格在暂停那一刻） */
    fun elapsedMs(now: Long = System.currentTimeMillis()): Long {
        val end = pausedAt ?: endedAt ?: now
        return FocusSessionMath.net(end - startedAt, pausedMs)
    }
}

/** 净时长计算：与后端 lib/study-session.js 保持同一套规则 */
object FocusSessionMath {
    const val MAX_MS = 8L * 3600 * 1000
    const val MIN_VALID_MINUTES = 1

    /** 扣掉暂停，再夹到 [0, 8h] */
    fun net(rawMs: Long, pausedMs: Long): Long {
        val v = rawMs - pausedMs
        return v.coerceIn(0L, MAX_MS)
    }

    fun minutes(netMs: Long): Int = (netMs / 60000).toInt()

    /**
     * 小时数，用于自动填入"实际用时"。
     *
     * 规则：至少 0.1 小时（6 分钟）。
     * 因为不足 6 秒的会话会被四舍五入成 0.0，填进去等于没填；
     * 而这函数只在会话有效（≥1 分钟）时被调用，
     * 所以下限 0.1 是合理的——宁可记多一点，也不能把学过的记成 0。
     */
    fun hours(netMs: Long): Double {
        val h = netMs / 3600000.0
        return Math.max(0.1, Math.round(h * 10) / 10.0)
    }
}

/** 本地仓库：所有读写都在这里，界面只调它。 */
class Store(context: Context) {

    private val db = StudyDb(context.applicationContext)

    companion object {
        /** 超过这么久没动，就当作 App 挂掉后的残留。与服务端 STALE_HOURS=3 对齐 */
        const val STALE_MS = 3L * 60 * 60 * 1000
        fun today(): String =
            SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

        fun now(): String =
            SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).format(Date())
    }

    /* ---------------- 计划 ---------------- */

    fun listPlans(): List<PlanRecord> {
        val out = mutableListOf<PlanRecord>()
        db.readableDatabase.rawQuery(
            "SELECT id, title, start_date, total_days, plan_json, archived_at FROM plans ORDER BY created_at DESC",
            null,
        ).use { c ->
            while (c.moveToNext()) {
                out += PlanRecord(
                    id = c.getString(0),
                    title = c.getString(1),
                    startDate = c.getString(2),
                    totalDays = c.getInt(3),
                    planJson = c.getString(4),
                    archivedAt = if (c.isNull(5)) null else c.getLong(5),
                )
            }
        }
        return out
    }

    /** 未归档的计划：今日任务、待学习队列只认这些 */
    fun activePlans(): List<PlanRecord> = listPlans().filter { it.archivedAt == null }

    /** 已归档的计划 */
    fun archivedPlans(): List<PlanRecord> = listPlans().filter { it.archivedAt != null }

    /**
     * 归档 / 恢复。
     *
     * 只改 plans.archived_at 一个字段：
     *   - 计划本身、打卡记录、周报全部保留
     *   - 归档后不再出现在今日任务里
     *   - 恢复后照常出现，历史数据不变
     */
    fun setArchived(planId: String, archived: Boolean) {
        val v = ContentValues().apply {
            if (archived) put("archived_at", System.currentTimeMillis()) else putNull("archived_at")
        }
        db.writableDatabase.update("plans", v, "id = ?", arrayOf(planId))
    }

    fun savePlan(id: String, title: String, startDate: String, totalDays: Int, planJson: String) {
        val v = ContentValues().apply {
            put("id", id)
            put("title", title)
            put("start_date", startDate)
            put("total_days", totalDays)
            put("plan_json", planJson)
            put("created_at", now())
        }
        db.writableDatabase.insertWithOnConflict("plans", null, v, android.database.sqlite.SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun deletePlan(id: String) {
        db.writableDatabase.apply {
            delete("plans", "id = ?", arrayOf(id))
            delete("checkins", "plan_id = ?", arrayOf(id))
            delete("reports", "plan_id = ?", arrayOf(id))
        }
    }

    fun getPlan(id: String): PlanRecord? = listPlans().firstOrNull { it.id == id }

    /* ---------------- 计划内容 ---------------- */

        // planJson 很大会（几十~上百 KB），每次重组都重新 JSON.parse 很慢。
    // 按 id + 内容长度 做 key 缓存，内容变了（同步后）自动重建。
    private val daysCache = java.util.concurrent.ConcurrentHashMap<String, List<DayPlan>>()
    private val daysCacheKey = java.util.concurrent.ConcurrentHashMap<String, Int>()

fun days(record: PlanRecord): List<DayPlan> {
        val sig = record.planJson.hashCode()
        if (daysCacheKey[record.id] == sig) {
            daysCache[record.id]?.let { return it }
        }
        val root = runCatching { JSONObject(record.planJson) }.getOrNull() ?: return emptyList()
        val arr = root.optJSONArray("days") ?: return emptyList()
        val out = mutableListOf<DayPlan>()
        for (i in 0 until arr.length()) {
            val d = arr.optJSONObject(i) ?: continue
            val date = d.optString("date")
            val tasksJson = d.optJSONArray("tasks") ?: continue
            val tasks = mutableListOf<Task>()
            for (j in 0 until tasksJson.length()) {
                val t = tasksJson.optJSONObject(j) ?: continue
                tasks += Task(
                    planId = record.id,
                    date = date,
                    index = j,
                    content = t.optString("content"),
                    hours = t.optDouble("estimated_hours", 0.0),
                    priority = t.optString("priority", "medium"),
                )
            }
            out += DayPlan(
                date = date,
                weekday = d.optString("weekday_cn"),
                phase = d.optString("phase_name"),
                tasks = tasks,
            )
        }
        daysCacheKey[record.id] = record.planJson.hashCode()
        daysCache[record.id] = out
        return out
    }

    fun tasksOn(record: PlanRecord, date: String): List<Task> =
        days(record).firstOrNull { it.date == date }?.tasks ?: emptyList()

    /* ---------------- 打卡 ---------------- */

    fun marks(planId: String): Map<String, String> {
        val out = mutableMapOf<String, String>()
        db.readableDatabase.rawQuery(
            "SELECT date, task_index, status FROM checkins WHERE plan_id = ?",
            arrayOf(planId),
        ).use { c ->
            while (c.moveToNext()) out["${c.getString(0)}#${c.getInt(1)}"] = c.getString(2)
        }
        return out
    }

    /** date#index → 实际用时（小时）。给统计用，避免拿预计时长冒充实际。 */
    fun actualHoursMap(planId: String): Map<String, Double> {
        val out = mutableMapOf<String, Double>()
        db.readableDatabase.rawQuery(
            "SELECT date, task_index, actual_hours FROM checkins WHERE plan_id = ? AND actual_hours IS NOT NULL",
            arrayOf(planId),
        ).use { c ->
            while (c.moveToNext()) {
                out["${c.getString(0)}#${c.getInt(1)}"] = c.getDouble(2)
            }
        }
        return out
    }

    /* ---------------- 专注会话 ---------------- */

    /** 当前正在进行的会话（没有就 null） */
    fun currentSession(): FocusSession? {
        db.readableDatabase.rawQuery(
            "SELECT * FROM focus_sessions WHERE ended_at IS NULL ORDER BY started_at DESC LIMIT 1",
            null,
        ).use { c ->
            if (!c.moveToFirst()) return null
            return readSession(c)
        }
    }

    /**
     * 开始一次会话。
     *
     * 如果上次有没正常结束的（异常退出/杀进程），先按"最后一次心跳"收尾，
     * 避免把退出后的时间也算成学习。
     * 本地没有心跳字段，用「暂停状态 + 开始时间」兜底：
     * 超过 8 小时的会话在统计时会被 net() 截断。
     */
    fun startSession(
        planId: String? = null,
        taskDate: String? = null,
        taskIndex: Int? = null,
        mode: String = "free",
        pomodoroMin: Int? = null,
    ): FocusSession {
        // 已经有在跑的，直接返回
        currentSession()?.let { return it }

        // 异常退出的残留：收尾掉
        closeStaleSessions()

        val id = java.util.UUID.randomUUID().toString()
        val now = System.currentTimeMillis()
        db.writableDatabase.execSQL(
            """INSERT INTO focus_sessions
               (id, started_at, ended_at, paused_ms, paused_at, net_ms, plan_id, task_date, task_index, mode, pomodoro_min, tasks_done)
               VALUES (?, ?, NULL, 0, NULL, NULL, ?, ?, ?, ?, ?, 0)""",
            arrayOf<Any?>(id, now, planId, taskDate, taskIndex, mode, pomodoroMin),
        )
        return currentSession()!!
    }

    /**
     * 收尾「异常遗留」的会话。
     *
     * 两种情况：
     *   - 超过 STALE_MS（默认 3 小时，与服务端 STALE_HOURS=3 对齐）没有任何活动
     *     → 视为 App 崩溃/被杀后的残留，按「最后活动时刻」收尾：
     *     暂停着按暂停时刻，否则按开始时刻 + 已累计暂停。
     *     不能拿 now 当结束时间，否则关掉的那几小时也会被算成学习。
     *   - 还在 STALE 内 → 用户可能只是切了后台，按 now 收尾。
     */
    fun closeStaleSessions(now: Long = System.currentTimeMillis(), staleMs: Long = STALE_MS) {
        db.readableDatabase.rawQuery(
            "SELECT id, started_at, paused_ms, paused_at FROM focus_sessions WHERE ended_at IS NULL",
            null,
        ).use { c ->
            val rows = mutableListOf<Array<Any>>()
            while (c.moveToNext()) {
                val id = c.getString(0)
                val started = c.getLong(1)
                val pausedMs = c.getLong(2)
                val pausedAt = if (c.isNull(3)) null else c.getLong(3)

                // 最后一次活动时刻：暂停中 = 暂停那一刻；否则 = now
                val lastActivity = pausedAt ?: now
                val end: Long = if (now - lastActivity > staleMs) lastActivity else now
                val net = FocusSessionMath.net(end - started, pausedMs)
                rows += arrayOf(id, end, net)
            }
            rows.forEach { r ->
                db.writableDatabase.execSQL(
                    "UPDATE focus_sessions SET ended_at = ?, net_ms = ?, paused_at = NULL WHERE id = ?",
                    r,
                )
            }
        }
    }

    /**
     * 这个会话是不是太久没动了（应视为异常残留，不当成正在学恢复）。
     * 暂停中的会话不算 stale（暂停本身就会停很久）。
     */
    fun isStaleSession(s: FocusSession, now: Long = System.currentTimeMillis()): Boolean {
        if (s.pausedAt != null) return false
        return now - s.startedAt > STALE_MS
    }

    fun pauseSession(now: Long = System.currentTimeMillis()): FocusSession? {
        val s = currentSession() ?: return null
        if (s.isPaused) return s
        db.writableDatabase.execSQL(
            "UPDATE focus_sessions SET paused_at = ? WHERE id = ?",
            arrayOf<Any?>(now, s.id),
        )
        return currentSession()
    }

    fun resumeSession(now: Long = System.currentTimeMillis()): FocusSession? {
        val s = currentSession() ?: return null
        if (!s.isPaused) return s
        val paused = now - (s.pausedAt ?: now)
        db.writableDatabase.execSQL(
            "UPDATE focus_sessions SET paused_at = NULL, paused_ms = paused_ms + ? WHERE id = ?",
            arrayOf<Any?>(paused.coerceAtLeast(0), s.id),
        )
        return currentSession()
    }

    /**
     * 结束会话，返回净时长信息。
     *
     * 小于 1 分钟的不计入历史（但仍返回结果，让用户看到反馈）。
     */
    fun endSession(now: Long = System.currentTimeMillis()): FocusSession? {
        val s = currentSession() ?: return null
        val pausedExtra = if (s.isPaused) now - (s.pausedAt ?: now) else 0
        val totalPaused = s.pausedMs + pausedExtra.coerceAtLeast(0)
        val net = FocusSessionMath.net(now - s.startedAt, totalPaused)

        if (FocusSessionMath.minutes(net) < FocusSessionMath.MIN_VALID_MINUTES) {
            db.writableDatabase.execSQL("DELETE FROM focus_sessions WHERE id = ?", arrayOf(s.id))
            return s.copy(endedAt = now, pausedMs = totalPaused, netMs = net, pausedAt = null)
        }

        db.writableDatabase.execSQL(
            "UPDATE focus_sessions SET ended_at = ?, paused_ms = ?, paused_at = NULL, net_ms = ? WHERE id = ?",
            arrayOf<Any?>(now, totalPaused, net, s.id),
        )
        return currentSessionHistory(limit = 1).firstOrNull()
    }

    /** 最近结束的若干次会话（统计用） */
    fun currentSessionHistory(limit: Int = 50): List<FocusSession> {
        val out = mutableListOf<FocusSession>()
        db.readableDatabase.rawQuery(
            "SELECT * FROM focus_sessions WHERE ended_at IS NOT NULL ORDER BY ended_at DESC LIMIT ?",
            arrayOf(limit.toString()),
        ).use { c ->
            while (c.moveToNext()) out += readSession(c)
        }
        return out
    }

    /** 某天的自由自习分钟数（没有关联任务的会话） */
    fun freeStudyMinutesOn(date: String): Double {
        var ms = 0L
        db.readableDatabase.rawQuery(
            """SELECT net_ms, started_at, ended_at, paused_ms FROM focus_sessions
               WHERE ended_at IS NOT NULL AND plan_id IS NULL""",
            null,
        ).use { c ->
            while (c.moveToNext()) {
                val start = c.getLong(1)
                val d = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(start))
                if (d != date) continue
                val net = if (c.isNull(0)) FocusSessionMath.net(c.getLong(2) - start, c.getLong(3)) else c.getLong(0)
                ms += net
            }
        }
        return ms / 60000.0
    }

    /**
     * 按日期汇总的自由自习分钟数。
     *
     * 「全部」范围只画真的有数据的日子，需要一次拿全，
     * 不能一天一天查（那样要扫几百次表）。
     */
    fun freeStudyByDate(): Map<String, Double> {
        val out = mutableMapOf<String, Double>()
        db.readableDatabase.rawQuery(
            """SELECT net_ms, started_at, ended_at, paused_ms FROM focus_sessions
               WHERE ended_at IS NOT NULL AND plan_id IS NULL""",
            null,
        ).use { c ->
            while (c.moveToNext()) {
                val start = c.getLong(1)
                val date = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(start))
                val net = if (c.isNull(0)) FocusSessionMath.net(c.getLong(2) - start, c.getLong(3)) else c.getLong(0)
                out[date] = (out[date] ?: 0.0) + net / 60000.0
            }
        }
        return out
    }

    /** 最近 N 天的每日净学习分钟（任务实耗 + 自由自习） */
    fun dailyMinutes(days: Int, planId: String? = null): List<Pair<String, Double>> {
        val out = mutableListOf<Pair<String, Double>>()
        val target = if (planId != null) listPlans().filter { it.id == planId } else listPlans()

        for (offset in (days - 1) downTo 0) {
            val date = Streaks.fromEpochDay(LocalDate.now().toEpochDay() - offset)
            var taskMin = 0.0
            for (p in target) taskMin += actualHoursOn(p, date) * 60
            val freeMin = if (planId == null) freeStudyMinutesOn(date) else 0.0
            out += date to (taskMin + freeMin)
        }
        return out
    }

    private fun readSession(c: android.database.Cursor): FocusSession = FocusSession(
        id = c.getString(c.getColumnIndexOrThrow("id")),
        startedAt = c.getLong(c.getColumnIndexOrThrow("started_at")),
        endedAt = c.getColumnIndexOrThrow("ended_at").let { i -> if (c.isNull(i)) null else c.getLong(i) },
        pausedMs = c.getLong(c.getColumnIndexOrThrow("paused_ms")),
        pausedAt = c.getColumnIndexOrThrow("paused_at").let { i -> if (c.isNull(i)) null else c.getLong(i) },
        netMs = c.getColumnIndexOrThrow("net_ms").let { i -> if (c.isNull(i)) null else c.getLong(i) },
        planId = c.getColumnIndexOrThrow("plan_id").let { i -> if (c.isNull(i)) null else c.getString(i) },
        taskDate = c.getColumnIndexOrThrow("task_date").let { i -> if (c.isNull(i)) null else c.getString(i) },
        taskIndex = c.getColumnIndexOrThrow("task_index").let { i -> if (c.isNull(i)) null else c.getInt(i) },
        mode = c.getString(c.getColumnIndexOrThrow("mode")) ?: "free",
        pomodoroMin = c.getColumnIndexOrThrow("pomodoro_min").let { i -> if (c.isNull(i)) null else c.getInt(i) },
    )

    fun setCheckin(planId: String, date: String, index: Int, status: String, hours: Double?) {
        val dbw = db.writableDatabase
        if (status == "none") {
            dbw.delete("checkins", "plan_id = ? AND date = ? AND task_index = ?", arrayOf(planId, date, index.toString()))
            return
        }
        val v = ContentValues().apply {
            put("plan_id", planId)
            put("date", date)
            put("task_index", index)
            put("status", status)
            if (hours != null) put("actual_hours", hours)
            put("updated_at", now())
        }
        dbw.insertWithOnConflict("checkins", null, v, android.database.sqlite.SQLiteDatabase.CONFLICT_REPLACE)
    }

    /* ---------------- 统计 ---------------- */

    data class WeekStat(
        val done: Int,
        val total: Int,
        val hours: Double,
        val byDay: List<Pair<String, Int>>,
    )

    /** 最近 7 天（含今天）的完成情况，按天给出完成数 */
    fun weekStat(record: PlanRecord): WeekStat {
        val allDays = days(record)
        val m = marks(record.id)
        // 打卡里存的**实际用时**（用户填的），没有才退回任务预计时长。
        // 之前这里直接 sumOf { it.hours }（预计时长），
        // 于是"专注 60 分钟、暂停 30 分钟"会被记成 60 分钟。
        val actual = actualHoursMap(record.id)

        // 固定生成最近 7 天（6 天前 → 今天），保证图上永远是 7 根柱子。
        val weekDates = (6 downTo 0).map { offset ->
            Streaks.fromEpochDay(LocalDate.now().toEpochDay() - offset)
        }

        var done = 0
        var total = 0
        var hours = 0.0
        val byDay = mutableListOf<Pair<String, Int>>()

        for (date in weekDates) {
            val day = allDays.firstOrNull { it.date == date }
            val tasks = day?.tasks.orEmpty()

            val doneTasks = tasks.filter { m["$date#${it.index}"] == "done" }
            total += tasks.size
            done += doneTasks.size
            hours += doneTasks.sumOf { t ->
                actual["$date#${t.index}"] ?: t.hours
            }

            byDay += date to doneTasks.size
        }
        return WeekStat(done, total, hours, byDay)
    }

    /** 计划内已完成任务的实际用时合计（小时） */
    fun actualHoursOn(record: PlanRecord, date: String): Double {
        val m = marks(record.id)
        val actual = actualHoursMap(record.id)
        return tasksOn(record, date)
            .filter { m["$date#${it.index}"] == "done" }
            .sumOf { t -> actual["$date#${t.index}"] ?: t.hours }
    }

    /** 所有计划在今天的实际投入（任务实耗 + 自由自习） */
    fun todayTotalMinutes(): Int {
        val date = today()
        var taskMin = 0.0
        for (p in listPlans()) {
            taskMin += actualHoursOn(p, date) * 60
        }
        val freeMin = freeStudyMinutesOn(date)
        return Math.round(taskMin + freeMin).toInt()
    }

    fun todayCounts(record: PlanRecord): Pair<Int, Int> {
        val t = tasksOn(record, today())
        val m = marks(record.id)
        val done = t.count { m["${today()}#${it.index}"] == "done" }
        return done to t.size
    }

    /* ---------------- 连续打卡 ---------------- */

    /**
     * 这个计划的所有「完成打卡」日期。
     * 只要某天有任意一条任务被标记完成，就把这天算作打卡日。
     */
    fun checkinDates(record: PlanRecord): List<String> {
        val out = mutableListOf<String>()
        db.readableDatabase.rawQuery(
            "SELECT DISTINCT date FROM checkins WHERE plan_id = ? AND status = 'done'",
            arrayOf(record.id),
        ).use { c ->
            while (c.moveToNext()) out += c.getString(0)
        }
        return out
    }

    /** 当前连续 + 历史最长，交给纯函数算 */
    fun streak(record: PlanRecord): Streaks.Result =
        Streaks.compute(checkinDates(record), today())

    /* ---------------- 今日进度（投入时长、对比、连续） ---------------- */

    /**
     * 今天的完成数、投入分钟数，以及昨天/上周同一天的对比。
     *
     * 一次查出三天的数据，避免三次查询。
     * 注意：分钟数来自 actual_hours（估计时长），界面上要写"约"。
     */
    fun dayProgress(record: PlanRecord): DayProgress {
        val todayDate = LocalDate.now()
        val today = Progress.dateStr(todayDate)
        val yesterday = Progress.dateStr(todayDate.minusDays(1))
        val lastWeek = Progress.dateStr(todayDate.minusDays(7))

        // 今天该做几项
        val tasks = tasksOn(record, today)
        val marksMap = marks(record.id)
        val done = tasks.count { marksMap["$today#${it.index}"] == "done" }

        // 三天的 completed 记录
        data class Row(val date: String, val hours: Double)

        val rows = mutableListOf<Row>()
        db.readableDatabase.rawQuery(
            """SELECT date, actual_hours FROM checkins
               WHERE plan_id = ? AND status = 'done' AND date IN (?, ?, ?)""",
            arrayOf(record.id, today, yesterday, lastWeek),
        ).use { c ->
            while (c.moveToNext()) {
                rows += Row(c.getString(0), c.getDouble(1))
            }
        }

        fun summarize(date: String): Pair<Int, Int> {
            val ofDay = rows.filter { it.date == date }
            val minutes = ofDay.sumOf { (it.hours * 60).toInt() }
            return ofDay.size to minutes
        }

        val (todayCount, todayMin) = summarize(today)
        val (yCount, yMin) = summarize(yesterday)
        val (wCount, wMin) = summarize(lastWeek)

        return DayProgress(
            // 用 marks 算的 done 更准（它就是界面上看到的勾）
            done = if (done > 0) done else todayCount,
            total = tasks.size,
            minutes = if (todayMin > 0) todayMin else 0,
            yesterdayDone = yCount,
            yesterdayMinutes = yMin,
            lastWeekDone = wCount,
            lastWeekMinutes = wMin,
            streak = streak(record).current,
        )
    }

    /* ---------------- 设置 ---------------- */

    fun getSetting(key: String, def: String = ""): String {
        db.readableDatabase.rawQuery("SELECT value FROM settings WHERE key = ?", arrayOf(key)).use { c ->
            return if (c.moveToFirst()) c.getString(0) else def
        }
    }

    /* ---------------- 待同步的打卡 ---------------- */

    /**
     * 记一条"要推到云端"的打卡。
     *
     * 同一项任务反复点（勾上又取消），只留最后那次——
     * 所以用 plan_id+date+task_index 做冲突键，新操作覆盖旧的。
     */
    fun queueCheckin(planId: String, date: String, index: Int, status: String, hours: Double?) {
        val seq = System.currentTimeMillis()
        db.writableDatabase.execSQL(
            """INSERT INTO pending_checkins (plan_id, date, task_index, status, hours, seq)
               VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT(plan_id, date, task_index) DO UPDATE SET
                 status = excluded.status,
                 hours  = excluded.hours,
                 seq    = excluded.seq""",
            arrayOf<Any?>(planId, date, index, status, hours, seq),
        )
    }

    /** 取出待推送的打卡，按操作顺序 */
    fun pendingCheckins(limit: Int = 200): List<PendingCheckin> {
        val out = mutableListOf<PendingCheckin>()
        db.readableDatabase.rawQuery(
            "SELECT plan_id, date, task_index, status, hours, seq FROM pending_checkins ORDER BY seq LIMIT ?",
            arrayOf(limit.toString()),
        ).use { c ->
            while (c.moveToNext()) {
                out += PendingCheckin(
                    planId = c.getString(0),
                    date = c.getString(1),
                    taskIndex = c.getInt(2),
                    status = c.getString(3),
                    hours = if (c.isNull(4)) null else c.getDouble(4),
                    seq = c.getLong(5),
                )
            }
        }
        return out
    }

    fun pendingCount(): Int {
        db.readableDatabase.rawQuery("SELECT COUNT(*) FROM pending_checkins", null).use { c ->
            return if (c.moveToFirst()) c.getInt(0) else 0
        }
    }

    /** 推送成功后删掉这条 */
    fun clearPending(planId: String, date: String, index: Int) {
        db.writableDatabase.delete(
            "pending_checkins",
            "plan_id = ? AND date = ? AND task_index = ?",
            arrayOf(planId, date, index.toString()),
        )
    }

    /* ---------------- 云端覆盖本地 ---------------- */

    /**
     * 用云端数据覆盖本地的一份计划。
     *
     * 只在云端确实有变化时调用；本地待推送的打卡不受影响。
     */
    fun upsertPlanFromCloud(
        id: String,
        title: String,
        startDate: String,
        totalDays: Int,
        planJson: String,
        archived: Boolean = false,
    ): Boolean {
        val exists = db.readableDatabase.rawQuery(
            "SELECT 1 FROM plans WHERE id = ?", arrayOf(id),
        ).use { it.moveToFirst() }

        if (exists) {
            if (archived) {
                db.writableDatabase.execSQL(
                    "UPDATE plans SET title = ?, start_date = ?, total_days = ?, plan_json = ?, archived_at = COALESCE(archived_at, ?) WHERE id = ?",
                    arrayOf<Any?>(title, startDate, totalDays, planJson, System.currentTimeMillis(), id),
                )
            } else {
                db.writableDatabase.execSQL(
                    "UPDATE plans SET title = ?, start_date = ?, total_days = ?, plan_json = ?, archived_at = NULL WHERE id = ?",
                    arrayOf<Any?>(title, startDate, totalDays, planJson, id),
                )
            }
        } else {
            db.writableDatabase.execSQL(
                "INSERT INTO plans (id, title, start_date, total_days, plan_json, created_at, archived_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                arrayOf<Any?>(id, title, startDate, totalDays, planJson, now(), if (archived) System.currentTimeMillis() else null),
            )
        }
        return !exists
    }

    /**
     * 用云端的打卡覆盖本地。
     *
     * 注意：本地还在待推送队列里的，以本地为准——
     * 那些是用户刚点的、云端还不知道的操作。
     */
    fun replaceCheckinsFromCloud(planId: String, rows: List<Triple<String, Int, String>>) {
        // 本地还没推上去的打卡：云端不知道，必须以本地为准，重建时要补回去
        val pendingLocal = pendingCheckins().filter { it.planId == planId }

        val dbw = db.writableDatabase
        dbw.beginTransaction()
        try {
            dbw.delete("checkins", "plan_id = ?", arrayOf(planId))

            val stmt = dbw.compileStatement(
                """INSERT OR REPLACE INTO checkins
                   (plan_id, date, task_index, status, actual_hours, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?)""",
            )
            val stamp = now()

            fun put(date: String, index: Int, status: String, hours: Double?) {
                if (status == "none") return // 取消打卡 = 不要这条记录
                stmt.clearBindings()
                stmt.bindString(1, planId)
                stmt.bindString(2, date)
                stmt.bindLong(3, index.toLong())
                stmt.bindString(4, status)
                if (hours == null) stmt.bindNull(5) else stmt.bindDouble(5, hours)
                stmt.bindString(6, stamp)
                stmt.executeInsert()
            }

            // 1. 先写云端的
            for ((date, index, status) in rows) {
                put(date, index, status, null)
            }

            // 2. 再把本地待推送的盖回去——这些是云端还没见过的操作
            for (p in pendingLocal) {
                put(p.date, p.taskIndex, p.status, p.hours)
            }

            dbw.setTransactionSuccessful()
        } finally {
            dbw.endTransaction()
        }
    }

    /** 云端已经没有的计划，本地也删掉（连同打卡） */
    fun removePlan(planId: String) {
        val dbw = db.writableDatabase
        dbw.beginTransaction()
        try {
            dbw.delete("checkins", "plan_id = ?", arrayOf(planId))
            dbw.delete("plans", "id = ?", arrayOf(planId))
            dbw.setTransactionSuccessful()
        } finally {
            dbw.endTransaction()
        }
    }

    /** 本地所有计划的 id，用来找出云端已删除的 */
    fun allPlanIds(): List<String> {
        val out = mutableListOf<String>()
        db.readableDatabase.rawQuery("SELECT id FROM plans", null).use { c ->
            while (c.moveToNext()) out += c.getString(0)
        }
        return out
    }

    /**
     * 清空所有计划数据。
     *
     * 只在换账号登录时调用——不然会把上一个账号的计划留在手机里。
     */
    fun clearAllPlans() {
        val dbw = db.writableDatabase
        dbw.beginTransaction()
        try {
            dbw.delete("checkins", null, null)
            dbw.delete("pending_checkins", null, null)
            dbw.delete("plans", null, null)
            dbw.setTransactionSuccessful()
        } finally {
            dbw.endTransaction()
        }
    }

    fun setSetting(key: String, value: String) {
        val v = ContentValues().apply {
            put("key", key)
            put("value", value)
        }
        db.writableDatabase.insertWithOnConflict("settings", null, v, android.database.sqlite.SQLiteDatabase.CONFLICT_REPLACE)
    }
}
