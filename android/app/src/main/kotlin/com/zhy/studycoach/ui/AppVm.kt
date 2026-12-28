package com.zhy.studycoach.ui

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.zhy.studycoach.data.BuddyList
import com.zhy.studycoach.data.LoadSuggestion
import com.zhy.studycoach.data.ChatRules
import com.zhy.studycoach.data.Message
import com.zhy.studycoach.data.PetNudge
import com.zhy.studycoach.data.PetState
import com.zhy.studycoach.data.PlanRecord
import com.zhy.studycoach.data.Profile
import com.zhy.studycoach.data.ProfileRules
import com.zhy.studycoach.data.Remote
import kotlinx.coroutines.withContext
import kotlinx.coroutines.Dispatchers
import com.zhy.studycoach.data.Syncer
import com.zhy.studycoach.data.SyncReport
import com.zhy.studycoach.data.Store
import com.zhy.studycoach.data.toCloudJson
import com.zhy.studycoach.data.str
import kotlinx.coroutines.launch
import org.json.JSONObject

class AppVm(app: Application) : AndroidViewModel(app) {

    val store = Store(app)
    val remote = Remote(app)

    /* ---------------- 专注自习 ---------------- */

    /** 当前进行中的会话；null 表示不在专注 */
    var focus by mutableStateOf<com.zhy.studycoach.data.FocusSession?>(null)
        private set

    /** 每秒刷新的时钟，界面用它来画计时 */
    var clock by mutableStateOf(System.currentTimeMillis())
        private set

    /** 专注页正在对待的任务（任务专注模式） */
    var focusTask by mutableStateOf<com.zhy.studycoach.data.Task?>(null)
    var focusTaskPlanTitle by mutableStateOf("")

    /* ---------------- 专注页音乐 ---------------- */

    private val focusMusic = FocusMusicPlayer()

    /** 环境音是否在响 */
    var musicOn by mutableStateOf(false)
        private set

    /** 当前曲目 key（canon | kiss | whispers | clair），从设置里恢复 */
    var musicKind by mutableStateOf(store.getSetting("focus_music_kind", "canon").let { k -> if (FocusMusicPlayer.TRACKS.any { it.key == k }) k else "canon" })
        private set

    /** 是否希望进入专注页时自动开始（默认开） */
    var musicAuto by mutableStateOf(store.getSetting("focus_music_auto", "1") == "1")
        private set

    fun toggleFocusMusic() {
        if (focusMusic.isPlaying) {
            focusMusic.stop()
            musicOn = false
        } else {
            focusMusic.start(getApplication(), musicKind)
            musicOn = focusMusic.isPlaying
        }
    }

    fun setAutoMusic(on: Boolean) {
        musicAuto = on
        store.setSetting("focus_music_auto", if (on) "1" else "0")
    }

        fun chooseMusicKind(key: String) {
        musicKind = key
        store.setSetting("focus_music_kind", key)
        // 点曲目就直接放（没开也开起来）
        focusMusic.start(getApplication(), key)
        musicOn = focusMusic.isPlaying
    }

    fun stopFocusMusic() {
        focusMusic.stop()
        musicOn = false
    }

    /** 开始专注时按偏好自动开音乐 */
    private fun maybeAutoMusic() {
        if (musicAuto && !focusMusic.isPlaying) {
            focusMusic.start(getApplication(), musicKind)
            musicOn = focusMusic.isPlaying
        }
    }

    /** 番茄钟设定（分钟），0 表示不开。初始跟着设置里的「专注时长」走 */
    var pomodoroMin by mutableStateOf(
        store.getSetting("set_focus_minutes", "25").toIntOrNull() ?: 25
    )
        private set

    /** 结束后的结算，等用户决定是否标记完成 */
    var focusSummary by mutableStateOf<FocusSummary?>(null)
        private set

    data class FocusSummary(
        val netMs: Long,
        val minutes: Int,
        val hours: Double,
        val tooShort: Boolean,
        val planId: String?,
        val taskDate: String?,
        val taskIndex: Int?,
        val taskContent: String?,
        /** 今天累计（含这次） */
        val todayMinutes: Int = 0,
        /** 今天已完成 / 总数（计划维度） */
        val todayDone: Int = 0,
        val todayTotal: Int = 0,
        /** 连续学习天数 */
        val streak: Int = 0,
    )

    /** 每秒推进时钟（只在有会话时跑） */
    private var ticker: kotlinx.coroutines.Job? = null

    private fun startTicker() {
        ticker?.cancel()
        ticker = viewModelScope.launch {
            var ticks = 0
            while (true) {
                kotlinx.coroutines.delay(1000)
                clock = System.currentTimeMillis()
                ticks += 1
                // 每 60 秒给服务端一次心跳，避免被判定为 stale（3 小时没心跳就收尾）
                if (ticks % 60 == 0 && focus != null) syncSession("ping")
            }
        }
    }

    private fun stopTicker() {
        ticker?.cancel()
        ticker = null
    }

    /** App 启动时恢复上次没结束的会话 */
    fun restoreFocus() {
        val s = store.currentSession() ?: return
        // 超过 3 小时没动（STALE_MS）的残留会话不恢复：
        // 那是 App 被杀/崩溃后的残留，直接收尾掉，别让用户回来看到"学了 20 小时"。
        if (store.isStaleSession(s)) {
            runCatching { store.closeStaleSessions() }
            return
        }
        focus = s
        clock = System.currentTimeMillis()
        startTicker()
        maybeAutoMusic()
        // 恢复关联的任务信息
        if (s.planId != null && s.taskDate != null && s.taskIndex != null) {
            val record = store.getPlan(s.planId)
            if (record != null) {
                focusTask = store.tasksOn(record, s.taskDate).firstOrNull { it.index == s.taskIndex }
                focusTaskPlanTitle = record.title
            }
        }
        // 本地已恢复的会话如果服务端没有（比如上次同步没成功），补一次 start
        syncSession("start", focusTask)
    }

    fun startFocus(task: com.zhy.studycoach.data.Task? = null, planTitle: String = "") {
        focusTask = task
        focusTaskPlanTitle = planTitle
        val s = store.startSession(
            planId = task?.planId,
            taskDate = task?.date,
            taskIndex = task?.index,
            mode = if (pomodoroMin > 0) "pomodoro" else if (task != null) "task" else "free",
            pomodoroMin = if (pomodoroMin > 0) pomodoroMin else null,
        )
        focus = s
        clock = System.currentTimeMillis()
        startTicker()
        version += 1

        // 同步到服务端（Web 才能看到"正在学"）
        syncSession("start", task)

        // 环境音：按偏好自动开（用户随时可在专注页关掉）
        maybeAutoMusic()
    }

    fun pauseFocus() {
        focus = store.pauseSession()
        clock = System.currentTimeMillis()
        version += 1
        syncSession("pause")
    }

    fun resumeFocus() {
        focus = store.resumeSession()
        clock = System.currentTimeMillis()
        version += 1
        syncSession("resume")
    }

    /**
     * 把会话动作同步到服务端。
     *
     * 失败不打断本地计时（离线优先）；下次 ping 会补上。
     * 心跳由 ticker 每 60 秒发一次（服务端 STALE_HOURS=3 小时没心跳就判 stale）。
     */
    private fun syncSession(action: String, task: com.zhy.studycoach.data.Task? = null) {
        val body = org.json.JSONObject()
        if (task != null) {
            body.put("taskId", task.planId)
            body.put("taskDate", task.date)
            body.put("taskIndex", task.index)
        }
        body.put("mode", if (pomodoroMin > 0) "pomodoro" else if (task != null) "task" else "free")
        if (pomodoroMin > 0) body.put("pomodoroMin", pomodoroMin)

        viewModelScope.launch {
            runCatching {
                withContext(Dispatchers.IO) { remote.sessionSync(action, body) }
            }
        }
    }

    fun setPomodoro(min: Int) {
        pomodoroMin = min
    }

