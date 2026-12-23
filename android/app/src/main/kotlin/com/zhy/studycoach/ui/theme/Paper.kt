package com.zhy.studycoach.ui.theme

import androidx.compose.ui.graphics.Color

/**
 * 设计令牌 —— 低饱和绿 + 暖白纸墨。
 *
 * 取自 docs/design-system.md，和设计预览 docs/design-preview.html 一一对应。
 *
 * 原则：
 *   - 主色是低饱和绿（不是陶土橙，也不再是 Material 蓝紫）
 *   - 暖色（琥珀）只在三处出现：开始下一项、卷卷提示点、专注到点
 *   - 背景是暖白，不是黄纸；卡片用 1px 描边 + 背景差做层次，不靠阴影
 */
object Paper {

    /* ---------- 主色：低饱和绿 ---------- */
    val Green50 = Color(0xFFF1F6F2)
    val Green100 = Color(0xFFE2EDE5)
    val Green300 = Color(0xFF9DBFA8)
    val Green500 = Color(0xFF5A8F6E)
    val Green600 = Color(0xFF4A7A5B)
    val Green700 = Color(0xFF3B6249)

    /* ---------- 暖色：少量点缀 ---------- */
    val Amber50 = Color(0xFFFBF1E6)
    val Amber500 = Color(0xFFC97B3C)
    val Amber700 = Color(0xFF8E5323)

    /* ---------- 中性：暖白纸墨 ---------- */
    val Bg = Color(0xFFF8F7F4)
    val Surface = Color(0xFFFFFFFF)
    val Surface2 = Color(0xFFF3F2EE)
    val Ink = Color(0xFF1F251F)
    val Ink2 = Color(0xFF5D665D)
    val Ink3 = Color(0xFF93A093)
    val Line = Color(0xFFE8E6E0)

    /* ---------- 语义 ---------- */
    val Danger = Color(0xFFC25A4A)
    val DangerBg = Color(0xFFFBEDEA)

    /* ---------- 专注页渐变的三个色阶 ---------- */
    val FocusTop = Color(0xFFFBFAF7)
    val FocusMid = Color(0xFFF7F8F5)
    val FocusLow = Color(0xFFEFF3EF)
}

/** 深色模式：深墨绿底 + 提亮的绿 */
object PaperDark {
    val Bg = Color(0xFF161A17)
    val Surface = Color(0xFF20261F)
    val Surface2 = Color(0xFF2A312A)
    val Ink = Color(0xFFE8EDE6)
    val Ink2 = Color(0xFFA9B3A9)
    val Ink3 = Color(0xFF6E7A6E)
    val Line = Color(0xFF313A32)

    val Green50 = Color(0xFF1E2A21)
    val Green100 = Color(0xFF243428)
    val Green300 = Color(0xFF6F9C82)
    val Green500 = Color(0xFF7FB494)
    val Green600 = Color(0xFF8FC4A3)
    val Green700 = Color(0xFFAED9BC)

    val Amber50 = Color(0xFF2D2418)
    val Amber500 = Color(0xFFD99254)
    val Amber700 = Color(0xFFE7B381)

    val Danger = Color(0xFFE27C6A)
    val DangerBg = Color(0xFF33201C)
}

/**
 * 圆角 —— 比上一版收敛（原来 16px，现在 14px）。
 * 设计稿的 --r-sm 6 / --r-md 10 / --r-lg 14。
 */
object R {
    val Sm = 6
    val Md = 10
    val Lg = 14
    val Full = 999
}

/**
 * 间距 —— 8pt 栅格。
 */
object S {
    val S1 = 4
    val S2 = 8
    val S3 = 12
    val S4 = 16
    val S5 = 20
    val S6 = 24
    val S8 = 32
}