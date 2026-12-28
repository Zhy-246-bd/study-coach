package com.zhy.studycoach.ui

import androidx.compose.foundation.border
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zhy.studycoach.data.FocusSessionMath
import com.zhy.studycoach.data.Task
import com.zhy.studycoach.ui.theme.Paper
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** 专注页可选的背景（都是极淡的暖白渐变，不抢文字） */
private data class FocusBg(val key: String, val label: String, val top: Long, val mid: Long, val low: Long)

private val FOCUS_BGS = listOf(
    FocusBg("paper", "纸白", 0xFFFBFAF7, 0xFFF7F8F5, 0xFFEFF3EF),
    FocusBg("warm", "暖米", 0xFFFBF6EE, 0xFFF4EEE4, 0xFFECE5D8),
    FocusBg("indigo", "夜空", 0xFF2A2F2B, 0xFF232A25, 0xFF1C221E),
)

private val CLOCK_FMT = DateTimeFormatter.ofPattern("HH:mm")

/**
 * 专注自习页。
 *
 * 设计：暖白渐变 + 大号计时数字 + 一行任务信息 + 两个按钮。
 * 浅色背景上用深色文字（对比度足够，见文档「浅色背景文字对比度」）。
 * 背景色由专注页自己的选项决定，不跟随系统。
 */
