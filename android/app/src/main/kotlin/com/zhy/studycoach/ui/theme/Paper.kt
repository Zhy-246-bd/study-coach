package com.zhy.studycoach.ui.theme

import androidx.compose.ui.graphics.Color

/**
 * 暖纸色设计令牌。
 *
 * 全部取自网页版 app/globals.css 的 :root，一一对应，
 * 保证原生端和 Web 端看起来是同一套设计。
 *
 * 原则：
 *   - 背景是纸的颜色，不是白的
 *   - 强调色是陶土橙，不是 Material 默认的蓝紫
 *   - 正文用暖黑，辅助文字用暖灰，描边极浅
 */
object Paper {
    // ---------- 浅色（默认） ----------
    val Bg = Color(0xFFF6F1E8)          // --bg      背景暖纸
    val Card = Color(0xFFFFFDF8)        // --card    卡片比背景略亮
    val Ink = Color(0xFF2C231A)         // --ink     正文
    val Muted = Color(0xFF8D7C68)       // --muted   辅助文字
    val Line = Color(0xFFE6DCCB)        // --line    描边
    val Accent = Color(0xFFB8501F)      // --accent  陶土橙
    val AccentInk = Color(0xFF98401A)   // --accent-ink
    val Soft = Color(0xFFF0E6D6)        // --soft    比背景深一档的填充
    val Warn = Color(0xFFC2410C)        // --warn
    val Ok = Color(0xFF4D7C4A)          // --ok

    // 强调色的浅底：给 chip / 高亮行用
    val AccentSoft = Color(0x1FB8501F)  // 12% 陶土橙
    val AccentLine = Color(0x3DB8501F)  // 24% 陶土橙
    val OkSoft = Color(0x1F4D7C4A)

    // 专注页的暖纸渐变（三档，和服务端 Web 版一致的色系）
    val FocusTop = Color(0xFFF7EFE4)
    val FocusMid = Color(0xFFEFDFCC)
    val FocusLow = Color(0xFFE5CDB5)
}

/**
 * 深色主题。
 *
 * 网页版没有完整的深色，这里按同一套色相压暗：
 * 背景是深咖啡不是纯黑，保持"纸"的质感。
 */
object PaperDark {
    val Bg = Color(0xFF1E1A16)
    val Card = Color(0xFF292420)
    val SurfaceVariant = Color(0xFF332C26)
    val Ink = Color(0xFFEFE6DA)
    val Muted = Color(0xFFA89885)
    val Line = Color(0xFF3E362E)
    val Accent = Color(0xFFD9723F)      // 深色下提亮一档，保证对比度
    val AccentInk = Color(0xFFE88B5C)
    val Soft = Color(0xFF332C26)
    val Warn = Color(0xFFE06B4A)
    val Ok = Color(0xFF7FB07A)

    val AccentSoft = Color(0x33D9723F)
    val AccentLine = Color(0x4DD9723F)
}

/**
 * 圆角与间距。
 *
 * 网页版 --radius 16px / --radius-sm 10px。
 * Compose 里按 dp 用，和 Web 在 390dp 宽度下视觉一致。
 */
object PaperRadius {
    val Card = 16
    val Small = 10
    val Pill = 999
}

object PaperSpacing {
    val Page = 16          // 页面左右留白
    val CardPad = 14       // 卡片内边距
    val Gap = 10           // 卡片之间
    val GapLoose = 14      // 分组之间
}