    /** 结束专注：算净时长，弹出结算让用户决定是否标记完成 */
    fun endFocus() {
        val s = focus ?: store.currentSession() ?: return
        val ended = store.endSession()
        stopTicker()
        stopFocusMusic()
        focus = null
        // 同步结束到服务端，Web 立刻不再显示"正在学"
        syncSession("end")

        val netMs = ended?.netMs ?: 0L
        val minutes = com.zhy.studycoach.data.FocusSessionMath.minutes(netMs)
        val tooShort = ended?.netMs == 0L || minutes < 1

        // 学习总结要的数字：今天累计、今天做完几项、连续天数
        val todayMin = runCatching { todayMinutes() }.getOrDefault(0)
        val (todayDoneCount, todayTotalCount) = runCatching {
            val plan = s.planId?.let { store.getPlan(it) } ?: current
            if (plan != null) store.todayCounts(plan) else 0 to 0
        }.getOrDefault(0 to 0)
        val streakDays = runCatching {
            store.streak(store.getPlan(s.planId ?: current?.id ?: "") ?: current ?: plans.firstOrNull()!!).current
        }.getOrDefault(0)

        focusSummary = FocusSummary(
            netMs = netMs,
            minutes = minutes,
            hours = com.zhy.studycoach.data.FocusSessionMath.hours(netMs),
            tooShort = tooShort,
            planId = s.planId,
            taskDate = s.taskDate,
            taskIndex = s.taskIndex,
            taskContent = focusTask?.content,
            todayMinutes = todayMin,
            todayDone = todayDoneCount,
            todayTotal = todayTotalCount,
            streak = streakDays,
        )
        version += 1
    }

    fun dismissSummary() {
        focusSummary = null
        focusTask = null
        focusTaskPlanTitle = ""
    }

    /** 结算里点"标记为完成"：用这次净时长作为实际用时，之后还能改 */
    fun completeFromSummary(hours: Double) {
        val sum = focusSummary ?: return
        if (sum.planId == null || sum.taskDate == null || sum.taskIndex == null) {
            dismissSummary()
            return
        }
        checkout(sum.planId, sum.taskDate, sum.taskIndex, hours, true)
        dismissSummary()
        // 打卡后让所有界面重新读：今日进度、今日投入、计划卡片都要立刻变
        version += 1
    }

    /* ---------------- 归档 ---------------- */

