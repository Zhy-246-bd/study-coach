package com.zhy.studycoach.ui

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter

/**
 * 把一段文本画成二维码。
 *
 * 用 zxing 的 QRCodeWriter，纯本地计算，不联网。
 * 容错级别用 M（能挡住约 15% 的污损），和网页版保持一致。
 */
@Composable
fun QrImage(
    content: String,
    size: Dp = 220.dp,
    modifier: Modifier = Modifier,
) {
    val bitmap = remember(content, size) { buildQr(content, size.value.toInt()) }

    if (bitmap != null) {
        Image(
            bitmap = bitmap.asImageBitmap(),
            contentDescription = "二维码",
            modifier = modifier.size(size),
        )
    }
}

/** 生成二维码位图；内容为空或生成失败返回 null */
internal fun buildQr(content: String, pixelSize: Int): Bitmap? {
    if (content.isBlank() || pixelSize <= 0) return null

    return runCatching {
        val hints = mapOf(
            EncodeHintType.CHARACTER_SET to "UTF-8",
            EncodeHintType.ERROR_CORRECTION to com.google.zxing.qrcode.decoder.ErrorCorrectionLevel.M,
            EncodeHintType.MARGIN to 1,
        )
        val matrix = QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, pixelSize, pixelSize, hints)

        val w = matrix.width
        val h = matrix.height
        val pixels = IntArray(w * h)
        val black = 0xFF1C1C1E.toInt()
        val white = 0xFFFFFFFF.toInt()

        for (y in 0 until h) {
            val offset = y * w
            for (x in 0 until w) {
                pixels[offset + x] = if (matrix.get(x, y)) black else white
            }
        }

        Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply {
            setPixels(pixels, 0, w, 0, 0, w, h)
        }
    }.getOrNull()
}