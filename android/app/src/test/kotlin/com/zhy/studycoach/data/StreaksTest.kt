package com.zhy.studycoach.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * 连续打卡算法的单元测试。
 * 参考 Loop Habit Tracker 的 StreakListTest：给具体日期，断言具体数字。
 */
class StreaksTest {

    private val today = "2026-12-10"

    /* ---------- 日期转换：必须互逆，且不受时区影响 ---------- */

    @Test
    fun `日期转天数和转回来必须一致`() {
        val samples = listOf("1970-01-01", "2026-12-08", "2026-12-31", "2027-01-01", "2000-02-29")
        for (s in samples) {
            val day = Streaks.toEpochDay(s)
            assertEquals("$s 转回来不一致", s, Streaks.fromEpochDay(day!!))
        }
    }

    @Test
    fun `二〇二六年十二月十日对应的天数是明确的`() {
        // 不依赖任何时区的时间戳，只校验天数本身
        assertEquals(20797L, Streaks.toEpochDay("2026-12-10"))
        assertEquals("2026-12-10", Streaks.fromEpochDay(20797L))
    }

    @Test
    fun `非法日期返回 null`() {
        assertNull(Streaks.toEpochDay("bad-date"))
        assertNull(Streaks.toEpochDay(""))
        assertNull(Streaks.toEpochDay("2026-13-01"))
    }

    /* ---------- 基础场景 ---------- */

    @Test
    fun `空列表返回全零`() {
        val r = Streaks.compute(emptyList(), today)
        assertEquals(0, r.current)
        assertEquals(0, r.best)
        assertEquals(0, r.spans.size)
    }

    @Test
    fun `今天连续三天 当前应为3`() {
        val r = Streaks.compute(listOf("2026-12-08", "2026-12-09", "2026-12-10"), today)
        assertEquals(3, r.current)
        assertEquals(3, r.best)
        assertEquals(1, r.spans.size)
        assertEquals("2026-12-08", r.spans[0].start)
        assertEquals("2026-12-10", r.spans[0].end)
        assertEquals(3, r.spans[0].days)
    }

    @Test
    fun `乱序和重复不影响结果`() {
        val r = Streaks.compute(
            listOf("2026-12-10", "2026-12-08", "2026-12-09", "2026-12-09"),
            today,
        )
        assertEquals(3, r.current)
        assertEquals(1, r.spans.size)
    }

    @Test
    fun `昨天是最后一天 当前仍然算延续`() {
        val r = Streaks.compute(listOf("2026-12-08", "2026-12-09"), today)
        assertEquals(2, r.current)
    }

    @Test
    fun `前天就断了 当前应为0但历史最长保留`() {
        val r = Streaks.compute(
            listOf("2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"),
            today,
        )
        assertEquals(0, r.current)
        assertEquals(5, r.best)
    }

    @Test
    fun `中间断开算多段 取最长`() {
        val r = Streaks.compute(
            listOf(
                "2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04",
                "2026-11-06", "2026-11-07",
                "2026-12-08", "2026-12-09", "2026-12-10",
            ),
            today,
        )
        assertEquals(3, r.spans.size)
        assertEquals(4, r.best)
        assertEquals(3, r.current)
        assertEquals("2026-11-01", r.spans[0].start)
        assertEquals("2026-11-04", r.spans[0].end)
        assertEquals(4, r.spans[0].days)
    }

    @Test
    fun `跨月连续`() {
        val r = Streaks.compute(
            listOf("2026-11-29", "2026-11-30", "2026-12-01"),
            "2026-12-01",
        )
        assertEquals(3, r.current)
        assertEquals(3, r.spans.first().days)
    }

    @Test
    fun `跨年连续`() {
        val r = Streaks.compute(
            listOf("2026-12-31", "2027-01-01", "2027-01-02"),
            "2027-01-02",
        )
        assertEquals(3, r.current)
        assertEquals(3, r.spans.first().days)
    }

    @Test
    fun `单天打卡`() {
        val r = Streaks.compute(listOf("2026-12-10"), today)
        assertEquals(1, r.current)
        assertEquals(1, r.best)
    }

    @Test
    fun `非法日期被忽略`() {
        val r = Streaks.compute(listOf("2026-12-10", "bad-date", ""), today)
        assertEquals(1, r.current)
        assertEquals(1, r.best)
    }

    @Test
    fun `今天的日期非法时 当前连续归零但不崩`() {
        val r = Streaks.compute(listOf("2026-12-08", "2026-12-09"), "bad")
        assertEquals(0, r.current)
        assertEquals(2, r.best)
    }
}