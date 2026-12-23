package com.zhy.studycoach.data

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * 搭子相关接口的集成测试。
 * 重点验证：使用 POST 处理邀请（之前错写成 PATCH，服务端会返回 405）。
 */
@RunWith(AndroidJUnit4::class)
class BuddyApiTest {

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

    @Test
    fun 搭子列表包含需要展示的三类数据() {
        val list = runBlocking { remote.fetchBuddies() }

        println("搭子 ${list.buddies.size} / 收到邀请 ${list.incoming.size} / 发出邀请 ${list.outgoing.size}")
        list.buddies.forEach { b ->
            println("  ${b.name}: ${b.preview}")
            assertTrue("搭子必须有 userId", b.userId.isNotBlank())
            assertTrue("搭子必须有名字", b.name.isNotBlank())
        }
        // 账号里已知有 1 个搭子
        assertTrue("应该至少有一个搭子", list.buddies.isNotEmpty())
    }

    @Test
    fun 加自己会被服务端拒绝并给中文提示() {
        // 用自己的手机号邀请自己
        val e = runCatching { runBlocking { remote.inviteBuddy(phone) } }.exceptionOrNull()

        assertNotNull("应该抛异常", e)
        val msg = (e as Remote.ApiException).message ?: ""
        println("提示: $msg")
        assertTrue("应该是中文提示", msg.contains("不能加自己") || msg.contains("自己"))
    }

    @Test
    fun 邀请不存在的号码给出提示() {
        val e = runCatching { runBlocking { remote.inviteBuddy("19900000000") } }.exceptionOrNull()

        assertNotNull("应该抛异常", e)
        val msg = (e as Remote.ApiException).message ?: ""
        println("提示: $msg")
        assertTrue("提示不该为空", msg.isNotBlank())
        assertTrue("不该是英文", !msg.contains("Exception"))
    }

    @Test
    fun 处理不存在的邀请不会崩溃() {
        val e = runCatching { runBlocking { remote.decideBuddy("not-a-real-id", "accept") } }
            .exceptionOrNull()

        // 服务端会返回"邀请不存在"，我们要能解析成中文
        val msg = (e as? Remote.ApiException)?.message ?: ""
        println("提示: $msg")
        assertTrue("应该有中文提示", msg.isNotBlank())
        assertTrue("不该是 405 方法不允许", !msg.contains("405"))
    }

    @Test
    fun 用POST提交邀请处理_服务端能识别动作() {
        // 关键回归：如果用了 PATCH，服务端会 405；这里必须不能是 405
        val buddies = runBlocking { remote.fetchBuddies() }
        val incoming = buddies.incoming.firstOrNull()
            ?: return   // 没有待处理邀请就跳过

        val e = runCatching { runBlocking { remote.decideBuddy(incoming.id, "reject") } }
            .exceptionOrNull()
        if (e != null) {
            val msg = (e as Remote.ApiException).message ?: ""
            assertTrue("不该是方法不允许：$msg", !msg.contains("405"))
            assertTrue("不该是 action 不识别：$msg", !msg.contains("只能是 accept"))
        }
    }
}