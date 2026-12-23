package com.zhy.studycoach.data

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * 卷卷对话的集成测试。
 *
 * 确认服务端返回的字段（reply / action / summary / autoApply / target）
 * 我们的解析都没问题，各分支能进到正确的地方。
 */
@RunWith(AndroidJUnit4::class)
class PetChatTest {

    private val TEST_BASE = "http://10.0.2.2:3000"
    private val phone = "18826751087"
    private val password = "123456"

    private lateinit var remote: Remote

    @Before
    fun setUp() {
        remote = Remote(InstrumentationRegistry.getInstrumentation().targetContext)
        remote.baseUrl = TEST_BASE
        remote.logout()
        runBlocking { remote.login(phone, password) }
    }

    /** 打印一次完整返回，看字段齐不齐 */
    private fun chat(msg: String): JSONObject = runBlocking { remote.petChat(msg, emptyList()) }

    @Test
    fun 闲聊返回一句话且不改计划() {
        val o = chat("你好")

        val reply = o.str("reply")
        val action = o.optJSONObject("action")
        val type = action?.str("type").orEmpty()

        println("回复: $reply")
        println("动作类型: $type")
        println("autoApply: ${o.optBoolean("autoApply")}")

        assertTrue("应该有回复", reply.isNotBlank())
        // 闲聊不该改计划
        assertTrue("闲聊不该产生改计划动作，实际是 $type", type.isBlank() || type == "none")
    }

    @Test
    fun 说每天只能学一小时_识别为改时长() {
        val o = chat("我每天只能学一个小时")
        val action = o.optJSONObject("action")
        val type = action?.str("type").orEmpty()

        println("回复: ${o.str("reply")}")
        println("动作: $action")
        println("summary: ${o.str("summary")}")
        println("autoApply: ${o.optBoolean("autoApply")}")

        assertNotNull("应该有 action", action)
        // AI 可能识别成 set_daily_hours，也可能先反问，两种都算合理
        if (type == "set_daily_hours") {
            val hours = action!!.optDouble("hours", -1.0)
            println("识别出的小时数: $hours")
            assertTrue("小时数应该在 0.5–6 之间", hours in 0.5..6.0)
            assertTrue("改时长应该自动执行", o.optBoolean("autoApply"))
        } else {
            println("（这次先反问，没有直接改）")
            assertTrue("不识别时 type 应为 none", type == "none" || type.isBlank())
        }
    }

    @Test
    fun 说任务太多_识别为减量() {
        val o = chat("最近任务太多了，我根本做不完")
        println("回复: ${o.str("reply")}")
        println("动作: ${o.optJSONObject("action")}")
        println("summary: ${o.str("summary")}")
        assertTrue("应该有回复", o.str("reply").isNotBlank())
    }

    @Test
    fun 说薄弱点变化_识别为update_weak() {
        val o = chat("我现在听力最差，其他都还行")
        val action = o.optJSONObject("action")
        val type = action?.str("type").orEmpty()

        println("回复: ${o.str("reply")}")
        println("动作: $action")
        println("summary: ${o.str("summary")}")
        println("autoApply: ${o.optBoolean("autoApply")}")

        if (type == "update_weak") {
            val weak = action!!.optJSONArray("weak_points")
            assertNotNull("应该带 weak_points", weak)
            println("薄弱点: $weak")
            // 改薄弱点需要用户确认，不能自动执行
            assertTrue("改薄弱点应该等确认", !o.optBoolean("autoApply"))
        }
    }

    @Test
    fun 说撤销_识别为undo() {
        val o = chat("撤销刚才的改动")
        val action = o.optJSONObject("action")
        val type = action?.str("type").orEmpty()

        println("回复: ${o.str("reply")}")
        println("动作: $action")
        println("summary: ${o.str("summary")}")

        if (type == "undo") {
            assertTrue("撤销需要确认", !o.optBoolean("autoApply"))
        }
    }

    @Test
    fun 说删计划_带确认提示() {
        val o = chat("把 DetailTest 删了吧")
        val action = o.optJSONObject("action")
        val type = action?.str("type").orEmpty()

        println("回复: ${o.str("reply")}")
        println("动作: $action")
        println("summary: ${o.str("summary")}")
        println("target: ${o.optJSONObject("target")}")

        if (type == "delete_plan") {
            assertTrue("删除必须有确认文案", o.str("summary").isNotBlank())
            assertTrue("删除不能自动执行", !o.optBoolean("autoApply"))
        }
    }

    @Test
    fun 空消息被服务端拒绝() {
        val e = runCatching { runBlocking { remote.petChat("   ", emptyList()) } }.exceptionOrNull()
        assertNotNull("空消息应该报错", e)
        val msg = (e as Remote.ApiException).message ?: ""
        println("提示: $msg")
        assertTrue("提示不该为空", msg.isNotBlank())
    }

    @Test
    fun 返回字段结构完整() {
        val o = chat("今天学得怎么样")
        // 关键字段都要存在（值可以为空）
        listOf("reply", "autoApply", "summary", "currentHours").forEach { key ->
            println("$key = ${o.opt(key)}")
        }
        assertTrue("必须有 reply 字段", o.has("reply"))
        assertTrue("必须有 autoApply 字段", o.has("autoApply"))
    }
}