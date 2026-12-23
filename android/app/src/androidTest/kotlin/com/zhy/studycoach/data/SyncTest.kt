package com.zhy.studycoach.data

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/**
 * 云端同步的本地部分测试。
 *
 * 不打真网络：只验证队列、覆盖规则这些纯本地逻辑，
 * 真实同步流程靠模拟器联调验证。
 */
@RunWith(AndroidJUnit4::class)
class SyncTest {

    private lateinit var store: Store
    private val fmt = DateTimeFormatter.ofPattern("yyyy-MM-dd")
    private val planId = "sync-test-plan"

    @Before
    fun setUp() {
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        store = Store(ctx)
        store.clearAllPlans()
    }

    @After
    fun tearDown() {
        store.clearAllPlans()
    }

    private fun today() = LocalDate.now().format(fmt)

    private fun planJson(tasks: Int = 2): String {
        val d = today()
        val t = (0 until tasks).joinToString(",") {
            """{"content":"任务$it","estimated_hours":0.5,"priority":"medium"}"""
        }
        return """{"goal":{"title":"同步测试"},"days":[{"date":"$d","weekday_cn":"周一","phase_name":"学习","tasks":[$t]}]}"""
    }

    /* ---------- 待推送队列 ---------- */

    @Test
    fun 打卡会进待推送队列() {
        store.queueCheckin(planId, today(), 0, "done", 0.5)
        assertEquals(1, store.pendingCount())

        val item = store.pendingCheckins().first()
        assertEquals(planId, item.planId)
        assertEquals(0, item.taskIndex)
        assertEquals("done", item.status)
        assertEquals(0.5, item.hours!!, 0.001)
    }

    @Test
    fun 同一项反复点只留最后一次() {
        store.queueCheckin(planId, today(), 0, "done", 0.5)
        store.queueCheckin(planId, today(), 0, "none", null)

        assertEquals("同一项只该有一条待推送", 1, store.pendingCount())
        assertEquals("none", store.pendingCheckins().first().status)
    }

    @Test
    fun 推送成功后清掉队列() {
        store.queueCheckin(planId, today(), 0, "done", 0.5)
        store.clearPending(planId, today(), 0)
        assertEquals(0, store.pendingCount())
    }

    @Test
    fun 不同任务各自排队() {
        store.queueCheckin(planId, today(), 0, "done", 0.5)
        store.queueCheckin(planId, today(), 1, "done", 1.0)
        assertEquals(2, store.pendingCount())
    }

    /* ---------- 云端覆盖本地 ---------- */

    @Test
    fun 云端新增计划会写进本地() {
        val isNew = store.upsertPlanFromCloud(planId, "同步测试", today(), 1, planJson())
        assertTrue("第一次应该是新增", isNew)

        val rec = store.getPlan(planId)
        assertNotNull(rec)
        assertEquals("同步测试", rec!!.title)
    }

    @Test
    fun 云端更新计划会覆盖本地() {
        store.upsertPlanFromCloud(planId, "旧标题", today(), 1, planJson())
        val isNew = store.upsertPlanFromCloud(planId, "新标题", today(), 1, planJson())
        assertFalse("第二次应该是更新", isNew)

        assertEquals("新标题", store.getPlan(planId)!!.title)
    }

    @Test
    fun 云端已删的计划本地也删() {
        store.upsertPlanFromCloud(planId, "要删的", today(), 1, planJson())
        assertTrue(store.allPlanIds().contains(planId))

        store.removePlan(planId)
        assertFalse(store.allPlanIds().contains(planId))
        assertNull(store.getPlan(planId))
    }

    /* ---------- 打卡覆盖规则 ---------- */

    @Test
    fun 云端打卡会覆盖本地() {
        store.upsertPlanFromCloud(planId, "同步测试", today(), 1, planJson())
        store.replaceCheckinsFromCloud(
            planId,
            listOf(Triple(today(), 0, "done"), Triple(today(), 1, "skipped")),
        )

        val marks = store.marks(planId)
        assertEquals("done", marks["${today()}#0"])
        assertEquals("skipped", marks["${today()}#1"])
    }

    @Test
    fun 本地待推送的打卡不会被云端覆盖() {
        store.upsertPlanFromCloud(planId, "同步测试", today(), 1, planJson())

        // 用户在手机点了第 0 项，还没推上去
        store.setCheckin(planId, today(), 0, "done", 0.5)
        store.queueCheckin(planId, today(), 0, "done", 0.5)

        // 云端此时还不知道这次操作（还是空的）
        store.replaceCheckinsFromCloud(planId, emptyList())

        val marks = store.marks(planId)
        assertEquals(
            "本地刚点的不能被云端清掉",
            "done",
            marks["${today()}#0"],
        )
        assertEquals("待推送队列也还在", 1, store.pendingCount())
    }

    @Test
    fun 没有待推送时云端为空就清空本地() {
        store.upsertPlanFromCloud(planId, "同步测试", today(), 1, planJson())
        store.setCheckin(planId, today(), 0, "done", 0.5)

        store.replaceCheckinsFromCloud(planId, emptyList())

        assertTrue("没有待推送，云端说了算", store.marks(planId).isEmpty())
    }

    /* ---------- 清空 ---------- */

    @Test
    fun 清空会删掉计划和队列() {
        store.upsertPlanFromCloud(planId, "同步测试", today(), 1, planJson())
        store.setCheckin(planId, today(), 0, "done", 0.5)
        store.queueCheckin(planId, today(), 0, "done", 0.5)

        store.clearAllPlans()

        assertTrue(store.allPlanIds().isEmpty())
        assertEquals(0, store.pendingCount())
        assertTrue(store.marks(planId).isEmpty())
    }

    /* ---------- 报告文案 ---------- */

    @Test
    fun 同步报告文案() {
        assertEquals("计划已是最新", SyncReport(plansPulled = 8).summary())
        assertEquals("同步到 2 份新计划", SyncReport(plansPulled = 2, plansAdded = 2).summary())
        assertEquals("补推了 3 条打卡", SyncReport(checkinsPushed = 3).summary())
        assertEquals("没网", SyncReport(errors = listOf("没网")).summary())
        assertFalse(SyncReport(errors = listOf("x")).ok)
    }
}