@Composable
fun FocusScreen(
    vm: AppVm,
    onExit: () -> Unit,
) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version
    val session = vm.focus
    val task = vm.focusTask

    var bgKey by remember { mutableStateOf("paper") }
    val bg = FOCUS_BGS.firstOrNull { it.key == bgKey } ?: FOCUS_BGS[0]

    val now = vm.clock
    // 左上角是当前时间：用本地时区，并在专注页停留时也持续刷新（不依赖计时会话）
    var clockNow by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            clockNow = System.currentTimeMillis()
            kotlinx.coroutines.delay(1000)
        }
    }
    val localClock = remember(clockNow / 60_000) {
        Instant.ofEpochMilli(clockNow).atZone(ZoneId.systemDefault()).format(CLOCK_FMT)
    }
    val elapsedMs = session?.elapsedMs(now) ?: 0L
    val mm = (elapsedMs / 60000).toInt()
    val ss = ((elapsedMs / 1000) % 60).toInt()
    val hh = mm / 60

    val pomo = session?.pomodoroMin
    val pomoLeft = if (pomo != null) (pomo * 60 - (elapsedMs / 1000).toInt()).coerceAtLeast(0) else null

    // 按背景 key 判断用深色字还是白色字（纸白/暖米=浅底，夜空=深底）
    val isDarkBg = bg.key == "indigo"
    // 浅底用固定深色字（不跟主题走，否则深色主题 + 纸白背景会白字白底）
    val ink = if (isDarkBg) androidx.compose.ui.graphics.Color(0xFFF2F5F1) else androidx.compose.ui.graphics.Color(0xFF1F251F)
    val inkSoft = if (isDarkBg) androidx.compose.ui.graphics.Color(0xFFC2CBC3) else androidx.compose.ui.graphics.Color(0xFF4A544B)
    // 浅底用深绿（看得清），深底用提亮的绿
    val accent = if (isDarkBg) androidx.compose.ui.graphics.Color(0xFF7FB494) else androidx.compose.ui.graphics.Color(0xFF5A8F6E)
    val onAccent = if (isDarkBg) androidx.compose.ui.graphics.Color(0xFF0F1A12) else androidx.compose.ui.graphics.Color(0xFFFFFFFF)

    val todayMin = remember(bump, session, now / 60000) { vm.todayMinutes() }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    listOf(androidx.compose.ui.graphics.Color(bg.top),
                           androidx.compose.ui.graphics.Color(bg.mid),
                           androidx.compose.ui.graphics.Color(bg.low))
                )
            )
            .windowInsetsPadding(WindowInsets.safeDrawing),
    ) {
        Column(
            modifier = Modifier.fillMaxSize().padding(horizontal = 20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            // 顶部：时间 + 离开
            Row(
                Modifier.fillMaxWidth().padding(top = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    localClock,
                    fontSize = 28.sp,
                    fontWeight = FontWeight.Light,
                    color = ink,
                    style = LocalTextStyle.current.copy(fontFeatureSettings = "tnum"),
                )
                Spacer(Modifier.weight(1f))
                Text(
                    "离开",
                    fontSize = 14.sp,
                    color = inkSoft,
                    modifier = Modifier.clickable { onExit() }.padding(8.dp),
                )
            }

            Spacer(Modifier.weight(0.6f))

            // 任务信息
            if (task != null) {
                Text(vm.focusTaskPlanTitle, fontSize = 13.sp, color = inkSoft)
                Spacer(Modifier.height(6.dp))
                Text(
                    task.content,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = ink,
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    lineHeight = 24.sp,
                )
                if (task.hours > 0) {
                    Spacer(Modifier.height(4.dp))
                    Text("预计 ${(task.hours * 60).toInt()} 分钟", fontSize = 13.sp, color = inkSoft)
                }
                Spacer(Modifier.height(22.dp))
            }

            if (session == null) {
                Text(
                    text = if (task != null) "专心做这一项" else "坐下来，先把这一段时间给它",
                    fontSize = 15.sp,
                    color = ink,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(20.dp))

                if (task == null) {
                    PomodoroPicker(current = vm.pomodoroMin, onPick = { vm.setPomodoro(it) }, inkSoft = inkSoft, accent = accent, onAccent = onAccent, isDarkBg = isDarkBg)
                    Spacer(Modifier.height(18.dp))
                }

                Button(
                    onClick = { vm.startFocus(task, vm.focusTaskPlanTitle) },
                    modifier = Modifier.height(52.dp).widthIn(min = 160.dp),
                    shape = CircleShape,
                    colors = ButtonDefaults.buttonColors(containerColor = accent, contentColor = onAccent),
                ) {
                    Text("开始", fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                }

                Spacer(Modifier.height(16.dp))
                Text("今天已学 ${todayMin} 分钟", fontSize = 13.sp, color = inkSoft)
            } else {
                Text(
                    text = if (hh > 0) String.format("%d:%02d:%02d", hh, mm % 60, ss)
                    else String.format("%02d:%02d", mm, ss),
                    fontSize = 72.sp,
                    fontWeight = FontWeight.Light,
                    color = if (session.isPaused) inkSoft else ink,
                    style = LocalTextStyle.current.copy(fontFeatureSettings = "tnum"),
                )

                if (session.isPaused) {
                    Spacer(Modifier.height(10.dp))
                    Surface(shape = RoundedCornerShape(50), color = if (isDarkBg) androidx.compose.ui.graphics.Color(0xFF3A423B) else androidx.compose.ui.graphics.Color(0xFFF3F2EE)) {
                        Text(
                            "已暂停 · 这段时间不算学习",
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp),
                            fontSize = 13.sp,
                            color = ink,
                        )
                    }
                } else if (pomoLeft != null) {
                    Spacer(Modifier.height(10.dp))
                    Text(
                        text = if (pomoLeft == 0) "番茄钟到点了 · 这一轮 $pomo 分钟"
                        else "番茄钟还剩 ${pomoLeft / 60}:${String.format("%02d", pomoLeft % 60)}",
                        fontSize = 13.sp,
                        fontWeight = if (pomoLeft == 0) FontWeight.SemiBold else FontWeight.Normal,
                        color = if (pomoLeft == 0) (if (isDarkBg) androidx.compose.ui.graphics.Color(0xFFD99254) else androidx.compose.ui.graphics.Color(0xFF8E5323)) else inkSoft,
                    )
                }

                if (task != null && task.hours > 0) {
                    Spacer(Modifier.height(12.dp))
                    val pct = ((elapsedMs / (task.hours * 3600000.0)) * 100).coerceIn(0.0, 100.0)
                    LinearProgressIndicator(
                        progress = { (pct / 100).toFloat() },
                        modifier = Modifier.width(200.dp).height(5.dp).clip(CircleShape),
                        color = accent,
                        trackColor = if (isDarkBg) androidx.compose.ui.graphics.Color(0xFF3A423B)
                        else androidx.compose.ui.graphics.Color(0xFFE2EDE5),
                    )
                }

                Spacer(Modifier.height(16.dp))
                Text("今天已学 ${todayMin} 分钟", fontSize = 13.sp, color = inkSoft)

                Spacer(Modifier.height(26.dp))

                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    OutlinedButton(
                        onClick = { if (session.isPaused) vm.resumeFocus() else vm.pauseFocus() },
                        modifier = Modifier.height(46.dp).widthIn(min = 108.dp),
                        shape = CircleShape,
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = ink),
                        border = androidx.compose.foundation.BorderStroke(1.5.dp, if (isDarkBg) androidx.compose.ui.graphics.Color(0x66FFFFFF) else androidx.compose.ui.graphics.Color(0x661F251F)),
                    ) {
                        Text(if (session.isPaused) "继续" else "暂停", fontSize = 15.sp)
                    }
                    Button(
                        onClick = { vm.endFocus() },
                        modifier = Modifier.height(46.dp).widthIn(min = 108.dp),
                        shape = CircleShape,
                        colors = ButtonDefaults.buttonColors(containerColor = accent, contentColor = onAccent),
                    ) {
                        Text("结束", fontSize = 15.sp)
                    }
                }
            }

            Spacer(Modifier.weight(1f))

            // 底部：背景选择 + 提示
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FOCUS_BGS.forEach { b ->
                    Box(
                        Modifier
                            .size(26.dp)
                            .clip(CircleShape)
                            .background(androidx.compose.ui.graphics.Color(b.mid))
                            .then(
                                if (bgKey == b.key) Modifier.border(2.dp, accent, CircleShape) else Modifier
                            )
                            .clickable { bgKey = b.key },
                    )
                }
            }
            Spacer(Modifier.height(12.dp))
            // 音乐：开关 + 曲目
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Surface(
                    shape = RoundedCornerShape(50),
                    color = if (vm.musicOn) accent else (if (isDarkBg) androidx.compose.ui.graphics.Color(0xFF3A423B) else androidx.compose.ui.graphics.Color(0xFFF3F2EE)),
                    modifier = Modifier.clickable { vm.toggleFocusMusic() },
                ) {
                    Text(
                        if (vm.musicOn) "♫ 音乐 开" else "♫ 音乐 关",
                        fontSize = 13.sp,
                        color = if (vm.musicOn) onAccent else inkSoft,
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp),
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FocusMusicPlayer.TRACKS.forEach { k ->
                            val on = vm.musicOn && vm.musicKind == k.key
                            Surface(
                                shape = RoundedCornerShape(50),
                                color = if (on) accent else (if (isDarkBg) androidx.compose.ui.graphics.Color(0xFF3A423B) else androidx.compose.ui.graphics.Color(0xFFF3F2EE)),
                                modifier = Modifier.clickable { vm.chooseMusicKind(k.key) },
                            ) {
                                Text(
                                    k.label,
                                    fontSize = 12.sp,
                                    color = if (on) onAccent else inkSoft,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                )
                            }
                    }
                }
            }
            Spacer(Modifier.height(10.dp))
            Text(
                "切后台、锁屏都不会丢时间；暂停期间不算学习",
                fontSize = 13.sp,
                color = inkSoft,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(bottom = 16.dp),
            )
        }
    }

    // 结束结算
    vm.focusSummary?.let { sum ->
        AlertDialog(
            onDismissRequest = { vm.dismissSummary() },
            title = {
                Text(if (sum.tooShort) "时间太短，没记进去" else "这次学了 ${sum.minutes} 分钟")
            },
            text = {
                Column {
                    if (sum.tooShort) {
                        Text("不到 1 分钟的不计入今天，重新开始就行。", fontSize = 13.sp)
                    } else if (sum.taskContent != null) {
                        Text("「${sum.taskContent}」", fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Spacer(Modifier.height(8.dp))
                        Text(
                            "要把这一项标记为完成吗？实际用时会先填成 ${sum.hours} 小时，之后还能改。",
                            fontSize = 13.sp,
                        )
                    } else {
                        Text("自由自习记好了。", fontSize = 13.sp)
                    }
                    if (!sum.tooShort) {
                        Spacer(Modifier.height(12.dp))
                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        Spacer(Modifier.height(10.dp))
                        SummaryRow("今天累计", "${sum.todayMinutes} 分钟")
                        if (sum.todayTotal > 0) {
                            SummaryRow("今天完成", "${sum.todayDone} / ${sum.todayTotal} 项")
                        }
                        if (sum.streak > 0) {
                            SummaryRow("连续学习", "${sum.streak} 天")
                        }
                    }
                }
            },
            confirmButton = {
                if (sum.taskContent != null && !sum.tooShort) {
                    Button(onClick = { vm.completeFromSummary(sum.hours) }) { Text("标记完成") }
                } else {
                    Button(onClick = { vm.dismissSummary() }) { Text("好") }
                }
            },
            dismissButton = {
                if (sum.taskContent != null && !sum.tooShort) {
                    TextButton(onClick = { vm.dismissSummary() }) { Text("先不标记") }
                }
            },
        )
    }
}

