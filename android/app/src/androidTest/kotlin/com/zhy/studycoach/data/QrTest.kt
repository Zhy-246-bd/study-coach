package com.zhy.studycoach.data

import androidx.test.ext.junit.runners.AndroidJUnit4
import com.google.zxing.BinaryBitmap
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import com.zhy.studycoach.ui.buildQr
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith

/**
 * 二维码测试。
 *
 * 除了测解析规则，最重要的是「真的生成一张图，再把它读回来」，
 * 确认画出来的码是能被扫的，不是一张花屏。
 */
@RunWith(AndroidJUnit4::class)
class QrTest {

    /* ---------- 内容格式 ---------- */

    @Test
    fun 生成的内容带SC前缀() {
        assertEquals("SC:990073", QrRules.encode("990073"))
        assertEquals("SC:710603", QrRules.encode(" 710603 "))
    }

    @Test
    fun 能解析标准格式() {
        assertEquals("990073", QrRules.parse("SC:990073"))
        assertEquals("710603", QrRules.parse("  SC:710603  "))
    }

    @Test
    fun 能解析纯数字() {
        assertEquals("990073", QrRules.parse("990073"))
    }

    @Test
    fun 能从链接里抠出学习号() {
        assertEquals("990073", QrRules.parse("https://example.com/add?code=990073"))
    }

    @Test
    fun 无效内容返回空() {
        assertNull(QrRules.parse(""))
        assertNull(QrRules.parse(null))
        assertNull(QrRules.parse("随便一段文字"))
        assertNull(QrRules.parse("SC:123"))          // 位数不够
        assertNull(QrRules.parse("12345"))           // 5 位
    }

    @Test
    fun 无效内容给中文提示() {
        val (code, err) = QrRules.parseOrExplain("乱码")
        assertNull(code)
        assertNotNull(err)
        println("提示: $err")
    }

    /* ---------- 真实生成 + 读回 ---------- */

    @Test
    fun 生成的二维码能被读回原内容() {
        val content = QrRules.encode("990073")
        val bitmap = buildQr(content, 400)
        assertNotNull("应该生成位图", bitmap)

        val w = bitmap!!.width
        val h = bitmap.height
        assertEquals("应该是正方形", w, h)

        val pixels = IntArray(w * h)
        bitmap.getPixels(pixels, 0, w, 0, 0, w, h)

        // 转成 zxing 能读的格式
        val source = RGBLuminanceSource(w, h, pixels)
        val binary = BinaryBitmap(HybridBinarizer(source))

        val result = QRCodeReader().decode(binary)
        println("读回的内容: ${result.text}")
        assertEquals("读回来应该和生成的一致", content, result.text)

        // 再解析一次学习号
        assertEquals("990073", QrRules.parse(result.text))
    }

    @Test
    fun 另一个学习号也能生成并读回() {
        val content = QrRules.encode("710603")
        val bitmap = buildQr(content, 300)!!
        val pixels = IntArray(bitmap.width * bitmap.height)
        bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)

        val result = QRCodeReader().decode(
            BinaryBitmap(HybridBinarizer(RGBLuminanceSource(bitmap.width, bitmap.height, pixels))),
        )
        assertEquals(content, result.text)
    }

    @Test
    fun 空内容不生成图() {
        assertNull(buildQr("", 200))
        assertNull(buildQr("   ", 200))
    }

    @Test
    fun 尺寸为0不崩溃() {
        assertNull(buildQr("SC:990073", 0))
        assertNull(buildQr("SC:990073", -10))
    }
}