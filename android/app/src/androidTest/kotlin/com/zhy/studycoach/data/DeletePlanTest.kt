package com.zhy.studycoach.data

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith

/**
 * 删除计划的完整性测试。
 *
 * 之前 deletePlan 会 DELETE reports WHERE plan_id=?，但 reports 表没有 plan_id 列，
 * 导致「删除任何计划都崩溃」。这里把这条路径测住。
 */
@RunWith(AndroidJUnit4::class)
class DeletePlanTest {

    private val store = Store(InstrumentationRegistry.getInstrumentation().targetContext)

    @Test
    fun 删除计划不会崩溃且相关数据被清干净() {
        val id = "del-" + System.nanoTime()
        store.savePlan(id, "待删除", "2026-12-01", 30, """{"days":[]}""")
        store.setCheckin(id, "2026-12-10", 0, "done", 1.0)

        // 有数据
        assertNotNull("计划应存在", store.getPlan(id))
        val before = store.marks(id)
        assertEquals("应有 1 条打卡", 1, before.size)

        // 删除 —— 这一句在 bug 版本里会抛 SQLiteException
        store.deletePlan(id)

        // 都清掉了
        assertNull("计划应被删除", store.getPlan(id))
        assertEquals("打卡记录应被清空", 0, store.marks(id).size)
    }

    @Test
    fun 删除不存在的计划也不崩溃() {
        store.deletePlan("不存在的id-" + System.nanoTime())
    }

    @Test
    fun 删除一个计划不影响另一个() {
        val keep = "keep-" + System.nanoTime()
        val drop = "drop-" + System.nanoTime()
        store.savePlan(keep, "保留", "2026-12-01", 30, """{"days":[]}""")
        store.savePlan(drop, "删除", "2026-12-01", 30, """{"days":[]}""")
        store.setCheckin(keep, "2026-12-10", 0, "done", 1.0)
        store.setCheckin(drop, "2026-12-10", 0, "done", 1.0)

        store.deletePlan(drop)

        assertNotNull("另一个计划应还在", store.getPlan(keep))
        assertEquals("另一个计划的打卡应还在", 1, store.marks(keep).size)
        assertNull("被删的计划应没了", store.getPlan(drop))

        store.deletePlan(keep)
    }
}