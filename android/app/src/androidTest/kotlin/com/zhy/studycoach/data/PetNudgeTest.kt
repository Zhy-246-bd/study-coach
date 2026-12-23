package com.zhy.studycoach.data

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.time.LocalTime

/**
 * 卷卷主动开口的判断测试。
 *
 * 这层是纯函数，所以能把"凌晨三点""晚上十一点"这些场景直接喂进去测，
 * 不用真的等到那个时间。
 */
@RunWith(AndroidJUnit4::class)
class PetNudgeTest {

    private fun t(hour: Int, minute: Int = 0) = LocalTime.of(hour, minute)

    /* ---------- 长时间没动 ---------- */

    @Test
    fun 空闲超过45分钟会提醒() {
        val line = PetNudge.decide(
            idleMinutes = 50,
            now = t(14),
            total = 5,
            done = 2,
            said = PetNudge.Said(),
        )
        assertNotNull(line)
        println("说话: $line")
        assertTrue(line!!.contains("没动静"))
    }

    @Test
    fun 空闲不足45分钟不提醒() {
        val line = PetNudge.decide(
            idleMinutes = 20,
            now = t(14),
            total = 5,
            done = 2,
            said = PetNudge.Said(),
        )
        assertNull(line)
    }

    /* ---------- 晚间提醒 ---------- */

    @Test
    fun 晚上8点还没开始会提醒() {
        val line = PetNudge.decide(
            idleMinutes = 5,
            now = t(20, 30),
            total = 5,
            done = 0,
            said = PetNudge.Said(),
        )
        assertNotNull(line)
        assertTrue(line!!.contains("还没开始"))
    }

    @Test
    fun 晚上8点已经做了一些就不催() {
        val line = PetNudge.decide(
            idleMinutes = 5,
            now = t(20, 30),
            total = 5,
            done = 2,
            said = PetNudge.Said(),
        )
        assertNull("已经动了就别催", line)
    }

    @Test
    fun 晚上10点没做完_说明天也行() {
        val line = PetNudge.decide(
            idleMinutes = 5,
            now = t(22, 30),
            total = 5,
            done = 2,
            said = PetNudge.Said(evening = true), // 晚上8点那句已经说过
        )
        assertNotNull(line)
        assertTrue(line!!.contains("明天也行"))
    }

    @Test
    fun 晚上10点已做完就不说() {
        val line = PetNudge.decide(
            idleMinutes = 5,
            now = t(22, 30),
            total = 5,
            done = 5,
            said = PetNudge.Said(evening = true),
        )
        assertNull(line)
    }

    /* ---------- 只说不重复 ---------- */

    @Test
    fun 说过一次就不再重复() {
        val said = PetNudge.Said().mark("idle")
        val line = PetNudge.decide(
            idleMinutes = 120,
            now = t(14),
            total = 5,
            done = 2,
            said = said,
        )
        assertNull("同一句话一天只说一次", line)
    }

    @Test
    fun 不同种类的话互不影响() {
        val said = PetNudge.Said(idle = true)
        val line = PetNudge.decide(
            idleMinutes = 0,
            now = t(21),
            total = 5,
            done = 0,
            said = said,
        )
        assertNotNull("空闲说过不代表晚上不能提醒", line)
    }

    /* ---------- 序列化 ---------- */

    @Test
    fun 说过的话能存能读() {
        val s = PetNudge.Said(idle = true, late = true)
        val encoded = s.encode()
        println("编码: $encoded")
        val back = PetNudge.Said.decode(encoded)
        assertEquals(s, back)
    }

    @Test
    fun 空字符串解出来什么都没说() {
        assertEquals(PetNudge.Said(), PetNudge.Said.decode(""))
    }

    /* ---------- 字数定位 ---------- */

    @Test
    fun 能认出是哪句话() {
        assertEquals("idle", PetNudge.idOf("快一小时没动静了，卡在哪了？"))
        assertEquals("evening", PetNudge.idOf("今天还没开始，还来得及。"))
        assertEquals("late", PetNudge.idOf("这个点了，做完的就算数，剩下的明天也行。"))
        assertEquals("", PetNudge.idOf("随便一句话"))
    }

    /* ---------- 边界 ---------- */

    @Test
    fun 没有任务时不说话() {
        val line = PetNudge.decide(
            idleMinutes = 100,
            now = t(21),
            total = 0,
            done = 0,
            said = PetNudge.Said(),
        )
        assertNull("今天没安排就别打扰", line)
    }

    @Test
    fun 恰好45分钟会触发() {
        val line = PetNudge.decide(
            idleMinutes = 45,
            now = t(14),
            total = 3,
            done = 1,
            said = PetNudge.Said(),
        )
        assertNotNull(line)
    }
}