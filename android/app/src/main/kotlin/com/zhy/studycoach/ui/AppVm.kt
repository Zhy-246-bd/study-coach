package com.zhy.studycoach.ui

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.zhy.studycoach.data.PlanRecord
import com.zhy.studycoach.data.Remote
import com.zhy.studycoach.data.Store
import kotlinx.coroutines.launch
import org.json.JSONObject

class AppVm(app: Application) : AndroidViewModel(app) {

    val store = Store(app)
    val remote = Remote(app)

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

    init {
        refresh()
    }

    fun refresh() {
        plans = store.listPlans()
        if (selectedId == null || plans.none { it.id == selectedId }) {
            selectedId = plans.firstOrNull()?.id
        }
        version += 1
    }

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

    fun checkout(planId: String, date: String, index: Int, hours: Double, done: Boolean) {
        store.setCheckin(planId, date, index, if (done) "done" else "none", if (done) hours else null)
        version += 1
    }

    fun deletePlan(id: String) {
        store.deletePlan(id)
        refresh()
    }

    fun logout() {
        remote.logout()
        loggedIn = false
    }

    fun login(phone: String, password: String) {
        loading = true
        error = null
        viewModelScope.launch {
            try {
                remote.login(phone, password)
                loggedIn = true
            } catch (e: Exception) {
                error = e.message ?: "登录失败"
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

                store.savePlan(id, title, startDate, totalDays, plan.toString())
                store.setSetting("last_plan", id)
                selectedId = id
                refresh()
                onDone(true)
            } catch (e: Exception) {
                error = e.message ?: "生成失败，请重试"
                onDone(false)
            } finally {
                loading = false
            }
        }
    }
}