@Composable
private fun SummaryRow(label: String, value: String) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            label,
            fontSize = 13.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.weight(1f),
        )
        Text(
            value,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@Composable
private fun PomodoroPicker(
    current: Int,
    onPick: (Int) -> Unit,
    inkSoft: androidx.compose.ui.graphics.Color,
    accent: androidx.compose.ui.graphics.Color,
    onAccent: androidx.compose.ui.graphics.Color,
    isDarkBg: Boolean,
) {
    // 选中/未选中都按背景固定配色，避免跟主题走出现白底白字
    val chipColors = androidx.compose.material3.FilterChipDefaults.filterChipColors(
        containerColor = if (isDarkBg) androidx.compose.ui.graphics.Color(0xFF3A423B) else androidx.compose.ui.graphics.Color(0xFFF3F2EE),
        labelColor = inkSoft,
        selectedContainerColor = accent,
        selectedLabelColor = onAccent,
    )
    val chipBorder = androidx.compose.foundation.BorderStroke(
        1.dp,
        if (isDarkBg) androidx.compose.ui.graphics.Color(0x66FFFFFF) else androidx.compose.ui.graphics.Color(0x661F251F),
    )
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        FilterChip(
            selected = current > 0,
            onClick = { onPick(if (current > 0) 0 else 25) },
            label = { Text(if (current > 0) "番茄钟 开" else "番茄钟 关") },
            colors = chipColors,
            border = chipBorder,
        )
        if (current > 0) {
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(25, 45, 60).forEach { m ->
                    FilterChip(
                        selected = current == m,
                        onClick = { onPick(m) },
                        label = { Text("$m 分") },
                        colors = chipColors,
                        border = chipBorder,
                    )
                }
            }
        }
    }
}