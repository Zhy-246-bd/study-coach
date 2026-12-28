package com.zhy.studycoach.data

/**
 * 用户设置（本地真实来源是 Store 的 settings 表；
 * 每次改都会同步一份到云端 /api/settings）。
 *
 * 字段名和云端 JSON key 一一对应。
 */
data class AppSettings(
    // 卷卷
    val petMemory: Boolean = true,
    val petQuietStart: Int = 23,
    val petQuietEnd: Int = 7,
    val petProactive: Boolean = true,
    val petFloat: Boolean = true,
    // 学习偏好
    val dailyBudget: Double = 3.0,
    val remindTime: String = "09:00",
    val focusMinutes: Int = 25,
    val breakMinutes: Int = 5,
    // 外观
    val theme: String = "light",       // light | dark
    // 隐私
    val showTask: Boolean = false,
    val showStatus: Boolean = true,
    val showHours: Boolean = true,
)

/** 把设置序列化成云端接受的字段（只发变化的字段更好，但全量也没问题） */
fun AppSettings.toCloudJson(): org.json.JSONObject = org.json.JSONObject().apply {
    put("pet_memory", petMemory)
    put("pet_quiet_start", petQuietStart)
    put("pet_quiet_end", petQuietEnd)
    put("pet_proactive", petProactive)
    put("pet_float", petFloat)
    put("daily_budget", dailyBudget)
    put("remind_time", remindTime)
    put("focus_minutes", focusMinutes)
    put("break_minutes", breakMinutes)
    put("theme", theme)
    put("show_task", showTask)
    put("show_status", showStatus)
    put("show_hours", showHours)
}

/** 从云端 JSON 读回 */
fun appSettingsFromJson(o: org.json.JSONObject): AppSettings = AppSettings(
    petMemory = o.optBoolean("pet_memory", true),
    petQuietStart = o.optInt("pet_quiet_start", 23),
    petQuietEnd = o.optInt("pet_quiet_end", 7),
    petProactive = o.optBoolean("pet_proactive", true),
    petFloat = o.optBoolean("pet_float", true),
    dailyBudget = o.optDouble("daily_budget", 3.0),
    remindTime = o.optString("remind_time", "09:00").ifBlank { "09:00" },
    focusMinutes = o.optInt("focus_minutes", 25),
    breakMinutes = o.optInt("break_minutes", 5),
    theme = o.optString("theme", "light").let { if (it == "dark") "dark" else "light" },
    showTask = o.optBoolean("show_task", false),
    showStatus = o.optBoolean("show_status", true),
    showHours = o.optBoolean("show_hours", true),
)
