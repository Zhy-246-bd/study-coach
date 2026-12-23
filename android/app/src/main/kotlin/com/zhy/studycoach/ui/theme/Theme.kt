package com.zhy.studycoach.ui.theme

import android.app.Activity
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat

/**
 * 浅色：暖纸 + 陶土橙。
 *
 * 每个 semantic 角色都显式赋值，不靠 Material 默认——
 * 默认方案是蓝紫色系，和"纸与猫头鹰"的气质完全不搭。
 */
private val WarmLight = lightColorScheme(
    // 主色：陶土橙，用在按钮、强调、进度条
    primary = Paper.Accent,
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Paper.AccentSoft,
    onPrimaryContainer = Paper.AccentInk,

    // 次要色：复用墨绿（完成状态）
    secondary = Paper.Ok,
    onSecondary = Color(0xFFFFFFFF),
    secondaryContainer = Paper.OkSoft,
    onSecondaryContainer = Paper.Ok,

    // 第三色：暖棕，用在"未开始"这类状态
    tertiary = Color(0xFF7A6A58),
    onTertiary = Color(0xFFFFFFFF),
    tertiaryContainer = Paper.Soft,
    onTertiaryContainer = Paper.Ink,

    // 背景与卡片
    background = Paper.Bg,
    onBackground = Paper.Ink,
    surface = Paper.Card,
    onSurface = Paper.Ink,
    surfaceVariant = Paper.Soft,
    onSurfaceVariant = Paper.Muted,

    // 描边（Material3 的 outline 正好对应 --line）
    outline = Paper.Line,
    outlineVariant = Paper.Line,

    // 错误
    error = Paper.Warn,
    onError = Color(0xFFFFFFFF),
    errorContainer = Paper.AccentSoft,
    onErrorContainer = Paper.AccentInk,

    // 反色表面
    inverseSurface = Paper.Ink,
    inverseOnSurface = Paper.Bg,

    // 表面层级：都是纸的微差，不是灰阶
    surfaceTint = Paper.Accent,
    surfaceBright = Paper.Card,
    surfaceDim = Paper.Soft,
    surfaceContainerLowest = Paper.Card,
    surfaceContainerLow = Paper.Card,
    surfaceContainer = Paper.Bg,
    surfaceContainerHigh = Paper.Soft,
    surfaceContainerHighest = Paper.Soft,
)

/** 深色：深咖啡底 + 提亮的陶土橙 */
private val WarmDark = darkColorScheme(
    primary = PaperDark.Accent,
    onPrimary = Color(0xFF2A1408),
    primaryContainer = PaperDark.AccentSoft,
    onPrimaryContainer = PaperDark.AccentInk,

    secondary = PaperDark.Ok,
    onSecondary = Color(0xFF10240F),
    secondaryContainer = Color(0x334D7C4A),
    onSecondaryContainer = PaperDark.Ok,

    tertiary = Color(0xFFC0AE99),
    onTertiary = Color(0xFF2A1F14),
    tertiaryContainer = PaperDark.SurfaceVariant,
    onTertiaryContainer = PaperDark.Ink,

    background = PaperDark.Bg,
    onBackground = PaperDark.Ink,
    surface = PaperDark.Card,
    onSurface = PaperDark.Ink,
    surfaceVariant = PaperDark.SurfaceVariant,
    onSurfaceVariant = PaperDark.Muted,

    outline = PaperDark.Line,
    outlineVariant = PaperDark.Line,

    error = PaperDark.Warn,
    onError = Color(0xFF2A0E06),
    errorContainer = Color(0x33E06B4A),
    onErrorContainer = Color(0xFFFFC8B8),

    inverseSurface = PaperDark.Ink,
    inverseOnSurface = PaperDark.Bg,

    surfaceTint = PaperDark.Accent,
    surfaceBright = PaperDark.SurfaceVariant,
    surfaceDim = PaperDark.Bg,
    surfaceContainerLowest = PaperDark.Bg,
    surfaceContainerLow = PaperDark.Card,
    surfaceContainer = PaperDark.Card,
    surfaceContainerHigh = PaperDark.SurfaceVariant,
    surfaceContainerHighest = PaperDark.SurfaceVariant,
)

/**
 * 字号。
 *
 * 网页正文 14-15px，标题 20-24px。
 * 这里按同一比例定，中文行高给足（1.5 倍左右），否则挤。
 */
private val WarmTypography = Typography(
    displaySmall = TextStyle(fontSize = 30.sp, lineHeight = 38.sp, fontWeight = FontWeight.Bold),
    headlineMedium = TextStyle(fontSize = 24.sp, lineHeight = 32.sp, fontWeight = FontWeight.Bold),
    headlineSmall = TextStyle(fontSize = 20.sp, lineHeight = 28.sp, fontWeight = FontWeight.SemiBold),
    titleLarge = TextStyle(fontSize = 18.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold),
    titleMedium = TextStyle(fontSize = 15.sp, lineHeight = 22.sp, fontWeight = FontWeight.Medium),
    titleSmall = TextStyle(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium),
    bodyLarge = TextStyle(fontSize = 15.sp, lineHeight = 23.sp),
    bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 21.sp),
    bodySmall = TextStyle(fontSize = 12.sp, lineHeight = 18.sp),
    labelLarge = TextStyle(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium),
    labelMedium = TextStyle(fontSize = 12.sp, lineHeight = 16.sp),
    labelSmall = TextStyle(fontSize = 11.sp, lineHeight = 15.sp),
)

/**
 * 全局主题。
 *
 * 只跟随系统深浅色，不在这里做手动切换——手动切换在 SettingsScreen
 * 里存进 Store，由调用方传 darkTheme 进来。
 */
@Composable
fun StudyCoachTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    val scheme = if (darkTheme) WarmDark else WarmLight

    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val window = (view.context as? Activity)?.window ?: return@SideEffect
            // 状态栏透明 + 图标跟着主题走，避免深色底上出现黑字
            window.statusBarColor = Color.Transparent.toArgb()
            window.navigationBarColor = Color.Transparent.toArgb()
            WindowCompat.getInsetsController(window, view).apply {
                isAppearanceLightStatusBars = !darkTheme
                isAppearanceLightNavigationBars = !darkTheme
            }
        }
    }

    MaterialTheme(
        colorScheme = scheme,
        typography = WarmTypography,
        content = content,
    )
}