package com.zhy.studycoach.data

import androidx.test.ext.junit.runners.AndroidJUnit4
import com.zhy.studycoach.ui.formatTime
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * 聊天相关的解析与校验测试。
 *
 * 重点：服务端 buddy_messages 表的字段是 from_id，之前只认 from/user_id，会导致
 * 所有消息都被当成"对方发的"，左右全歪。
 */
@RunWith(AndroidJUnit4::class)
class ChatTest {

    /* ---------- 消息解析 ---------- */

    @Test
    fun 解析服务端真实字段_from_id() {
        val o = JSONObject(
            """{"id":"m1","from_id":"u1","to_id":"u2","text":"一起学",
               "created_at":"2026-12-11T06:12:33.123Z"}""",
        )
        val m = Message.from(o)
        assertEquals("m1", m.id)
        assertEquals("u1", m.from)
        assertEquals("一起学", m.text)
        assertEquals("2026-12-11T06:12:33.123Z", m.at)
    }

    @Test
    fun 我发的消息判断在右侧() {
        val o = JSONObject("""{"id":"m1","from_id":"me","text":"我来打卡了"}""")
        val m = Message.from(o)
        assertTrue(m.isMine("me"))
        assertFalse(m.isMine("other"))
    }

    @Test
    fun 兼容from和user_id写法() {
        assertEquals("a", Message.from(JSONObject("""{"from":"a","text":"x"}""")).from)
        assertEquals("b", Message.from(JSONObject("""{"user_id":"b","text":"x"}""")).from)
    }

    @Test
    fun 字段全空时不崩溃() {
        val m = Message.from(JSONObject("{}"))
        assertEquals("", m.from)
        assertEquals("", m.text)
        assertFalse(m.isMine("me"))
    }

    /* ---------- 发送校验 ---------- */

    @Test
    fun 空消息不能发() {
        assertNotNull(ChatRules.check(""))
        assertNotNull(ChatRules.check("   "))
        assertFalse(ChatRules.canSend(""))
    }

    @Test
    fun 一条消息可以发() {
        assertNull(ChatRules.check("在吗"))
        assertTrue(ChatRules.canSend("在吗"))
    }

    @Test
    fun 上限200字可以发() {
        assertNull(ChatRules.check("字".repeat(200)))
    }

    @Test
    fun 超过200字不能发() {
        val err = ChatRules.check("字".repeat(201))
        assertNotNull(err)
        println("提示: $err")
        assertTrue(err!!.contains("200"))
    }

    @Test
    fun 超长输入会被截断() {
        val clamped = ChatRules.clamp("字".repeat(350))
        assertEquals(200, clamped.length)
        assertTrue(ChatRules.canSend(clamped))
    }

    /* ---------- 时间格式 ---------- */

    @Test
    fun 国际标准时间能格式化() {
        // 2026-12-11T06:12:33Z 在 UTC+8 是 14:12
        val t = formatTime("2026-12-11T06:12:33.123Z")
        assertNotNull("应该能解析", t)
        println("格式化结果: $t")
        assertTrue("应该包含小时分钟", t!!.contains(":"))
    }

    @Test
    fun 空时间返回空() {
        assertNull(formatTime(""))
    }

    @Test
    fun 畸形时间不崩溃() {
        assertNull(formatTime("不是时间"))
        assertNull(formatTime("2026-13-45"))
    }
}