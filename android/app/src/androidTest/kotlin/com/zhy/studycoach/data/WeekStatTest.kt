package com.zhy.studycoach.data

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.time.LocalDate

/**
 * 周统计的固定 7 天验证。
 *
 * 之前的问题：计划从今天才开始，过去 6 天没有数据，
 * weekStat 直接跳过这些天，导致柱状图只有 1 根柱子。
 */
@RunWith(AndroidJUnit4::class)
class WeekStatTest {

    private val store = Store(InstrumentationRegistry.getInstrumentation().targetContext)

    private fun today(): String = LocalDate.now().toString()

    private fun newPlan(title: String, days: Int = 30): String {
        val id = "wk-" + System.nanoTime()
        val dayList = (0 until days).joinToString(",") { i ->
            val d = LocalDate.now().plusDays(i.toLong()).toString()
            """{"date":"$d","weekday":"","phase":"","tasks":[{"index":0,"content":"任务$i","hours":1.0,"priority":"normal"}]}"""
        }
        store.savePlan(id, title, today(), days, """{"days":[$dayList]}""")
        return id
    }

    @Test
    fun 无论有没有数据_都返回固定7天() {
        val id = newPlan("七天")
        val stat = store.weekStat(store.getPlan(id)!!)

        assertEquals("必须正好 7 天", 7, stat.byDay.size)
        assertEquals("第一天是 6 天前", LocalDate.now().minusDays(6).toString(), stat.byDay.first().first)
        assertEquals("最后一天是今天", today(), stat.byDay.last().first)

        store.deletePlan(id)
    }

    @Test
    fun 计划从今天开始_前6天应该是0() {
        val id = newPlan("今天开始")
        val stat = store.weekStat(store.getPlan(id)!!)

        // 前 6 天计划里没有任务 → 完成数都是 0
        stat.byDay.dropLast(1).forEach { (date, n) ->
            assertEquals("$date 不该有完成数", 0, n)
        }
        assertEquals("今天应该有 1 条任务，完成 0", 0, stat.byDay.last().second)

        store.deletePlan(id)
    }

    @Test
    fun 打卡后今天那根柱子有值() {
        val id = newPlan("打卡后")
        store.setCheckin(id, today(), 0, "done", 1.0)

        val stat = store.weekStat(store.getPlan(id)!!)
        assertEquals(7, stat.byDay.size)
        assertEquals("今天的柱子应为 1", 1, stat.byDay.last().second)
        assertEquals("完成率分子", 1, stat.done)
        assertEquals("完成率分母", 1, stat.total)

        store.deletePlan(id)
    }

    @Test
    fun 未来日期不计入周统计() {
        val id = newPlan("未来", days = 14)
        val stat = store.weekStat(store.getPlan(id)!!)

        // 计划有 14 天，但周统计只看 7 天，且只到今天
        assertTrue("总任务数不该把未来算进来", stat.total <= 7)
        assertEquals("最后一天必须是今天", today(), stat.byDay.last().first)

        store.deletePlan(id)
    }

    @Test
    fun 空计划也返回7天() {
        val id = "empty-" + System.nanoTime()
        store.savePlan(id, "空", today(), 7, """{"days":[]}""")

        val stat = store.weekStat(store.getPlan(id)!!)
        assertEquals(7, stat.byDay.size)
        assertTrue("全是 0", stat.byDay.all { it.second == 0 })
        assertEquals(0, stat.total)

        store.deletePlan(id)
    }
}