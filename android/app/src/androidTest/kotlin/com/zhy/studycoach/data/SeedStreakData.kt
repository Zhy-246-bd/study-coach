package com.zhy.studycoach.data

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Test
import org.junit.runner.RunWith
import java.time.LocalDate

/**
 * 造数据用：给「当前第一份计划」写几天打卡记录，
 * 方便在真机上肉眼确认统计页的连续打卡卡片。
 *
 * 只用于截图验证，不做断言。
 */
@RunWith(AndroidJUnit4::class)
class SeedStreakData {

    @Test
    fun 造三天连续打卡() {
        val store = Store(InstrumentationRegistry.getInstrumentation().targetContext)
        val plan = store.listPlans().firstOrNull() ?: return
        val today = LocalDate.now()

        // 今天、昨天、前天 —— 连续 3 天
        for (offset in 0L..2L) {
            store.setCheckin(plan.id, today.minusDays(offset).toString(), 0, "done", 1.0)
        }
        // 再往前加一段 4 天前的两天，制造"多段"效果
        for (offset in 5L..6L) {
            store.setCheckin(plan.id, today.minusDays(offset).toString(), 0, "done", 1.0)
        }
    }
}