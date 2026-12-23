package com.zhy.studycoach.data

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.time.LocalDate

/**
 * 用真实的 Store（真实数据库）验证连续打卡的端到端链路：
 * 写入打卡 → Store.streak() → 得到正确的当前连续 / 历史最长。
 */
@RunWith(AndroidJUnit4::class)
class StoreStreakTest {

    private lateinit var store: Store

    @Before
    fun setUp() {
        store = Store(InstrumentationRegistry.getInstrumentation().targetContext)
    }

    private fun today(): String = LocalDate.now().toString()
    private fun daysAgo(n: Long): String = LocalDate.now().minusDays(n).toString()

    /** 造一份计划，返回它的 id */
    private fun newPlan(title: String): String {
        val id = "test-" + System.nanoTime()
        store.savePlan(
            id = id,
            title = title,
            startDate = daysAgo(10),
            totalDays = 30,
            planJson = """{"days":[]}""",
        )
        return id
    }

    @Test
    fun 没打卡时_连续为0() {
        val id = newPlan("空计划")
        val r = store.streak(store.getPlan(id)!!)
        assertEquals(0, r.current)
        assertEquals(0, r.best)
        assertTrue(r.spans.isEmpty())
        store.deletePlan(id)
    }

    @Test
    fun 今天打了一次_连续1天() {
        val id = newPlan("今天一次")
        store.setCheckin(id, today(), 0, "done", 1.0)

        val r = store.streak(store.getPlan(id)!!)
        assertEquals(1, r.current)
        assertEquals(1, r.best)

        store.deletePlan(id)
    }

    @Test
    fun 昨天和今天都打了_连续2天() {
        val id = newPlan("连续两天")
        store.setCheckin(id, daysAgo(1), 0, "done", 1.0)
        store.setCheckin(id, today(), 0, "done", 1.0)

        val r = store.streak(store.getPlan(id)!!)
        assertEquals(2, r.current)
        assertEquals(2, r.best)
        assertEquals(1, r.spans.size)

        store.deletePlan(id)
    }

    @Test
    fun 中间断了一天_算两段_当前只算后半段() {
        val id = newPlan("断开")
        // 4 天前、3 天前（一段），今天（另一段）
        store.setCheckin(id, daysAgo(4), 0, "done", 1.0)
        store.setCheckin(id, daysAgo(3), 0, "done", 1.0)
        store.setCheckin(id, today(), 0, "done", 1.0)

        val r = store.streak(store.getPlan(id)!!)
        assertEquals("当前连续只算今天这一段", 1, r.current)
        assertEquals("历史最长是那两天", 2, r.best)
        assertEquals("应该分成两段", 2, r.spans.size)

        store.deletePlan(id)
    }

    @Test
    fun 三天前就停了_当前归零但历史保留() {
        val id = newPlan("已停止")
        store.setCheckin(id, daysAgo(6), 0, "done", 1.0)
        store.setCheckin(id, daysAgo(5), 0, "done", 1.0)
        store.setCheckin(id, daysAgo(4), 0, "done", 1.0)

        val r = store.streak(store.getPlan(id)!!)
        assertEquals("早就不打了，当前应为 0", 0, r.current)
        assertEquals("但历史最长要保留", 3, r.best)

        store.deletePlan(id)
    }

    @Test
    fun 只完成一半的任务_也算打卡日() {
        val id = newPlan("部分完成")
        // 今天有 3 项，只完成第 0 项
        store.setCheckin(id, today(), 0, "done", 1.0)
        store.setCheckin(id, today(), 1, "none", null)

        val r = store.streak(store.getPlan(id)!!)
        assertEquals("有一条完成就算这天打过卡", 1, r.current)

        store.deletePlan(id)
    }

    @Test
    fun 取消打卡后_连续天数跟着减() {
        val id = newPlan("取消打卡")
        store.setCheckin(id, daysAgo(1), 0, "done", 1.0)
        store.setCheckin(id, today(), 0, "done", 1.0)
        assertEquals(2, store.streak(store.getPlan(id)!!).current)

        // 取消今天
        store.setCheckin(id, today(), 0, "none", null)
        val after = store.streak(store.getPlan(id)!!)
        assertEquals("取消后只剩昨天这一条", 1, after.current)

        store.deletePlan(id)
    }
}