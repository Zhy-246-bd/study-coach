package com.zhy.studycoach.notify

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 提醒文案的单元测试。
 * 拆出 ReminderMessage 就是为了能这样直接断言，不用跑模拟器。
 */
class ReminderMessageTest {

    @Test
    fun `没有计划时不打扰`() {
        val c = ReminderMessage.contentFor(0, 0, hasPlan = false)
        assertFalse(c.shouldNotify)
        assertEquals("", c.body)
    }

    @Test
    fun `有计划的今天没有任务时不打扰`() {
        val c = ReminderMessage.contentFor(0, 0, hasPlan = true)
        assertFalse(c.shouldNotify)
    }

    @Test
    fun `一项没做 语气稍强`() {
        val c = ReminderMessage.contentFor(0, 4, hasPlan = true)
        assertTrue(c.shouldNotify)
        assertEquals("今天的 4 项任务还没开始，现在动起来。", c.body)
    }

    @Test
    fun `做了一部分 说还剩几项`() {
        val c = ReminderMessage.contentFor(2, 5, hasPlan = true)
        assertTrue(c.shouldNotify)
        assertEquals("今天还有 3 项没打卡，现在开始还来得及。", c.body)
    }

    @Test
    fun `全部完成 给一句肯定`() {
        val c = ReminderMessage.contentFor(5, 5, hasPlan = true)
        assertTrue(c.shouldNotify)
        assertEquals("今天的任务都完成了，休息一下。", c.body)
    }

    @Test
    fun `完成数超过总数不出现负数`() {
        val c = ReminderMessage.contentFor(7, 5, hasPlan = true)
        assertTrue(c.shouldNotify)
        assertEquals("今天的任务都完成了，休息一下。", c.body)
    }

    @Test
    fun `只差一项`() {
        val c = ReminderMessage.contentFor(4, 5, hasPlan = true)
        assertEquals("今天还有 1 项没打卡，现在开始还来得及。", c.body)
    }

    @Test
    fun `标题始终是学习教练`() {
        for ((done, total) in listOf(0 to 3, 1 to 3, 3 to 3)) {
            assertEquals("学习教练", ReminderMessage.contentFor(done, total, true).title)
        }
    }
}