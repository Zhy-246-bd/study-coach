package com.zhy.studycoach.ui

import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.material3.MaterialTheme

/**
 * 圆形头像。
 *
 * 头像来源可能是：
 *  - 空 → 用名字首字生成一个纯色圆
 *  - data:image/...;base64,xxx → 解码后显示
 *  - http(s)://... → 交给调用方（本项目暂未用到）
 */
@Composable
fun Avatar(
    name: String,
    avatar: String,
    size: Dp = 64.dp,
    modifier: Modifier = Modifier,
) {
    val bitmap = remember(avatar) { decodeDataUrl(avatar) }

    Box(
        modifier
            .size(size)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.primaryContainer),
        contentAlignment = Alignment.Center,
    ) {
        if (bitmap != null) {
            Image(
                bitmap = bitmap.asImageBitmap(),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.size(size).clip(CircleShape),
            )
        } else {
            Text(
                text = name.trim().take(1).uppercase().ifBlank { "?" },
                fontSize = (size.value * 0.42f).sp,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onPrimaryContainer,
            )
        }
    }
}

/** 解析 data:image/xxx;base64,YYYY，失败返回 null */
internal fun decodeDataUrl(src: String) = runCatching {
    if (src.isBlank() || !src.startsWith("data:")) return@runCatching null
    val comma = src.indexOf(',')
    if (comma < 0) return@runCatching null
    val bytes = Base64.decode(src.substring(comma + 1), Base64.DEFAULT)
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
}.getOrNull()