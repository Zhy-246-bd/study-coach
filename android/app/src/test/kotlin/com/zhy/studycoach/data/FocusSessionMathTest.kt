package com.zhy.studycoach.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 专注计时口径的回归测试。
 *
 * 这一组测试对应上一轮验收发现的实际问题：
 *   「专注 60 分钟、暂停 30 分钟，被错误地记成 60 分钟」
 *
 * 规则（与后端 lib/study-session.js、lib/study-time.js 完全一致）：
 *   净学习 = (结束 - 开始) - 累计暂停
 *   夹到 [0, 8 小时]
 */
class FocusSessionMathTest {

    private val minute = 60_000L
    private val hour = 60 * minute

    /* ---------- 1. 基本净时长 ---------- */

    @Test
    fun `专注 60 分钟不暂停 净时长就是 60 分钟`() {
        val net = FocusSessionMath.net(rawMs = 60 * minute, pausedMs = 0)
        assertEquals(60 * minute, net)
        assertEquals(60, FocusSessionMath.minutes(net))
    }

    @Test
    fun `专注 60 分钟暂停 30 分钟 净时长必须是 30 分钟`() {
        // 这是上一轮的 bug：曾经算成 60 分钟
        val net = FocusSessionMath.net(rawMs = 60 * minute, pausedMs = 30 * minute)
        assertEquals(30 * minute, net)
        assertEquals(30, FocusSessionMath.minutes(net))
    }

    @Test
    fun `暂停比总时长还久时算 0 而不是负数`() {
        val net = FocusSessionMath.net(rawMs = 5 * minute, pausedMs = 20 * minute)
        assertEquals(0L, net)
    }

    @Test
    fun `多次暂停累加后仍然只算净时长`() {
        // 60 分钟里暂停了 10 + 10 + 10 = 30 分钟
        val net = FocusSessionMath.net(rawMs = 60 * minute, pausedMs = 30 * minute)
        assertEquals(30, FocusSessionMath.minutes(net))
    }

    /* ---------- 2. 异常退出 / 挂机保护 ---------- */

    @Test
    fun `忘记结束放了 24 小时 截断到 8 小时`() {
        val net = FocusSessionMath.net(rawMs = 24 * hour, pausedMs = 0)
        assertEquals(8 * hour, net)
        assertEquals(8 * 60, FocusSessionMath.minutes(net))
    }

    @Test
    fun `跨天但未超过上限时按实际净时长算`() {
        // 23:30 开始，00:30 结束 = 60 分钟，跨天但不夸张
        val net = FocusSessionMath.net(rawMs = 60 * minute, pausedMs = 0)
        assertEquals(60 * minute, net)
    }

    @Test
    fun `挂机跨天会因上限被截断，不会把整天算成学习`() {
        val net = FocusSessionMath.net(rawMs = 10 * hour, pausedMs = 0)
        assertEquals(8 * hour, net)
    }

    @Test
    fun `会话时长为负（系统时间被改）时算 0`() {
        val net = FocusSessionMath.net(rawMs = -5 * minute, pausedMs = 0)
        assertEquals(0L, net)
    }

    /* ---------- 3. 小时换算（自动填入实际用时） ---------- */

    @Test
    fun `60 分钟换算成 1 小时`() {
        assertEquals(1.0, FocusSessionMath.hours(60 * minute), 0.001)
    }

    @Test
    fun `90 分钟换算成 1_5 小时`() {
        assertEquals(1.5, FocusSessionMath.hours(90 * minute), 0.001)
    }

    @Test
    fun `有效会话至少填 0_1 小时，不能填 0`() {
        // 69 秒四舍五入到 0.1 精度本来就是 0.0，
        // 但会话有效（≥1 分钟）时下限必须是 0.1，否则用户学到的东西被记成 0
        val h = FocusSessionMath.hours(69_000L)
        assertTrue("应至少 0.1，实际 $h", h >= 0.1)
    }

    /* ---------- 4. 是否计入历史 ---------- */

    @Test
    fun `不足 1 分钟不计入历史`() {
        val net = FocusSessionMath.net(rawMs = 30_000L, pausedMs = 0)
        assertEquals(0, FocusSessionMath.minutes(net))
        assertTrue(FocusSessionMath.minutes(net) < FocusSessionMath.MIN_VALID_MINUTES)
    }

    @Test
    fun `刚好 1 分钟计入`() {
        val net = FocusSessionMath.net(rawMs = 60_000L, pausedMs = 0)
        assertEquals(1, FocusSessionMath.minutes(net))
        assertFalse(FocusSessionMath.minutes(net) < FocusSessionMath.MIN_VALID_MINUTES)
    }

    /* ---------- 5. FocusSession.elapsedMs 的暂停行为 ---------- */

    @Test
    fun `暂停中 elapsedMs 定格在暂停那一刻`() {
        val started = 1_000_000L
        val pausedAt = started + 13_000L

        val s = FocusSession(
            id = "x",
            startedAt = started,
            endedAt = null,
            pausedMs = 0,
            pausedAt = pausedAt,
            netMs = null,
            planId = null,
            taskDate = null,
            taskIndex = null,
            mode = "free",
            pomodoroMin = null,
        )

        // 暂停后过了 10 分钟再问一次，仍然是 13 秒
        val later = pausedAt + 10 * minute
        assertEquals(13_000L, s.elapsedMs(later))
        assertTrue(s.isPaused)
        assertTrue(s.isRunning)
    }

    @Test
    fun `恢复后 elapsedMs 扣掉暂停时长继续走`() {
        val started = 1_000_000L
        val s = FocusSession(
            id = "x",
            startedAt = started,
            endedAt = null,
            pausedMs = 20_000L,   // 暂停过 20 秒
            pausedAt = null,      // 已恢复
            netMs = null,
            planId = null,
            taskDate = null,
            taskIndex = null,
            mode = "free",
            pomodoroMin = null,
        )

        // 从开始算起 60 秒，扣掉暂停的 20 秒 = 40 秒
        assertEquals(40_000L, s.elapsedMs(started + 60_000L))
        assertFalse(s.isPaused)
    }
}