    fun setArchived(planId: String, archived: Boolean) {
        store.setArchived(planId, archived)
        refresh()
        if (!loggedIn) return
        // 之前只改了手机本地，云端不知道，换设备/重新登录后就丢了。
        // 现在同步到云端，再由同步拉回来，归档状态才能跨设备保留。
        viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) { remote.archivePlan(planId, archived) }
            } catch (e: Exception) {
                // 云端没保存成功就撤回本地改动，避免界面和云端不一致
                store.setArchived(planId, !archived)
                refresh()
                toastMsg = "归档同步失败：${e.message?.take(40) ?: "网络错误"}"
            }
        }
    }

    /* ---------------- 今日总投入 ---------------- */

    /** 今日总投入分钟数（任务实耗 + 自由自习，统一口径） */
    fun todayMinutes(): Int = store.todayTotalMinutes()

    /* ---------------- 卷卷：建议 + 计划调整 ---------------- */

    /** 当前建议（来自服务端真实数据算出的） */
    var advice by mutableStateOf<com.zhy.studycoach.data.PetAdvice?>(null)
        private set

    /** 建议数据是否加载完成 */
    var adviceLoading by mutableStateOf(false)
        private set

    /** 建议加载失败的原因（网络问题时显示 + 重试） */
    var adviceError by mutableStateOf<String?>(null)
        private set

    /** 用户把今日建议卡片收起来了（记在本地，当天有效） */
    var adviceHidden by mutableStateOf(
        store.getSetting("advice_hidden_date", "") == com.zhy.studycoach.data.Store.today(),
    )
        private set

    /** 卷卷浮球是否展开 */
    var petOpen by mutableStateOf(false)

    /**
     * 气泡是否展开到完整内容。
     *
     * 分两级：收起态只显示一行（像朋友在旁边嘀咕一句），
     * 展开才看完整的正文和操作——避免默认就铺一大块，
     * 把任务和打卡挤下去。
     */
    var petExpanded by mutableStateOf(false)

    /** 卷卷浮球是否被用户隐藏 */
    var petFabHidden by mutableStateOf(store.getSetting("pet_fab_hidden", "0") == "1")
        private set

    /**
     * 设置（本地真实来源，落 Store 的 settings 表）。
     *
     * 每次改都会：1) 写本地（立即生效）2) 丢到云端 /api/settings（跨设备同步）。
     */
    var settings by mutableStateOf(loadSettingsFromStore())
        private set

    /** 设置本地修改版本：防止切换外观时旧请求/旧轮询回来把新主题覆盖掉 */
    private var settingsEditSeq = 0

    /** 设置改完那一刻的云端同步结果（给设置页显示"已保存"） */
    var settingsSyncMsg by mutableStateOf<String?>(null)

    private fun loadSettingsFromStore(): com.zhy.studycoach.data.AppSettings {
        val d = com.zhy.studycoach.data.AppSettings()
        return com.zhy.studycoach.data.AppSettings(
            petMemory = store.getSetting("set_pet_memory", if (d.petMemory) "1" else "0") == "1",
            petQuietStart = store.getSetting("set_quiet_start", d.petQuietStart.toString()).toIntOrNull() ?: d.petQuietStart,
            petQuietEnd = store.getSetting("set_quiet_end", d.petQuietEnd.toString()).toIntOrNull() ?: d.petQuietEnd,
            petProactive = store.getSetting("set_pet_proactive", if (d.petProactive) "1" else "0") == "1",
            petFloat = store.getSetting("set_pet_float", if (d.petFloat) "1" else "0") == "1",
            dailyBudget = store.getSetting("set_daily_budget", d.dailyBudget.toString()).toDoubleOrNull() ?: d.dailyBudget,
            remindTime = store.getSetting("set_remind_time", d.remindTime).ifBlank { d.remindTime },
            focusMinutes = store.getSetting("set_focus_minutes", d.focusMinutes.toString()).toIntOrNull() ?: d.focusMinutes,
            breakMinutes = store.getSetting("set_break_minutes", d.breakMinutes.toString()).toIntOrNull() ?: d.breakMinutes,
            theme = store.getSetting("set_theme", d.theme).ifBlank { d.theme }
                .let { if (it == "dark") "dark" else "light" },
            showTask = store.getSetting("set_show_task", if (d.showTask) "1" else "0") == "1",
            showStatus = store.getSetting("set_show_status", if (d.showStatus) "1" else "0") == "1",
            showHours = store.getSetting("set_show_hours", if (d.showHours) "1" else "0") == "1",
        )
    }

    private fun persistSettingsLocally(s: com.zhy.studycoach.data.AppSettings) {
        store.setSetting("set_pet_memory", if (s.petMemory) "1" else "0")
        store.setSetting("set_quiet_start", s.petQuietStart.toString())
        store.setSetting("set_quiet_end", s.petQuietEnd.toString())
        store.setSetting("set_pet_proactive", if (s.petProactive) "1" else "0")
        store.setSetting("set_pet_float", if (s.petFloat) "1" else "0")
        store.setSetting("set_daily_budget", s.dailyBudget.toString())
        store.setSetting("set_remind_time", s.remindTime)
        store.setSetting("set_focus_minutes", s.focusMinutes.toString())
        store.setSetting("set_break_minutes", s.breakMinutes.toString())
        store.setSetting("set_theme", s.theme)
        store.setSetting("set_show_task", if (s.showTask) "1" else "0")
        store.setSetting("set_show_status", if (s.showStatus) "1" else "0")
        store.setSetting("set_show_hours", if (s.showHours) "1" else "0")
        // 老字段同步：budget / show_task 的镜像，保持其它模块读到一致
        store.setSetting("daily_budget", s.dailyBudget.toString())
        store.setSetting("show_task", if (s.showTask) "1" else "0")
        // 卷卷悬浮开关 → petFabHidden（1 = 隐藏）
        store.setSetting("pet_fab_hidden", if (s.petFloat) "0" else "1")
        petFabHidden = !s.petFloat
    }

    /**
     * 改设置：本地先写（立即生效），再尽力同步到云端。
     */
    fun updateSettings(transform: (com.zhy.studycoach.data.AppSettings) -> com.zhy.studycoach.data.AppSettings) {
        val next = transform(settings)
        val editSeq = ++settingsEditSeq
        val remindChanged = next.remindTime != settings.remindTime
        settings = next
        persistSettingsLocally(next)
        version += 1

        // 提醒时间变了 → 重新排 WorkManager 周期任务
        if (remindChanged) {
            runCatching {
                com.zhy.studycoach.notify.ReminderScheduler.schedule(getApplication())
            }
        }

        // 同步云端
        viewModelScope.launch {
            try {
                val body = next.toCloudJson()
                val s = withContext(Dispatchers.IO) { remote.updateSettings(body) }
                if (settingsEditSeq == editSeq) {
                    settingsSyncMsg = "已保存"
                    // 云端可能归一化过（比如小数位），以云端为准
                    if (s.length() > 0) {
                        val fromCloud = com.zhy.studycoach.data.appSettingsFromJson(s)
                        settings = fromCloud
                        persistSettingsLocally(fromCloud)
                    }
                }
            } catch (e: Exception) {
                if (settingsEditSeq == editSeq) {
                    settingsSyncMsg = "已存本地，云端同步失败：${e.message?.take(40) ?: ""}"
                }
            }
            version += 1
        }
    }

    /** 从云端拉一次设置（登录后 / 打开设置页时） */
    fun pullSettings() {
        if (!loggedIn) return
        val seqAtStart = settingsEditSeq
        viewModelScope.launch {
            try {
                val s = withContext(Dispatchers.IO) { remote.fetchSettings() }
                // 如果拉取期间用户刚切换了外观，这个旧结果不能盖掉刚点的主题
                if (s.length() > 0 && settingsEditSeq == seqAtStart) {
                    val fromCloud = com.zhy.studycoach.data.appSettingsFromJson(s)
                    settings = fromCloud
                    persistSettingsLocally(fromCloud)
                    version += 1
                }
            } catch (_: Exception) {
                // 拉不到就用本地——离线也能用
            }
        }
    }

    /** 可撤销的调整 */
    var undoable by mutableStateOf<com.zhy.studycoach.data.Undoable?>(null)
        private set

    /** 正在等待用户确认的计划调整 */
    var pendingChange by mutableStateOf<com.zhy.studycoach.data.PlanChangePreview?>(null)

    /** 确认/撤销中的状态 */
    var changeBusy by mutableStateOf(false)
        private set
    var changeMessage by mutableStateOf<String?>(null)
        private set

    /** 拉今日建议。focusing 时也照拉（服务端会判断要不要主动推） */
    fun loadAdvice() {
        if (adviceLoading) return
        adviceLoading = true
        adviceError = null
        viewModelScope.launch {
            try {
                val o = withContext(Dispatchers.IO) { remote.petAdvice(proactive = false) }
                android.util.Log.d("StudyCoach", "advice: ${o.optString("advice")}")
                advice = parseAdvice(o.optJSONObject("advice"))
                o.optJSONObject("undoable")?.let {
                    undoable = com.zhy.studycoach.data.Undoable(it.str("id"), it.str("summary"))
                } ?: run { undoable = null }
            } catch (e: Exception) {
                adviceError = e.message ?: "拿不到建议"
            } finally {
                adviceLoading = false
            }
        }
    }

    /** 把服务端返回的建议 JSON 转成数据类 */
    private fun parseAdvice(o: org.json.JSONObject?): com.zhy.studycoach.data.PetAdvice? {
        if (o == null) return null
        val actions = mutableListOf<com.zhy.studycoach.data.PetAction>()
        o.optJSONArray("actions")?.let { arr ->
            for (i in 0 until arr.length()) {
                val a = arr.optJSONObject(i) ?: continue
                val payload = a.optJSONObject("payload") ?: org.json.JSONObject()
                actions += com.zhy.studycoach.data.PetAction(
                    type = a.str("type"),
                    label = a.str("label"),
                    planId = payload.optString("planId").takeIf { it.isNotBlank() },
                    index = if (payload.has("index")) payload.optInt("index") else null,
                    date = payload.optString("date").takeIf { it.isNotBlank() },
                )
            }
        }
        return com.zhy.studycoach.data.PetAdvice(
            kind = o.optString("kind"),
            title = o.optString("title"),
            body = o.optString("body"),
            reason = o.optString("reason"),
            actions = actions,
        )
    }

    fun dismissAdviceCard() {
        adviceHidden = true
        store.setSetting("advice_hidden_date", com.zhy.studycoach.data.Store.today())
    }

    fun hidePetFab() {
        petFabHidden = true
        petOpen = false
        store.setSetting("pet_fab_hidden", "1")
    }

    fun showPetFab() {
        petFabHidden = false
        store.setSetting("pet_fab_hidden", "0")
    }

    /** 预览一次调整（用户点建议里的动作时调用） */
    fun previewChange(type: String, planId: String, extra: org.json.JSONObject? = null) {
        if (changeBusy) return
        changeBusy = true
        changeMessage = null
        viewModelScope.launch {
            try {
                pendingChange = withContext(Dispatchers.IO) { remote.petPlanPreview(type, planId, extra) }
            } catch (e: Exception) {
                changeMessage = e.message ?: "算不出这个调整"
            } finally {
                changeBusy = false
            }
        }
    }

    fun cancelChange() {
        pendingChange = null
        changeMessage = null
    }

    /** 确认执行 */
    fun applyChange(onDone: () -> Unit = {}) {
        val pc = pendingChange ?: return
        if (changeBusy) return
        changeBusy = true
        viewModelScope.launch {
            try {
                val id = withContext(Dispatchers.IO) {
                    remote.petPlanApply(pc.type, pc.planId, pc.planJson, pc.summary)
                }
                undoable = com.zhy.studycoach.data.Undoable(id, pc.summary)
                changeMessage = "改好了。不满意可以点撤销。"
                pendingChange = null
                // 拉最新计划，让首页、计划页立刻同步
                syncAll(silent = true)
                refresh()
                loadAdvice()
                onDone()
            } catch (e: Exception) {
                changeMessage = e.message ?: "改失败了"
            } finally {
                changeBusy = false
            }
        }
    }

    /** 撤销最近一次调整 */
    fun undoChange() {
        if (changeBusy) return
        changeBusy = true
        viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) { remote.petPlanUndo(undoable?.id) }
                changeMessage = "已经撤销了。"
                undoable = null
                syncAll(silent = true)
                refresh()
                loadAdvice()
            } catch (e: Exception) {
                changeMessage = e.message ?: "撤销失败"
            } finally {
                changeBusy = false
            }
        }
    }

    fun clearChangeMessage() {
        changeMessage = null
    }

    /**
     * 把服务端返回的 preview JSON 转成确认弹窗要的数据。
     *
     * 和 /api/pet/plan 的预览格式完全一致，所以聊天和点卡片
     * 走的是同一个对话框，用户看到的说明也一样。
     */
    private fun previewFromServer(o: org.json.JSONObject): com.zhy.studycoach.data.PlanChangePreview {
        val diff = o.optJSONObject("diff") ?: org.json.JSONObject()
        val samples = mutableListOf<com.zhy.studycoach.data.ChangeSample>()
        diff.optJSONArray("sample")?.let { arr ->
            for (i in 0 until arr.length()) {
                val s = arr.optJSONObject(i) ?: continue
                samples += com.zhy.studycoach.data.ChangeSample(
                    date = s.optString("date"),
                    beforeCount = s.optInt("beforeCount"),
                    afterCount = s.optInt("afterCount"),
                    beforeHours = s.optDouble("beforeHours", 0.0),
                    afterHours = s.optDouble("afterHours", 0.0),
                )
            }
        }
        return com.zhy.studycoach.data.PlanChangePreview(
            type = o.optString("type"),
            planId = o.optString("planId"),
            title = o.optString("title"),
            summary = o.optString("summary"),
            changedDays = diff.optInt("changedDays"),
            frozenDays = diff.optInt("frozenDays"),
            hoursBefore = diff.optDouble("hoursBefore", 0.0),
            hoursAfter = diff.optDouble("hoursAfter", 0.0),
            samples = samples,
            planJson = o.optJSONObject("plan")?.toString() ?: "{}",
        )
    }

    var plans by mutableStateOf<List<PlanRecord>>(emptyList())
        private set
    var selectedId by mutableStateOf<String?>(null)
    var loading by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
    var loggedIn by mutableStateOf(remote.loggedIn)
        private set
    var nickname by mutableStateOf(store.getSetting("nickname", "同学"))
    var remindOn by mutableStateOf(store.getSetting("remind", "1") == "1")
        private set
    var version by mutableStateOf(0)
        private set

    /** 通用提示（同步失败/删除失败等） */
    var toastMsg by mutableStateOf<String?>(null)

    /* ---------------- 我的 ---------------- */

    /** 云端个人资料（含学习号）；null 表示还没加载或加载失败 */
    var profile by mutableStateOf<Profile?>(null)
        private set
    var profileLoading by mutableStateOf(false)
        private set
    var profileError by mutableStateOf<String?>(null)
        private set

    /* ---------------- 个人中心统计 ---------------- */

    /** 云端真实统计（日历/累计时长/完成/连续天数）。null = 还没拉到 */
    var profileStats by mutableStateOf<org.json.JSONObject?>(null)
        private set
    var profileStatsLoading by mutableStateOf(false)
        private set
    var profileStatsError by mutableStateOf<String?>(null)
        private set

    /** 清空卷卷的全部 AI 记忆 */
    fun forgetAllMemory() {
        viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) {
                    remote.petMemoryUpdate(org.json.JSONObject().put("forgetAll", true))
                }
                memoryToast = "已清空 AI 记忆"
            } catch (e: Exception) {
                memoryToast = "清空失败：" + (e.message?.take(40) ?: "")
            }
        }
    }

    var memoryToast by mutableStateOf<String?>(null)

    /** 卷卷的 AI 记忆列表（设置页「查看 AI 记忆」用） */
    var memories by mutableStateOf<List<MemoryItem>>(emptyList())
        private set
    var memoryLoading by mutableStateOf(false)
        private set

    data class MemoryItem(val id: String, val label: String, val text: String)

    /** 拉记忆列表 */
    fun loadMemories() {
        memoryLoading = true
        viewModelScope.launch {
            try {
                val o = withContext(Dispatchers.IO) { remote.petMemory() }
                val arr = o.optJSONArray("memories")
                val list = mutableListOf<MemoryItem>()
                if (arr != null) {
                    for (i in 0 until arr.length()) {
                        val m = arr.optJSONObject(i) ?: continue
                        list += MemoryItem(
                            id = m.optString("id"),
                            label = m.optString("label", "记忆"),
                            text = m.optString("text"),
                        )
                    }
                }
                memories = list
            } catch (e: Exception) {
                memoryToast = "读取记忆失败：" + (e.message?.take(40) ?: "")
            } finally {
                memoryLoading = false
            }
        }
    }

    /** 删一条记忆 */
    fun forgetMemory(id: String) {
        viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) {
                    remote.petMemoryUpdate(org.json.JSONObject().put("forget", id))
                }
                memories = memories.filter { it.id != id }
            } catch (e: Exception) {
                memoryToast = "删除失败：" + (e.message?.take(40) ?: "")
            }
        }
    }
    /** 拉个人中心统计（我的页进入时/下拉刷新） */
    fun loadProfileStats() {
        if (!loggedIn) return
        profileStatsLoading = true
        profileStatsError = null
        viewModelScope.launch {
            try {
                val s = withContext(Dispatchers.IO) { remote.profileStats() }
                profileStats = s
            } catch (e: Exception) {
                profileStatsError = e.message ?: "统计加载失败"
            } finally {
                profileStatsLoading = false
            }
        }
    }

    /* ---------------- 数据导出 ---------------- */

    /** 导出 JSON 文本；成功给路径，失败给错误 */
    var exportResult by mutableStateOf<String?>(null)
        private set
    var exportBusy by mutableStateOf(false)
        private set

    fun exportData(onSaved: (String) -> Unit) {
        if (exportBusy) return
        exportBusy = true
        exportResult = null
        viewModelScope.launch {
            try {
                val raw = withContext(Dispatchers.IO) { remote.exportDataRaw() }
                val file = withContext(Dispatchers.IO) {
                    val dir = java.io.File(
                        android.os.Environment.getExternalStoragePublicDirectory(
                            android.os.Environment.DIRECTORY_DOWNLOADS
                        ),
                        "StudyCoach",
                    ).apply { mkdirs() }
                    val f = java.io.File(dir, "study-coach-${Store.today()}.json")
                    f.writeText(raw)
                    f
                }
                exportResult = "已导出到 ${file.absolutePath}"
                onSaved(file.absolutePath)
            } catch (e: Exception) {
                exportResult = "导出失败：${e.message?.take(60) ?: ""}"
            } finally {
                exportBusy = false
            }
        }
    }

    /* ---------------- 搭子 ---------------- */

    var buddies by mutableStateOf<BuddyList>(BuddyList())
        private set
    var buddiesLoading by mutableStateOf(false)
        private set
    var buddiesError by mutableStateOf<String?>(null)

    /** 正在处理中的邀请 id，用于禁用按钮防重复点击 */
    var busyBuddyId by mutableStateOf<String?>(null)
        private set

    // 搭子页每次切进来都会触发加载；短时间内不重复打接口，避免每次都转圈
    private var buddiesFetchedAt = 0L


    init {
        // 先读本地缓存，界面立刻有内容。
        // 同步相关的字段在后面声明，这里不能碰，所以同步放到 syncAll 首次调用时做。
        refresh()
    }

    /** 拉搭子列表。10 秒内已经拉过就直接用缓存，切页不再每次都等网络 */
    fun loadBuddies(force: Boolean = false) {
        if (buddiesLoading || !loggedIn) return
        if (!force && buddiesFetchedAt > 0 && System.currentTimeMillis() - buddiesFetchedAt < 10_000) return
        buddiesLoading = true
        buddiesError = null
        viewModelScope.launch {
            try {
                buddies = remote.fetchBuddies()
                buddiesFetchedAt = System.currentTimeMillis()
            } catch (e: Exception) {
                buddiesError = e.message ?: "搭子列表加载失败"
            } finally {
                buddiesLoading = false
            }
        }
    }

    /** 按手机号或学习号邀请 */
    fun inviteBuddy(phoneOrCode: String, done: (Boolean) -> Unit = {}) {
        if (buddiesLoading) return
        buddiesLoading = true
        buddiesError = null
        viewModelScope.launch {
            try {
                val msg = remote.inviteBuddy(phoneOrCode)
                toastMsg = msg
                // 刷新一下，把"发出的邀请"补上
                buddies = remote.fetchBuddies()
                buddiesFetchedAt = System.currentTimeMillis()
                done(true)
            } catch (e: Exception) {
                buddiesError = e.message ?: "邀请失败"
                done(false)
            } finally {
                buddiesLoading = false
            }
        }
    }

    /** 同意或拒绝邀请 */
    fun decideBuddy(id: String, action: String) {
        if (busyBuddyId != null) return
        busyBuddyId = id
        buddiesError = null
        viewModelScope.launch {
            try {
                remote.decideBuddy(id, action)
                toastMsg = if (action == "accept") "已同意" else "已拒绝"
                buddies = remote.fetchBuddies()
                buddiesFetchedAt = System.currentTimeMillis()
            } catch (e: Exception) {
                buddiesError = e.message ?: "处理失败"
            } finally {
                busyBuddyId = null
            }
        }
    }

    /** 解除搭子 */
    fun removeBuddy(id: String) {
        if (busyBuddyId != null) return
        busyBuddyId = id
        viewModelScope.launch {
            try {
                remote.removeBuddy(id)
                buddies = remote.fetchBuddies()
                buddiesFetchedAt = System.currentTimeMillis()
            } catch (e: Exception) {
                buddiesError = e.message ?: "解除失败"
            } finally {
                busyBuddyId = null
            }
        }
    }

    /** 撤回自己发出的邀请 */
    fun cancelInvite(id: String) {
        if (busyBuddyId != null) return
        busyBuddyId = id
        viewModelScope.launch {
            try {
                remote.cancelInvite(id)
                toastMsg = "已撤回邀请"
                buddies = remote.fetchBuddies()
                buddiesFetchedAt = System.currentTimeMillis()
            } catch (e: Exception) {
                buddiesError = e.message ?: "撤回失败"
            } finally {
                busyBuddyId = null
            }
        }
    }

    /* ---------------- 搭子详情 / 共同自习 ---------------- */

    /** 正在看的搭子详情 JSON；null = 没打开 */
    var buddyDetail by mutableStateOf<org.json.JSONObject?>(null)
    var buddyDetailLoading by mutableStateOf(false)
    private set


    /** 共同自习：coStudy / pending / outgoing */
    var coStudyHome by mutableStateOf<org.json.JSONObject?>(null)
        private set
    var coStudyLoading by mutableStateOf(false)
        private set
    private var coStudyFetchedAt = 0L

    /** force=true 用于邀请/回应后或打开聊天，保证状态是最新的 */
    fun loadCoStudy(force: Boolean = false) {
        if (!loggedIn) return
        if (!force && coStudyFetchedAt > 0 && System.currentTimeMillis() - coStudyFetchedAt < 10_000) return
        coStudyLoading = true
        viewModelScope.launch {
            try {
                coStudyHome = withContext(Dispatchers.IO) { remote.fetchCoStudyHome() }
                coStudyFetchedAt = System.currentTimeMillis()
            } catch (_: Exception) {
                // 拉不到就保持原样
            } finally {
                coStudyLoading = false
            }
        }
    }

    fun openBuddyDetail(userId: String) {
        buddyDetailLoading = true
        buddyDetail = null
        viewModelScope.launch {
            try {
                buddyDetail = withContext(Dispatchers.IO) { remote.buddyDetail(userId) }
            } catch (e: Exception) {
                toastMsg = e.message ?: "读取详情失败"
            } finally {
                buddyDetailLoading = false
            }
        }
    }

    fun closeBuddyDetail() {
        buddyDetail = null
    }

    /** 邀请对方一起自习 */
    fun inviteCoStudy(userId: String) {
        viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) { remote.inviteCoStudy(userId) }
                toastMsg = "已邀请对方一起自习，等对方回应"
                loadCoStudy(force = true)
            } catch (e: Exception) {
                toastMsg = e.message ?: "邀请失败"
            }
        }
    }

    /** 回应共同自习邀请 */
    fun respondCoStudy(userId: String, inviteId: String, accept: Boolean) {
        viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) { remote.respondCoStudy(userId, inviteId, accept) }
                toastMsg = if (accept) "已开始共同自习" else "已婉拒"
                buddies = remote.fetchBuddies()
                buddiesFetchedAt = System.currentTimeMillis()
                loadCoStudy(force = true)
            } catch (e: Exception) {
                toastMsg = e.message ?: "操作失败"
            }
        }
    }

    /** 结束共同自习 */
    fun endCoStudy(userId: String, inviteId: String) {
        viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) { remote.endCoStudy(userId, inviteId) }
                toastMsg = "共同自习结束"
                buddies = remote.fetchBuddies()
                buddiesFetchedAt = System.currentTimeMillis()
                loadCoStudy(force = true)
            } catch (e: Exception) {
                toastMsg = e.message ?: "操作失败"
            }
        }
    }

    /** 取消自己发出的、对方还没回应的共同自习邀请 */
    fun cancelCoStudy(userId: String, inviteId: String) {
        viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) { remote.cancelCoStudy(userId, inviteId) }
                toastMsg = "已取消邀请"
                loadCoStudy(force = true)
            } catch (e: Exception) {
                toastMsg = e.message ?: "取消失败"
            }
        }
    }

    /** 我的搭子码（6 位）；空 = 还没拉到 */
    val myBuddyCode: String get() = buddies.code

    /** 复制到剪贴板（提示一下） */
    fun copyBuddyCode() {
        val code = buddies.code
        if (code.isBlank()) return
        runCatching {
            val cm = getApplication<android.app.Application>()
                .getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
            cm.setPrimaryClip(android.content.ClipData.newPlainText("搭子码", code))
        }
        toastMsg = "已复制搭子码 $code"
    }

    /* ---------------- 编辑资料 ---------------- */

    var profileSaving by mutableStateOf(false)
        private set
    var profileSaveError by mutableStateOf<String?>(null)

    /**
     * 保存昵称 / 头像。本地先校验，再发请求。
     * @param onDone 成功回调
     */
    fun saveProfile(nickname: String?, avatar: String?, onDone: () -> Unit = {}) {
        if (profileSaving) return

        // 本地先挡一遍，错误立刻显示
        nickname?.let { n ->
            ProfileRules.checkNickname(n)?.let { msg ->
                profileSaveError = msg
                return
            }
        }
        avatar?.let { a ->
            ProfileRules.checkAvatar(a)?.let { msg ->
                profileSaveError = msg
                return
            }
        }

        profileSaving = true
        profileSaveError = null
        viewModelScope.launch {
            try {
                val p = remote.updateProfile(nickname, avatar)
                profile = p
                if (p.nickname.isNotBlank()) {
                    this@AppVm.nickname = p.nickname
                    store.setSetting("nickname", p.nickname)
                }
                // 我的页里的搭子名字用的是云端快照，改完刷新一下
                buddies = remote.fetchBuddies()
                buddiesFetchedAt = System.currentTimeMillis()
                onDone()
            } catch (e: Exception) {
                profileSaveError = e.message ?: "保存失败"
            } finally {
                profileSaving = false
            }
        }
    }

    /* ---------------- 搭子聊天 ---------------- */

    /** 当前会话的消息（按时间正序） */
    var messages by mutableStateOf<List<Message>>(emptyList())
        private set
    var chatLoading by mutableStateOf(false)
        private set
    var chatSending by mutableStateOf(false)
        private set
    var chatError by mutableStateOf<String?>(null)

    /** 当前会话对应的对方 user id，用于丢弃串台的结果 */
    private var chatPeer: String = ""

    fun openChat(peerUserId: String) {
        if (peerUserId.isBlank()) {
            chatError = "找不到对方的账号"
            return
        }
        chatPeer = peerUserId
        messages = emptyList()
        chatError = null
        loadMessages()
    }

    fun loadMessages() {
        val peer = chatPeer
        if (peer.isBlank() || chatLoading) return
        chatLoading = true
        viewModelScope.launch {
            try {
                val page = remote.fetchMessages(peer)
                // 期间如果切到别的会话，丢弃这次结果
                if (peer == chatPeer) messages = page.messages
            } catch (e: Exception) {
                if (peer == chatPeer) chatError = e.message ?: "读不到消息"
            } finally {
                chatLoading = false
            }
        }
    }

    /**
     * 发一条消息。
     * 成功后列表直接换成服务端返回的，不用再拉一次。
     */
    fun sendMessage(text: String, onSent: () -> Unit = {}) {
        val peer = chatPeer
        val body = text.trim()
        if (peer.isBlank() || chatSending) return
        ChatRules.check(body)?.let { msg ->
            chatError = msg
            return
        }

        chatSending = true
        chatError = null
        viewModelScope.launch {
            try {
                val page = remote.sendMessage(peer, body)
                if (peer == chatPeer) {
                    messages = page.messages
                    onSent()
                }
                // 顺带刷新搭子列表，让"最后一条消息"预览同步
                buddies = runCatching { remote.fetchBuddies() }.getOrDefault(buddies)
            } catch (e: Exception) {
                if (peer == chatPeer) chatError = e.message ?: "发送失败"
            } finally {
                chatSending = false
            }
        }
    }

    /** 拍一拍中，防重复点击 */
    var nudging by mutableStateOf(false)
        private set

    /** 拍一拍（聊天里双击头像触发） */
    fun nudgeBuddy(userId: String, kind: String = "poke") {
        if (userId.isBlank() || nudging) return
        nudging = true
        chatError = null
        viewModelScope.launch {
            try {
                val page = withContext(Dispatchers.IO) { remote.nudgeBuddy(userId, kind) }
                if (userId == chatPeer) messages = page.messages
                buddies = runCatching { remote.fetchBuddies() }.getOrDefault(buddies)
            } catch (e: Exception) {
                chatError = e.message ?: "拍一拍失败"
            } finally {
                nudging = false
            }
        }
    }
    /* ---------------- 卷卷对话 ---------------- */

    var petChatTurns by mutableStateOf<List<PetTurn>>(emptyList())
        private set
    var petChatSending by mutableStateOf(false)
        private set
    var petChatError by mutableStateOf<String?>(null)

    /** 正在等待的回复占位（界面上显示"卷卷正在想…"） */
    var petChatPending by mutableStateOf<String?>(null)
        private set

    /** 待确认的动作（确认卡片背后的原始 JSON） */
    private var pendingAction: org.json.JSONObject? = null
    private var pendingPlanId: String? = null

    /**
     * 建计划的草稿（服务端每轮返回，下一轮原样带回去）。
     * 客户端不解析里面的字段，只负责保存和回传。
     */
    private var planDraft: org.json.JSONObject? = null

    /** 草稿还缺什么，显示在输入框上方；null 表示没在收集计划 */
    var petChatDraftNotice by mutableStateOf<String?>(null)
        private set

    /** 最近几轮对话，转成服务端要的 history 格式 */
    private fun petHistory(): List<Pair<String, String>> =
        petChatTurns
            .filter { it is PetTurn.Mine || it is PetTurn.Reply }
            .takeLast(6)
            .mapNotNull { t ->
                when (t) {
                    is PetTurn.Mine -> "user" to t.text
                    is PetTurn.Reply -> "assistant" to t.text
                    else -> null
                }
            }
            .filter { it.second.isNotBlank() }

    /**
     * 发一句话给卷卷。
     *
     * 服务端返回的 action 决定下一步：
     *  - autoApply=true → 直接执行，显示结果
     *  - 需要确认的（删除、撤销、新建）→ 弹出确认卡片
     */
    fun sendPetMessage(text: String) {
        val msg = text.trim()
        if (msg.isEmpty() || petChatSending) return

        // 历史要在加入这一句之前取，否则会导致历史错位
        val history = petHistory()

        petChatSending = true
        petChatError = null
        petChatPending = msg
        petChatTurns = petChatTurns + PetTurn.Mine(msg)
        pendingAction = null

        viewModelScope.launch {
            try {
                val o = remote.petChat(msg, history, planDraft)
                handlePetChatResponse(o)
            } catch (e: Exception) {
                petChatError = e.message ?: "卷卷没听清，再说一次？"
            } finally {
                petChatSending = false
                petChatPending = null
            }
        }
    }

    /**
     * 把上传的课件发给卷卷：先解析出大纲，再带着大纲聊天。
     */
    fun sendPetCourseware(name: String, bytes: ByteArray, mime: String) {
        if (petChatSending) return
        if (bytes.isEmpty()) {
            petChatError = "这个文件是空的"
            return
        }

        val history = petHistory()

        petChatSending = true
        petChatError = null
        petChatPending = "正在看课件…"
        petChatTurns = petChatTurns + PetTurn.Mine("📎 $name")
        pendingAction = null

        viewModelScope.launch {
            try {
                val parsed = remote.parseCourseware(bytes, name, mime)
                val outline = parsed.outlineText.trim()
                if (outline.isEmpty()) {
                    throw IllegalStateException("没从课件里读出章节，可以把目录直接打字发给我。")
                }

                petChatTurns = petChatTurns + PetTurn.Note(
                    "已读取课件：$name（${parsed.outline.size} 条大纲）",
                    ok = true,
                )
                petChatPending = "卷卷正在看课件…"

                val o = remote.petChat(
                    message = "我把课件发给你了：$name。",
                    history = history,
                    draft = planDraft,
                    syllabus = outline,
                )
                handlePetChatResponse(o)
            } catch (e: Exception) {
                petChatError = e.message ?: "课件没读出来"
            } finally {
                petChatSending = false
                petChatPending = null
            }
        }
    }

    /** 处理 /api/pet/chat 的返回：存草稿、按 action 决定直接执行还是弹确认 */
    private suspend fun handlePetChatResponse(o: org.json.JSONObject) {
        val reply = o.str("reply")
        val action = o.optJSONObject("action")
        val summary = o.str("summary")
        val autoApply = o.optBoolean("autoApply")
        val targetId = o.optJSONObject("target")?.str("id").orEmpty()

        // 保存/清空建计划草稿
        val draftObj = o.optJSONObject("draft")
        planDraft = if (draftObj != null && draftObj.length() > 0) draftObj else null

        val missingArr = o.optJSONArray("missing")
        val missing = buildList {
            if (missingArr != null) {
                for (i in 0 until missingArr.length()) {
                    val s = missingArr.optString(i).trim()
                    if (s.isNotEmpty()) add(s)
                }
            }
        }
        petChatDraftNotice = if (planDraft != null && missing.isNotEmpty()) {
            "建计划还差：" + missing.joinToString("、")
        } else {
            null
        }

        petChatTurns = petChatTurns + PetTurn.Reply(
            reply.ifBlank { "我在听，你接着说。" },
        )

        // 卷卷改了免打扰等设置：拉一次，手机本地提醒也跟着变
        if (o.optBoolean("settingsChanged")) pullSettings()

        val type = action?.str("type").orEmpty()

        // 本轮新增的计划调整类动作：服务端已经算好预览（preview），
        // 直接转成确认弹窗——和点建议卡片走的是同一个对话框。
        val previewObj = o.optJSONObject("preview")
        if (type in listOf("reschedule", "trim_hours", "trim_all", "limit_today", "mastered", "skip_task", "set_deadline") && previewObj != null) {
            val pc = previewFromServer(previewObj)
            pendingChange = if (summary.isNotBlank()) pc.copy(summary = summary) else pc
            return
        }

        // analyze 是纯分析，没有改动；把真实数字整理成一条消息给用户看
        if (type == "analyze") {
            val sensing = previewObj?.optJSONObject("sensing")
            if (sensing != null) {
                val today = sensing.optJSONObject("today")
                val recent = sensing.optJSONObject("recent")
                val lines = buildList {
                    today?.let {
                        add("今天 ${it.optInt("done")}/${it.optInt("total")} 项，实际 ${it.optInt("actualMinutes")} 分钟")
                    }
                    recent?.let {
                        if (it.optInt("due") > 0) {
                            add("最近 7 天 ${it.optInt("done")}/${it.optInt("due")} 项（${it.optInt("rate")}%）")
                        }
                    }
                }
                if (lines.isNotEmpty()) {
                    petChatTurns = petChatTurns + PetTurn.Note(lines.joinToString(" · "), ok = true)
                }
            }
            return
        }

        when {
            type.isBlank() || type == "none" -> Unit

            autoApply -> {
                // 直接执行
                runPetAct(action!!, targetId.takeIf { it.isNotBlank() }, auto = true)
            }

            summary.isNotBlank() -> {
                // 需要确认
                pendingAction = action
                pendingPlanId = targetId.takeIf { it.isNotBlank() }
                petChatTurns = petChatTurns + PetTurn.Confirm(summary)
            }
        }
    }

    /** 用户点了「改吧」 */
    fun confirmPetAction() {
        val action = pendingAction ?: return
        val planId = pendingPlanId
        pendingAction = null
        pendingPlanId = null
        petChatTurns = petChatTurns.filterNot { it is PetTurn.Confirm }
        viewModelScope.launch { runPetAct(action, planId, auto = false) }
    }

    /** 用户点了「算了」 */
    fun declinePetAction() {
        val wasCreate = pendingAction?.str("type") == "create_plan"
        pendingAction = null
        pendingPlanId = null
        if (wasCreate) {
            planDraft = null
            petChatDraftNotice = null
        }
        petChatTurns = petChatTurns.filterNot { it is PetTurn.Confirm } +
            PetTurn.Note("那就不改了", ok = true)
    }

    /** 真正去执行动作 */
    private suspend fun runPetAct(
        action: org.json.JSONObject,
        planId: String?,
        auto: Boolean,
    ) {
        petChatSending = true
        try {
            val res = remote.petAct(action, planId)
            val msg = res.str("message").ifBlank { "改好了" }
            petChatTurns = petChatTurns + PetTurn.Note(msg, ok = true)

            val type = action.str("type")
            if (type == "create_plan") {
                // 建完了，草稿清空，下一份重新收集
                planDraft = null
                petChatDraftNotice = null
            }

            // 云端的计划变了，拉一次同步，让手机里也看到
            if (type in listOf("set_daily_hours", "update_weak", "create_plan", "delete_plan", "undo")) {
                syncAll(silent = true)
            }
        } catch (e: Exception) {
            petChatTurns = petChatTurns +
                PetTurn.Note(e.message ?: "没改成，再试一次", ok = false)
        } finally {
            petChatSending = false
        }
    }

    var pet by mutableStateOf<PetState?>(null)
        private set
    var petLoading by mutableStateOf(false)
        private set
    var petError by mutableStateOf<String?>(null)

    /* ---------------- 每天学多久的建议 ---------------- */

    var loadSuggestion by mutableStateOf<LoadSuggestion?>(null)
        private set
    var loadSuggestLoading by mutableStateOf(false)
        private set
    var loadApplyError by mutableStateOf<String?>(null)

    /** 正在按建议调整 */
    var loadApplying by mutableStateOf(false)
        private set

    private var suggestFor: String? = null

    /**
     * 拉一次建议。同一个计划不重复请求，除非 force。
     */
    fun loadSuggestion(planId: String, force: Boolean = false) {
        if (!force && suggestFor == planId && loadSuggestion != null) return
        if (loadSuggestLoading || !loggedIn) return

        suggestFor = planId
        loadSuggestLoading = true
        loadApplyError = null
        viewModelScope.launch {
            try {
                loadSuggestion = remote.fetchLoadSuggestion(planId)
            } finally {
                loadSuggestLoading = false
            }
        }
    }

    /**
     * 按建议调整每天的任务量。
     *
     * 云端改完后本地日程不会自动变（服务端没有取完整日程的接口），
     * 所以要在界面上明说这一点。
     */
    fun applySuggestion(planId: String, load: Double, onDone: (Boolean) -> Unit = {}) {
        if (loadApplying) return
        loadApplying = true
        loadApplyError = null
        viewModelScope.launch {
            try {
                remote.applyLoad(planId, load)
                // 云端改完后拉一次，手机里的日程立刻按新的量更新
                withContext(Dispatchers.IO) { runCatching { syncer.sync() } }
                refresh()
                onDone(true)
            } catch (e: Exception) {
                loadApplyError = e.message ?: "调整失败"
                onDone(false)
            } finally {
                loadApplying = false
            }
        }
    }

    /* ---------------- 计划内容编辑（任务增删改 / 改标题） ---------------- */

    var taskSaving by mutableStateOf(false)
        private set
    var taskError by mutableStateOf<String?>(null)

    private fun runPlanEdit(block: suspend () -> Unit, onDone: (Boolean) -> Unit) {
        if (taskSaving) return
        taskSaving = true
        taskError = null
        viewModelScope.launch {
            try {
                block()
                withContext(Dispatchers.IO) { runCatching { syncer.sync() } }
                refresh()
                onDone(true)
            } catch (e: Exception) {
                taskError = e.message ?: "保存失败"
                onDone(false)
            } finally {
                taskSaving = false
            }
        }
    }

    fun addPlanTask(planId: String, date: String, content: String, hours: Double, onDone: (Boolean) -> Unit = {}) {
        runPlanEdit({ remote.addPlanTask(planId, date, content, hours) }, onDone)
    }

    fun updatePlanTask(
        planId: String,
        date: String,
        taskIndex: Int,
        content: String,
        hours: Double,
        onDone: (Boolean) -> Unit = {},
    ) {
        runPlanEdit({ remote.updatePlanTask(planId, date, taskIndex, content, hours) }, onDone)
    }

    fun deletePlanTask(planId: String, date: String, taskIndex: Int, onDone: (Boolean) -> Unit = {}) {
        runPlanEdit({ remote.deletePlanTask(planId, date, taskIndex) }, onDone)
    }

    fun updatePlanTitle(planId: String, title: String, onDone: (Boolean) -> Unit = {}) {
        runPlanEdit({ remote.updatePlanTitle(planId, title) }, onDone)
    }
    /**
     * 拉卷卷状态。
     * 网络不通时退回本地数据算一个，保证页面永远有内容可看。
     */
    fun loadPet() {
        if (petLoading || !loggedIn) return
        petLoading = true
        petError = null
        viewModelScope.launch {
            try {
                pet = remote.fetchPet()
            } catch (e: Exception) {
                petError = e.message ?: "卷卷状态没取到"
                pet = pet ?: localPetFallback()
            } finally {
                petLoading = false
            }
        }
    }

    /** 离线兜底：用本地打卡数据猜一个状态 */
    private fun localPetFallback(): PetState {
        val p = current ?: return PetState()
        val (done, total) = store.todayCounts(p)
        val s = store.streak(p)
        val state = when {
            total == 0 -> "normal"
            done >= total -> "happy"
            done > 0 -> "normal"
            else -> "waiting"
        }
        return PetState(
            ok = true,
            state = state,
            cn = when (state) {
                "happy" -> "精神不错"
                "waiting" -> "等你回来"
                else -> "还行"
            },
            line = when (state) {
                "happy" -> "今天的任务都完成了，你真厉害。"
                "waiting" -> "今天还没开始呢，一起做一点吧。"
                else -> "慢慢来，做一点是一点。"
            },
            streak = s.current,
            done = done,
            total = total,
            left = (total - done).coerceAtLeast(0),
        )
    }

    /** 拉一次个人资料。失败不抛错，交给界面显示提示 */
    fun loadProfile(force: Boolean = false) {
        if (profileLoading) return
        if (!force && profile != null) return
        if (!loggedIn) return

        profileLoading = true
        profileError = null
        viewModelScope.launch {
            try {
                val p = remote.fetchProfile()
                profile = p
                if (p.id.isNotBlank()) remote.myUserId = p.id
                // 以云端资料为准；新账号没设昵称时用用户名（手机号），
                // 不能沿用本地上一个账号留下的昵称
                val name = p.nickname.takeIf { it.isNotBlank() } ?: p.username.ifBlank { "同学" }
                nickname = name
                store.setSetting("nickname", name)
            } catch (e: Exception) {
                profileError = e.message ?: "资料加载失败"
            } finally {
                profileLoading = false
            }
        }
    }

    fun refresh() {
        plans = store.listPlans()
        if (selectedId == null || plans.none { it.id == selectedId }) {
            selectedId = plans.firstOrNull()?.id
        }
        version += 1
    }

    /** 未归档的计划：今日任务、待学习队列只认这些 */
    val activePlans: List<PlanRecord> get() = plans.filter { it.archivedAt == null }

    /** 已归档的计划：只出现在计划页的"已归档"分组里 */
    val archivedPlans: List<PlanRecord> get() = plans.filter { it.archivedAt != null }

    val current: PlanRecord? get() = plans.firstOrNull { it.id == selectedId }

    fun select(id: String) {
        selectedId = id
        version += 1
    }

    fun setName(v: String) {
        nickname = v.ifBlank { "同学" }
        store.setSetting("nickname", nickname)
    }

    fun setRemind(on: Boolean) {
        remindOn = on
        store.setSetting("remind", if (on) "1" else "0")
    }

    /**
     * 打卡 / 取消打卡。
     *
     * 顺序：先写本地并刷新界面（用户要立刻看到勾），
     * 再把这次操作排进待推送队列，然后后台推云端。
     * 网络失败不影响打卡本身，下次同步会补上。
     */
    fun checkout(planId: String, date: String, index: Int, hours: Double, done: Boolean) {
        val status = if (done) "done" else "none"
        val h = if (done) hours else null

        store.setCheckin(planId, date, index, status, h)
        // 立刻刷新界面：打卡、取消打卡、改实际用时都要马上反映到
        // 今日进度和今日投入上（version 是所有 Compose 观察的触发器）
        version += 1

        // 排进待推送队列（同一项反复点只留最后一次）
        store.queueCheckin(planId, date, index, status, h)
        syncPending()

        // 只有"今天"的打卡才让卷卷说话；补打卡不打扰
        if (date != Store.today()) return
        if (!loggedIn) return

        // 是不是刚把整份计划做完了（所有天所有任务都 done）
        val planDoneTitle: String? = if (done) runCatching {
            val plan = store.getPlan(planId)
            if (plan != null) {
                val days = store.days(plan)
                val marks = store.marks(planId)
                val total = days.sumOf { it.tasks.size }
                val doneCount = days.sumOf { d ->
                    d.tasks.count { marks["${d.date}#${it.index}"] == "done" }
                }
                if (total > 0 && doneCount >= total) plan.title else null
            } else null
        }.getOrNull() else null

        viewModelScope.launch {
            // 网络不通时返回 null，打卡本身不受影响
            val reactLine = runCatching { remote.reactToCheckin(planId, index, done) }.getOrNull()
            if (planDoneTitle != null) {
                petLine = "「${planDoneTitle}」全部完成啦，好好休息一下。"
                petPoke += 1
            } else if (reactLine != null) {
                petLine = reactLine
                petPoke += 1
            }
        }
    }

    /* ---------------- 云端同步 ---------------- */

    private val syncer by lazy { Syncer(store, remote) }

    var syncing by mutableStateOf(false)
        private set

    /** 最近一次同步的结果，给界面显示用 */
    var lastSync by mutableStateOf<SyncReport?>(null)
        private set

    /** 待推送的打卡条数，界面上能看到"还有几条没同步" */
    var pendingSyncCount by mutableStateOf(0)
        private set

    private var syncErrorsShown = 0

    /**
     * 完整同步：补推打卡 + 拉计划。
     *
     * App 打开、下拉刷新、切回前台时调用。
     */
    fun syncAll(silent: Boolean = false) {
        if (syncing || !loggedIn) return
        syncing = true

        viewModelScope.launch {
            try {
                val report = withContext(Dispatchers.IO) { syncer.sync() }
                android.util.Log.d("StudyCoach", "sync report: ok=${report.ok} added=${report.plansAdded} updated=${report.plansUpdated} errors=${report.errors}")
                lastSync = report
                pendingSyncCount = store.pendingCount()

                // 数据变了，让界面重新读
                if (report.plansAdded > 0 || report.plansUpdated > 0 || report.plansRemoved > 0) {
                    // 先把本地缓存读进 plans，再 bump version 让界面重组。
                    // 只 bump 不 refresh 的话，activePlans 还是旧的空列表。
                    refresh()
                    version += 1
                    // 本地原来一份都没有（比如刚登录），要把当前选中的计划补上
                    if (selectedId.isNullOrBlank()) {
                        store.listPlans().firstOrNull()?.let {
                            selectedId = it.id
                            store.setSetting("current_plan", it.id)
                        }
                    }
                }

                if (!silent && !report.ok) {
                    toastMsg = report.errors.first()
                }
            } catch (e: Exception) {
                if (!silent) toastMsg = e.message ?: "同步失败"
            } finally {
                syncing = false
            }
        }
    }

    /** 只推打卡，不拉计划（打卡后立刻调用，让云端尽快拿到） */
    private fun syncPending() {
        if (!loggedIn) return
        viewModelScope.launch {
            withContext(Dispatchers.IO) { runCatching { syncer.pushOnly() } }
            pendingSyncCount = store.pendingCount()
        }
    }

    /* ---------------- 卷卷即时反应 ---------------- */

    /** 卷卷刚说的话；null 表示没有要说的 */
    var petLine by mutableStateOf<String?>(null)
        private set

    /** 每说一句 +1，用来触发动画 */
    var petPoke by mutableStateOf(0)
        private set

    fun clearPetLine() {
        petLine = null
    }

    /* ---------------- 卷卷主动开口 ---------------- */

    /** 上次操作时间（毫秒）；任何触摸都会更新它 */
    private var lastTouchAt: Long = System.currentTimeMillis()

    /** App 是否在前台。切到后台期间不检查、不累积空闲时间 */
    private var foreground: Boolean = true

    fun onAppForeground() {
        foreground = true
        // 从后台回来，之前的空闲时间不算数——不然一进来就说"卡在哪了"
        lastTouchAt = System.currentTimeMillis()
        // 顺便清掉后台期间弹出来的话（用户没看见）
        petLine = null
    }

    fun onAppBackground() {
        foreground = false
    }

    /** 今天已经说过哪些话，存 SharedPreferences 按天重置 */
    private fun saidToday(): PetNudge.Said {
        val day = Store.today()
        if (store.getSetting("nudge_day", "") != day) return PetNudge.Said()
        return PetNudge.Said.decode(store.getSetting("nudge_said", ""))
    }

    private fun markSaid(id: String) {
        val day = Store.today()
        val fresh = if (store.getSetting("nudge_day", "") != day) PetNudge.Said() else saidToday()
        store.setSetting("nudge_day", day)
        store.setSetting("nudge_said", fresh.mark(id).encode())
    }

    fun touch() {
        lastTouchAt = System.currentTimeMillis()
    }

    /**
     * 检查要不要主动说一句。界面在每分钟左右调一次就行。
     *
     * 只在今天有任务时才开口；没有计划时别打扰。
     */
    fun checkNudge() {
        // 在后台就不要说话了，用户看不见，回来还会觉得莫名其妙
        if (!foreground) return

        // 设置里关了「主动提醒」就别说话
        if (!settings.petProactive) return

        // 卷卷正在说别的就别抢
        if (petLine != null) return

        val plan = current ?: return
        val (done, total) = store.todayCounts(plan)
        if (total == 0) return

        val idleMinutes = (System.currentTimeMillis() - lastTouchAt) / 60000

        // 调试用：设置里 nudge_idle_minutes 可以临时把阈值调小，验证"会不会提醒"
        val threshold = store.getSetting("nudge_idle_minutes", "").toLongOrNull()
            ?: PetNudge.IDLE_MINUTES

        val line = PetNudge.decide(
            idleMinutes = idleMinutes,
            now = java.time.LocalTime.now(),
            total = total,
            done = done,
            said = saidToday(),
            idleThreshold = threshold,
        ) ?: return

        petLine = line
        petPoke += 1
        markSaid(PetNudge.idOf(line))
        touch() // 说过就重新计时，别连着说
    }

    /**
     * 删除计划。
     *
     * 云端和本地都删。云端失败就提示，本地先不删——
     * 否则会出现"手机上看不见了，网页上还在"的裂缝，下次同步又被拉回来。
     */
    fun deletePlan(id: String) {
        viewModelScope.launch {
            try {
                remote.deletePlans(listOf(id))
                store.deletePlan(id)
                if (selectedId == id) selectedId = null
                refresh()
            } catch (e: Exception) {
                toastMsg = e.message ?: "删除失败，检查网络后重试"
            }
        }
    }

    /**
     * 换账号 / 退出时清掉和账号绑定的内存数据。
     *
     * 之前只清了本地计划，资料、统计数据、搭子列表、聊天记录、
     * 卷卷记忆这些都还留在内存里，注册新账号后就会看到上一个账号的内容。
     */
    private fun clearAccountScopedState() {
        profile = null
        profileLoading = false
        profileError = null
        profileStats = null
        profileStatsLoading = false
        profileStatsError = null
        profileSaving = false
        profileSaveError = null

        memories = emptyList()
        memoryLoading = false
        memoryToast = null

        buddies = BuddyList()
        buddiesLoading = false
        buddiesError = null
        busyBuddyId = null
        buddiesFetchedAt = 0L
        buddyDetail = null
        buddyDetailLoading = false
        coStudyHome = null
        coStudyLoading = false
        coStudyFetchedAt = 0L

        messages = emptyList()
        chatLoading = false
        chatSending = false
        chatError = null
        chatPeer = ""

        petChatTurns = emptyList()
        petChatSending = false
        petChatError = null
        petChatPending = null
        petChatDraftNotice = null
        pendingAction = null
        pendingPlanId = null
        planDraft = null

        pet = null
        petLoading = false
        petError = null
        petLine = null
        petOpen = false
        petExpanded = false

        advice = null
        adviceLoading = false
        adviceError = null
        loadSuggestion = null
        suggestFor = null
        loadSuggestLoading = false
        loadApplyError = null
        loadApplying = false

        pendingChange = null
        changeBusy = false
        changeMessage = null
        undoable = null

        lastSync = null
        pendingSyncCount = 0
        toastMsg = null

        // 本地缓存里属于账号的内容也一起清掉
        nickname = "同学"
        store.setSetting("nickname", "同学")
        store.setSetting("current_plan", "")
        store.setSetting("last_plan", "")
        store.setSetting("advice_hidden_date", "")
        store.setSetting("nudge_day", "")
        store.setSetting("nudge_said", "")

        // 设置也先恢复默认，随后 App 会从云端拉新账号的设置
        val freshSettings = com.zhy.studycoach.data.AppSettings()
        settingsEditSeq += 1
        settings = freshSettings
        persistSettingsLocally(freshSettings)
        settingsSyncMsg = null
    }

    fun logout() {
        viewModelScope.launch { runCatching { remote.logoutRemote() } }
        loggedIn = false
        // 退出后清掉本地缓存，别让下一个登录的人看到上一个人的计划
        store.clearAllPlans()
        selectedId = null
        clearAccountScopedState()
        refresh()
    }

    fun login(phone: String, password: String) {
        // 防重复点击：连点时不要发起两次登录
        if (loading) return
        loading = true
        error = null
        viewModelScope.launch {
            try {
                remote.login(phone, password)
                loggedIn = true
                // 换账号后本地还是上一个账号的数据，先清空再拉新的
                store.clearAllPlans()
                clearAccountScopedState()
                selectedId = null
                refresh()
                // 登录后立刻从云端拉计划，用户在网页建的东西这里马上就看得见
                syncAll(silent = true)
            } catch (e: Exception) {
                error = e.message ?: "登录失败"
            } finally {
                loading = false
            }
        }
    }
    /** 注册新账号并自动登录 */
    fun register(phone: String, password: String) {
        if (loading) return
        loading = true
        error = null
        viewModelScope.launch {
            try {
                remote.register(phone, password)
                loggedIn = true
                store.clearAllPlans()
                clearAccountScopedState()
                selectedId = null
                refresh()
                syncAll(silent = true)
            } catch (e: Exception) {
                error = e.message ?: "注册失败"
            } finally {
                loading = false
            }
        }
    }

    /** 调 AI 生成计划，成功后写入本地数据库 */
    fun createPlan(
        title: String,
        days: Int,
        workdayHours: Double,
        weekendHours: Double,
        weak: String,
        conditions: String,
        syllabus: String,
        onDone: (Boolean) -> Unit,
    ) {
        loading = true
        error = null

        viewModelScope.launch {
            try {
                val goal = JSONObject().apply {
                    put("title", title)
                    put("goal_type", "exam")
                    put("description", "由 App 生成")
                    put("total_days", days)
                    put("start_date", Store.today())
                    put("workday_hours", workdayHours)
                    put("weekend_hours", weekendHours)
                    put(
                        "weak_points",
                        org.json.JSONArray(
                            weak.split("，", ",").map { it.trim() }.filter { it.isNotEmpty() },
                        ),
                    )
                    put("conditions", conditions)
                    put("syllabus", syllabus)
                    put("ability", 3)
                }

                val res = remote.generate(goal)
                val id = res.optString("id")
                val plan = res.optJSONObject("plan")
                    ?: throw Remote.AiException("服务器没有返回计划内容")

                if (id.isBlank()) throw Remote.AiException("服务器没有返回计划 id")

                val startDate = plan.optJSONObject("goal")?.optString("start_date") ?: Store.today()
                val totalDays = plan.optJSONObject("goal")?.optInt("total_days", days) ?: days

                // 服务端已经把这份计划存进云端了，本地这份只是缓存，
                // 让界面立刻能看到。之后 syncAll 会以云端为准再对一次。
                store.savePlan(id, title, startDate, totalDays, plan.toString())
                store.setSetting("last_plan", id)
                selectedId = id
                refresh()
                onDone(true)

                // 后台对齐一次，确保本地和云端完全一致
                syncAll(silent = true)
            } catch (e: Exception) {
                error = e.message ?: "生成失败，请重试"
                onDone(false)
            } finally {
                loading = false
            }
        }
    }
    override fun onCleared() {
        stopFocusMusic()
        super.onCleared()
    }

}
