package com.zhy.studycoach.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zhy.studycoach.R
import com.zhy.studycoach.data.PetAdvice
import com.zhy.studycoach.ui.theme.Paper
import kotlin.math.sin

/**
 * 卷卷：站在界面右下角的立体猫头鹰。
 *
 * 形象来源：public/pet-avatar.png（网页版同一只），
 * 已抠成透明底、放大到 480px，保证在手机上锐利。
 *
 * 视觉规则（按用户要求）：
 *   - **不要圆球、不要方块、不要 emoji、不要头像裁切**
 *   - 全身完整站立，直接落在背景上
 *   - 轻动画：缓慢呼吸 + 偶尔眨眼般的微幅摆动
 *   - 有话说时头顶出现一个小气泡点，不铺大卡片
 *
 * 避让：调用方负责设置 padding，让它避开底部导航、
 * 任务行的打卡框和专注按钮。
 */
@Composable
fun PetOwl(
    visible: Boolean,
    hasAdvice: Boolean,
    expanded: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    size: Dp = 72.dp,
) {
    // 呼吸：非常慢、幅度很小，像真的在站着呼吸
    val t = rememberInfiniteTransition(label = "owl-breath")
    val breath by t.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(2600, easing = LinearEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "breath",
    )

    // 展开气泡时缩一点点，把视觉重心让给气泡内容
    val shrink = if (expanded) 0.94f else 1f
    val stretch = 1f + breath * 0.012f
    val sway = if (expanded) 0f else sin(breath * Math.PI * 2).toFloat() * 1.2f

    AnimatedVisibility(
        visible = visible,
        enter = fadeIn(tween(220)) + scaleIn(initialScale = 0.85f),
        exit = fadeOut(tween(180)) + scaleOut(targetScale = 0.85f),
        modifier = modifier,
    ) {
        Box(contentAlignment = Alignment.BottomCenter) {
            Image(
                painter = painterResource(R.drawable.pet_owl),
                contentDescription = "卷卷",
                modifier = Modifier
                    .size(size)
                    .graphicsLayer {
                        scaleX = shrink
                        scaleY = shrink * stretch
                        rotationZ = sway
                    }
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = onClick,
                    ),
            )

            // 有话说：头顶一个小点，不抢内容
            if (hasAdvice && !expanded) {
                Box(
                    Modifier
                        .align(Alignment.TopEnd)
                        .offset(x = (-6).dp, y = 4.dp)
                        .size(8.dp)
                        .clip(RoundedCornerShape(50))
                        .background(Paper.Accent),
                )
            }
        }
    }
}

/**
 * 卷卷的小气泡。
 *
 * 默认只显示一行话（像朋友在旁边嘀咕一句），
 * 用户点「展开」才看到完整内容和操作。
 *
 * 这样首屏不会被大块卡片占掉——任务和打卡始终是主角。
 */
@Composable
fun PetBubble(
    line: String,
    advice: PetAdvice?,
    expanded: Boolean,
    onExpand: () -> Unit,
    onAction: (String, PetAdvice) -> Unit,
    onOpenChat: () -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier.widthIn(max = 268.dp),
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surface,
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        shadowElevation = 4.dp,
        tonalElevation = 0.dp,
    ) {
        Column(Modifier.padding(horizontal = 12.dp, vertical = 10.dp)) {
            if (!expanded) {
                // 收起态：一行 + 两个小入口
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        line,
                        fontSize = 12.5.sp,
                        lineHeight = 18.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        color = MaterialTheme.colorScheme.onSurface,
                        modifier = Modifier.weight(1f).clickable { onExpand() },
                    )
                    Spacer(Modifier.width(6.dp))
                    Text(
                        "展开",
                        fontSize = 11.sp,
                        color = MaterialTheme.colorScheme.primary,
                        modifier = Modifier
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = onExpand,
                            )
                            .padding(4.dp),
                    )
                }
            } else {
                // 展开态：标题 + 正文 + 依据 + 动作
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        advice?.title ?: "卷卷",
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.Medium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        "×",
                        fontSize = 15.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = onDismiss,
                            )
                            .padding(horizontal = 4.dp),
                    )
                }

                Spacer(Modifier.height(6.dp))
                Text(line, fontSize = 12.5.sp, lineHeight = 18.sp)

                advice?.reason?.takeIf { it.isNotBlank() }?.let {
                    Spacer(Modifier.height(5.dp))
                    Text(
                        it,
                        fontSize = 11.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }

                val actions = advice?.actions.orEmpty()
                if (actions.isNotEmpty()) {
                    Spacer(Modifier.height(9.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                        actions.take(2).forEach { a ->
                            if (a.type == "open_plan") {
                                OutlinedButton(
                                    onClick = { advice?.let { onAction(a.type, it) } },
                                    contentPadding = PaddingValues(horizontal = 11.dp, vertical = 0.dp),
                                    modifier = Modifier.height(32.dp),
                                ) { Text(a.label, fontSize = 11.5.sp) }
                            } else {
                                Button(
                                    onClick = { advice?.let { onAction(a.type, it) } },
                                    contentPadding = PaddingValues(horizontal = 11.dp, vertical = 0.dp),
                                    modifier = Modifier.height(32.dp),
                                ) { Text(a.label, fontSize = 11.5.sp) }
                            }
                        }
                    }
                }

                Spacer(Modifier.height(6.dp))
                Text(
                    "和卷卷说说 →",
                    fontSize = 11.5.sp,
                    color = MaterialTheme.colorScheme.primary,
                    modifier = Modifier
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = onOpenChat,
                        )
                        .padding(vertical = 3.dp),
                )
            }
        }
    }
}