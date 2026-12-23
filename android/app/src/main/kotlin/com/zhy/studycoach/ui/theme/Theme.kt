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
 * 浅色主题 —— 低饱和绿 + 暖白。
 *
 * 每个 semantic 角色都显式赋值，不依赖 Material 默认（默认是蓝紫色系）。
 */
private val LightScheme = lightColorScheme(
    primary = Paper.Green500,
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Paper.Green100,
    onPrimaryContainer = Paper.Green700,

    secondary = Paper.Green600,
    onSecondary = Color(0xFFFFFFFF),
    secondaryContainer = Paper.Green50,
    onSecondaryContainer = Paper.Green700,

    tertiary = Paper.Amber500,
    onTertiary = Color(0xFFFFFFFF),
    tertiaryContainer = Paper.Amber50,
    onTertiaryContainer = Paper.Amber700,

    background = Paper.Bg,
    onBackground = Paper.Ink,
    surface = Paper.Surface,
    onSurface = Paper.Ink,
    surfaceVariant = Paper.Surface2,
    onSurfaceVariant = Paper.Ink2,

    outline = Paper.Line,
    outlineVariant = Paper.Line,

    error = Paper.Danger,
    onError = Color(0xFFFFFFFF),
    errorContainer = Paper.DangerBg,
    onErrorContainer = Paper.Danger,

    inverseSurface = Paper.Ink,
    inverseOnSurface = Paper.Bg,

    surfaceTint = Paper.Green500,
    surfaceBright = Paper.Surface,
    surfaceDim = Paper.Surface2,
    surfaceContainerLowest = Paper.Surface,
    surfaceContainerLow = Paper.Surface,
    surfaceContainer = Paper.Bg,
    surfaceContainerHigh = Paper.Surface2,
    surfaceContainerHighest = Paper.Surface2,
)

/** 深色主题 —— 深墨绿底 + 提亮的绿 */
private val DarkScheme = darkColorScheme(
    primary = PaperDark.Green500,
    onPrimary = Color(0xFF0F1A12),
    primaryContainer = PaperDark.Green100,
    onPrimaryContainer = PaperDark.Green700,

    secondary = PaperDark.Green600,
    onSecondary = Color(0xFF0F1A12),
    secondaryContainer = PaperDark.Green50,
    onSecondaryContainer = PaperDark.Green700,

    tertiary = PaperDark.Amber500,
    onTertiary = Color(0xFF231A0E),
    tertiaryContainer = PaperDark.Amber50,
    onTertiaryContainer = PaperDark.Amber700,

    background = PaperDark.Bg,
    onBackground = PaperDark.Ink,
    surface = PaperDark.Surface,
    onSurface = PaperDark.Ink,
    surfaceVariant = PaperDark.Surface2,
    onSurfaceVariant = PaperDark.Ink2,

    outline = PaperDark.Line,
    outlineVariant = PaperDark.Line,

    error = PaperDark.Danger,
    onError = Color(0xFF2A0E06),
    errorContainer = PaperDark.DangerBg,
    onErrorContainer = PaperDark.Danger,

    inverseSurface = PaperDark.Ink,
    inverseOnSurface = PaperDark.Bg,

    surfaceTint = PaperDark.Green500,
    surfaceBright = PaperDark.Surface2,
    surfaceDim = PaperDark.Bg,
    surfaceContainerLowest = PaperDark.Bg,
    surfaceContainerLow = PaperDark.Surface,
    surfaceContainer = PaperDark.Surface,
    surfaceContainerHigh = PaperDark.Surface2,
    surfaceContainerHighest = PaperDark.Surface2,
)

/**
 * 字号 —— 6 级（原来 9 级）。
 *
 * 设计稿：Display 28 / Title 20 / Heading 16 / Body 14 / Caption 12 / Micro 11
 * 中文行高 1.55-1.6。
 */
private val DesignTypography = Typography(
    displayLarge = TextStyle(fontSize = 28.sp, lineHeight = 34.sp, fontWeight = FontWeight.SemiBold),
    displayMedium = TextStyle(fontSize = 24.sp, lineHeight = 30.sp, fontWeight = FontWeight.SemiBold),
    displaySmall = TextStyle(fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold),
    headlineLarge = TextStyle(fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold),
    headlineMedium = TextStyle(fontSize = 18.sp, lineHeight = 24.sp, fontWeight = FontWeight.SemiBold),
    headlineSmall = TextStyle(fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold),
    titleLarge = TextStyle(fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold),
    titleMedium = TextStyle(fontSize = 15.sp, lineHeight = 21.sp, fontWeight = FontWeight.Medium),
    titleSmall = TextStyle(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium),
    bodyLarge = TextStyle(fontSize = 15.sp, lineHeight = 23.sp),
    bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 22.sp),
    bodySmall = TextStyle(fontSize = 12.sp, lineHeight = 18.sp),
    labelLarge = TextStyle(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium),
    labelMedium = TextStyle(fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium),
    labelSmall = TextStyle(fontSize = 11.sp, lineHeight = 14.sp, fontWeight = FontWeight.Medium),
)

/**
 * 全局主题。
 *
 * @param darkTheme 跟随系统；用户在设置里手动选的主题由外层传进来
 */
@Composable
fun StudyCoachTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    val scheme = if (darkTheme) DarkScheme else LightScheme

    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val window = (view.context as? Activity)?.window ?: return@SideEffect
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
        typography = DesignTypography,
        content = content,
    )
}