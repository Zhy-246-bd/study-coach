package com.zhy.studycoach.data

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * 昵称 / 头像校验规则测试。
 * 规则必须和服务端 /api/me/profile 一致，否则本地放过了服务端还会拒。
 */
@RunWith(AndroidJUnit4::class)
class ProfileRulesTest {

    @Test
    fun 昵称空串不行() {
        assertNotNull(ProfileRules.checkNickname(""))
        assertNotNull(ProfileRules.checkNickname("   "))
        assertFalse(ProfileRules.nicknameOk(""))
    }

    @Test
    fun 昵称1个字可以() {
        assertNull(ProfileRules.checkNickname("A"))
        assertNull(ProfileRules.checkNickname("张"))
        assertTrue(ProfileRules.nicknameOk("张"))
    }

    @Test
    fun 昵称16个字可以() {
        val n = "一".repeat(16)
        assertNull(ProfileRules.checkNickname(n))
    }

    @Test
    fun 昵称17个字不行() {
        val n = "一".repeat(17)
        val err = ProfileRules.checkNickname(n)
        assertNotNull(err)
        println("提示: $err")
        assertTrue("提示应说明上限", err!!.contains("16"))
    }

    @Test
    fun 昵称首尾空格要去掉再算长度() {
        // 加空格后是 18 长度，但去掉空格只有 16，应该通过
        val n = "  " + "一".repeat(16) + "  "
        assertNull(ProfileRules.checkNickname(n))
    }

    @Test
    fun 头像为空不行() {
        assertNotNull(ProfileRules.checkAvatar(""))
        assertFalse(ProfileRules.avatarOk(""))
    }

    @Test
    fun 支持jpeg头像() {
        val ok = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ"
        assertNull(ProfileRules.checkAvatar(ok))
    }

    @Test
    fun 支持png和webp() {
        assertNull(ProfileRules.checkAvatar("data:image/png;base64,iVBORw0KGgo="))
        assertNull(ProfileRules.checkAvatar("data:image/webp;base64,UklGRhYAAABXRUJQ"))
    }

    @Test
    fun 不支持gif和随意格式() {
        assertNotNull(ProfileRules.checkAvatar("data:image/gif;base64,R0lGODlh"))
        assertNotNull(ProfileRules.checkAvatar("https://example.com/a.png"))
        assertNotNull(ProfileRules.checkAvatar("随便一段文字"))
    }

    @Test
    fun 超过40万字符不行() {
        val big = "data:image/jpeg;base64," + "A".repeat(400_000)
        val err = ProfileRules.checkAvatar(big)
        assertNotNull(err)
        println("提示: $err")
        assertTrue("提示应说明太大", err!!.contains("大"))
    }

    @Test
    fun 刚好40万字符以内可以() {
        val ok = "data:image/jpeg;base64," + "A".repeat(399_900)
        assertNull(ProfileRules.checkAvatar(ok))
    }

    @Test
    fun 手机号打码() {
        assertEquals("188****1087", com.zhy.studycoach.ui.maskPhone("18826751087"))
        assertEquals("—", com.zhy.studycoach.ui.maskPhone(""))
        assertEquals("123", com.zhy.studycoach.ui.maskPhone("123"))
    }
}