package com.zhy.studycoach.data

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * 真实调用线上接口的集成测试。
 *
 * 目的：确认 Remote 里每个方法都能解析服务端的真实返回，
 * 而不是对着自己编的数据自测。
 *
 * 需要网络。模拟器没网时会失败 —— 这是预期行为，说明环境有问题。
 */
@RunWith(AndroidJUnit4::class)
class RemoteApiTest {

    private lateinit var remote: Remote

    /** 通过 adb reverse tcp:3000 连到电脑上的服务 */
    private val TEST_BASE = "http://10.0.2.2:3000"

    private val phone = "18826751087"
    private val password = "123456"

    @Before
    fun setUp() {
        remote = Remote(InstrumentationRegistry.getInstrumentation().targetContext)
        // 模拟器没有外网 DNS，走 adb reverse 连本机服务（内容与线上一致）
        remote.baseUrl = TEST_BASE
    }

    private fun loginIfNeeded() = runBlocking {
        if (!remote.loggedIn) remote.login(phone, password)
    }

    @Test
    fun 登录后能拿到会话() {
        runBlocking { remote.login(phone, password) }
        assertTrue("登录后 loggedIn 应为 true", remote.loggedIn)
    }

    @Test
    fun 密码错误给出中文提示() {
        val e = runCatching { runBlocking { remote.login(phone, "wrong-password-123") } }.exceptionOrNull()
        assertTrue("应该抛 ApiException", e is Remote.ApiException)
        val msg = (e as Remote.ApiException).message ?: ""
        println("错误提示: $msg")
        assertTrue("提示不该为空", msg.isNotBlank())
        assertFalse("不该是英文堆栈", msg.contains("Exception"))
    }

    @Test
    fun 个人资料包含学习号() {
        loginIfNeeded()
        val p = runBlocking { remote.fetchProfile() }

        println("资料: id=${p.id} username=${p.username} code=${p.code} nickname=${p.nickname}")
        assertTrue("应该有 id", p.id.isNotBlank())
        assertTrue("应该有用户名", p.username.isNotBlank())
        assertTrue("学习号不该为空", p.code.isNotBlank())
        assertTrue("名字用于显示，不该为空", p.displayName.isNotBlank())
    }

    @Test
    fun 计划列表能解析() {
        loginIfNeeded()
        val plans = runBlocking { remote.fetchPlanTitles() }
        println("云端计划数: ${plans.size}")
        plans.take(3).forEach { (title, days) -> println("  $title ($days 天)") }
        // 不强制有数据，但要能拿到列表（空列表也算通过）
        assertTrue("应该返回列表", plans is List<*>)
    }

    @Test
    fun 搭子列表能解析() {
        loginIfNeeded()
        val list = runBlocking { remote.fetchBuddies() }

        println("搭子数: ${list.buddies.size} 收到的邀请: ${list.incoming.size} 发出的邀请: ${list.outgoing.size}")
        list.buddies.forEach { b ->
            println("  搭子: name=${b.name} state=${b.stateCn} 今天 ${b.done}/${b.total} 预览=${b.preview}")
        }

        // 你账号里有 1 个搭子，验证解析正确
        assertTrue("应该至少有一个搭子", list.buddies.isNotEmpty())
        list.buddies.forEach { b ->
            assertTrue("搭子应该有名字", b.name.isNotBlank())
            assertTrue("搭子应该有 userId（点进聊天要用）", b.userId.isNotBlank())
        }
    }

    @Test
    fun 卷卷状态能解析() {
        loginIfNeeded()
        val pet = runBlocking { remote.fetchPet() }

        println("卷卷: state=${pet.state} cn=${pet.cn} line=${pet.line}")
        println("  今天 ${pet.done}/${pet.total} 还剩 ${pet.left} 连续 ${pet.streak} 天")

        assertTrue("ok 应为 true", pet.ok)
        assertTrue("状态不该为空", pet.state.isNotBlank())
        assertTrue("应该有一句台词", pet.line.isNotBlank())
    }

    @Test
    fun 聊天记录能读取() {
        loginIfNeeded()
        val buddies = runBlocking { remote.fetchBuddies() }
        val target = buddies.buddies.firstOrNull() ?: return

        val page = runBlocking { remote.fetchMessages(target.userId) }
        println("和「${target.name}」的消息数: ${page.messages.size} 我的id: ${page.myUserId}")

        assertTrue("应该能拿到我的 id", page.myUserId.isNotBlank())
        page.messages.take(3).forEach { m ->
            println("  ${if (m.isMine(page.myUserId)) "我" else "对方"}: ${m.text}")
        }
    }

    @Test
    fun 未登录时接口返回登录过期() {
        remote.logout()
        val e = runCatching { runBlocking { remote.fetchBuddies() } }.exceptionOrNull()
        val msg = (e as? Remote.ApiException)?.message ?: ""
        println("未登录提示: $msg")
        assertTrue("应该提示登录", msg.contains("登录"))
    }


}