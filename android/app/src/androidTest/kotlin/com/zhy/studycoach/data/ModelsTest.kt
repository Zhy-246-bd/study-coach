package com.zhy.studycoach.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Test
import org.junit.runner.RunWith

/**
 * 数据模型的解析测试（纯 JVM，不依赖 Android）。
 *
 * 重点覆盖：服务端把字段返回成 JSON null 时，
 * 不能变成字符串 "null" 显示在界面上（「我的」页曾经就显示成 null）。
 */
@RunWith(AndroidJUnit4::class)
class ModelsTest {

    @Test
    fun 昵称为_JSON_null_时不显示成字符串_null() {
        val o = JSONObject("""{"id":"u1","username":"bd","code":"990073","nickname":null}""")
        val p = Profile.from(o)

        assertEquals("bd", p.username)
        assertEquals("", p.nickname)
        assertEquals("昵称为空时用用户名显示", "bd", p.displayName)
    }

    @Test
    fun 昵称缺失时也用用户名() {
        val o = JSONObject("""{"id":"u1","username":"bd","code":"990073"}""")
        val p = Profile.from(o)
        assertEquals("bd", p.displayName)
    }

    @Test
    fun 有昵称优先用昵称() {
        val o = JSONObject("""{"username":"bd","nickname":"小明"}""")
        assertEquals("小明", Profile.from(o).displayName)
    }

    @Test
    fun 什么都没有时显示同学() {
        val p = Profile.from(JSONObject("{}"))
        assertEquals("同学", p.displayName)
    }

    @Test
    fun 首字母用于默认头像() {
        assertEquals("B", Profile.from(JSONObject("""{"username":"bd"}""")).initial)
        assertEquals("张", Profile.from(JSONObject("""{"nickname":"张三"}""")).initial)
        assertEquals("?", Profile.from(JSONObject("{}")).initial)
    }

    @Test
    fun 学习号能正确解析() {
        val p = Profile.from(JSONObject("""{"code":"990073"}"""))
        assertEquals("990073", p.code)
    }

    /* ---------- 搭子 ---------- */

    @Test
    fun 搭子列表字段解析() {
        val o = JSONObject(
            """{"id":"b1","userId":"u2","name":"246","state":"waiting",
               "stateCn":"等你回来","streak":3,"done":1,"total":2,"percent":50}""",
        )
        val b = Buddy.from(o)

        assertEquals("b1", b.id)
        assertEquals("u2", b.userId)
        assertEquals("246", b.name)
        assertEquals(3, b.streak)
        assertEquals("有 total 时预览显示今日进度", "今天 1/2 · 连续 3 天", b.preview)
    }

    @Test
    fun 搭子有最后一条消息时优先显示消息() {
        val o = JSONObject("""{"name":"246","lastText":"我刚打完卡","lastFromMe":false}""")
        assertEquals("我刚打完卡", Buddy.from(o).preview)
    }

    @Test
    fun 自己发的消息加我前缀() {
        val o = JSONObject("""{"name":"246","lastText":"加油","lastFromMe":true}""")
        assertEquals("我：加油", Buddy.from(o).preview)
    }

    @Test
    fun 搭子名字为_null_时预览回落到状态() {
        val o = JSONObject("""{"name":null,"stateCn":"蔫了"}""")
        val b = Buddy.from(o)
        assertEquals("", b.name)
        assertEquals("蔫了", b.preview)
        assertEquals("?", b.initial)
    }

    /* ---------- 消息 ---------- */

    @Test
    fun 消息能区分我和对方() {
        val me = "u1"
        val mine = Message.from(JSONObject("""{"id":"m1","from":"u1","text":"我发的"}"""))
        val theirs = Message.from(JSONObject("""{"id":"m2","from":"u2","text":"对方发的"}"""))

        assertTrue(mine.isMine(me))
        assertFalse(theirs.isMine(me))
    }

    @Test
    fun 消息兼容_user_id_和_body_字段名() {
        val m = Message.from(JSONObject("""{"id":"m1","user_id":"u2","body":"兼容写法"}"""))
        assertEquals("u2", m.from)
        assertEquals("兼容写法", m.text)
    }

    /* ---------- 卷卷 ---------- */

    @Test
    fun 卷卷状态解析() {
        val o = JSONObject(
            """{"ok":true,"state":"droopy","cn":"蔫了","line":"我有点没精神",
               "streak":2,"done":0,"total":7,"left":7}""",
        )
        val pet = PetState.from(o)

        assertTrue(pet.ok)
        assertEquals("droopy", pet.state)
        assertEquals("蔫了", pet.cn)
        assertEquals("我有点没精神", pet.line)
        assertEquals(7, pet.left)
    }

    @Test
    fun 卷卷缺字段时有默认值() {
        val pet = PetState.from(JSONObject("{}"))
        assertEquals("normal", pet.state)
        assertEquals(0, pet.left)
        assertFalse(pet.ok)
    }
}