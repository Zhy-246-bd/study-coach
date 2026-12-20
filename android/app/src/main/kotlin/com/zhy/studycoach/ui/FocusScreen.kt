package com.zhy.studycoach.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zhy.studycoach.data.FocusSessionMath
import com.zhy.studycoach.data.Store
import com.zhy.studycoach.data.Task

/**
 * 专注自习页。
 *
 * 三种模式：自由 / 任务专注 / 番茄钟。
 * 计时口径：净学习 = (now - started) - pausedMs，由 Store 统一算，
 * 暂停中的时间不计入，首页和统计页读的是同一个数字。
 *
 * 浅色背景上用深色文字 + 半透明深色卡片，保证对比度。
 */
@Composable
fun FocusScreen(
    vm: AppVm,
    onExit: () -> Unit,
) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version
    val session = vm.focus
    val task = vm.focusTask

    // 每秒推进（vm 里有 ticker，这里只要读 clock 就会重组）
    val now = vm.clock
    val elapsedMs = session?.elapsedMs(now) ?: 0L
    val mm = (elapsedMs / 60000).toInt()
    val ss = ((elapsedMs / 1000) % 60).toInt()
    val hh = mm / 60

    // 番茄钟倒计时
    val pomo = session?.pomodoroMin
    val pomoLeft = if (pomo != null) (pomo * 60 - (elapsedMs / 1000).toInt()).coerceAtLeast(0) else null

    Box(
        modifier = Modifier
            .fillMaxSize()
            // 暖纸色到陶土橙的柔和渐变，浅色系
            .background(
                Brush.verticalGradient(
                    listOf(
                        Color(0xFFF7EFE4),
                        Color(0xFFEFDFCC),
                        Color(0xFFE5CDB5),
                    )
                )
            )
            .windowInsetsPadding(WindowInsets.safeDrawing),
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            // ---------- 顶部 ----------
            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = String.format("%02d:%02d", (now / 3600000 % 24).toInt(), (now / 60000 % 60).toInt()),
                    fontSize = 30.sp,
                    fontWeight = FontWeight.Light,
                    color = Color(0xFF3A3028),
                )
                Spacer(Modifier.weight(1f))
                TextButton(onClick = onExit) {
                    Text("离开", color = Color(0xFF6B5B4B))
                }
            }

            Spacer(Modifier.weight(0.5f))

            // ---------- 任务信息 ----------
            if (task != null) {
                Text(
                    text = vm.focusTaskPlanTitle,
                    fontSize = 12.sp,
                    color = Color(0xFF7A6A58),
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = task.content,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.Medium,
                    color = Color(0xFF3A3028),
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(4.dp))
                if (task.hours > 0) {
                    Text(
                        text = "预计 ${(task.hours * 60).toInt()} 分钟",
                        fontSize = 12.sp,
                        color = Color(0xFF8A7A68),
                    )
                }
                Spacer(Modifier.height(18.dp))
            }

            if (session == null) {
                // ---------- 还没开始 ----------
                Text(
                    text = if (task != null) "专心做这一项" else "坐下来，先把这一段时间给它",
                    fontSize = 16.sp,
                    color = Color(0xFF4A3F35),
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(20.dp))

                if (task == null) {
                    PomodoroPicker(
                        current = vm.pomodoroMin,
                        onPick = { vm.setPomodoro(it) },
                    )
                    Spacer(Modifier.height(18.dp))
                }

                Button(
                    onClick = { vm.startFocus(task, vm.focusTaskPlanTitle) },
                    modifier = Modifier.height(52.dp).widthIn(min = 160.dp),
                    shape = CircleShape,
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFB8501F)),
                ) {
                    Text("开始", fontSize = 17.sp)
                }

                Spacer(Modifier.height(14.dp))
                val todayMin = remember(bump, session) { vm.todayMinutes() }
                Text(
                    text = "今天已学 $todayMin 分钟",
                    fontSize = 12.sp,
                    color = Color(0xFF8A7A68),
                )
            } else {
                // ---------- 计时中 ----------
                Text(
                    text = if (hh > 0) String.format("%d:%02d:%02d", hh, mm % 60, ss)
                    else String.format("%02d:%02d", mm, ss),
                    fontSize = 68.sp,
                    fontWeight = FontWeight.Light,
                    color = if (session.isPaused) Color(0xFF9A8A78) else Color(0xFF2E2620),
                )

                if (session.isPaused) {
                    Spacer(Modifier.height(8.dp))
                    Surface(
                        shape = CircleShape,
                        color = Color(0xFFDDCBBA),
                    ) {
                        Text(
                            "已暂停 · 这段时间不算学习",
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp),
                            fontSize = 12.sp,
                            color = Color(0xFF6B5B4B),
                        )
                    }
                } else if (pomoLeft != null) {
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = if (pomoLeft == 0) "番茄钟到点了 · 这一轮 $pomo 分钟"
                        else "番茄钟还剩 ${pomoLeft / 60}:${String.format("%02d", pomoLeft % 60)}",
                        fontSize = 13.sp,
                        fontWeight = if (pomoLeft == 0) FontWeight.SemiBold else FontWeight.Normal,
                        color = Color(0xFF7A5A3A),
                    )
                }

                // 任务进度条
                if (task != null && task.hours > 0) {
                    Spacer(Modifier.height(10.dp))
                    val pct = ((elapsedMs / (task.hours * 3600000.0)) * 100).coerceIn(0.0, 100.0)
                    LinearProgressIndicator(
                        progress = { (pct / 100).toFloat() },
                        modifier = Modifier.width(200.dp).height(4.dp).clip(CircleShape),
                        color = Color(0xFFB8501F),
                        trackColor = Color(0x33FFFFFF),
                    )
                }

                Spacer(Modifier.height(14.dp))
                val todayMin = remember(bump, session, now / 60000) { vm.todayMinutes() }
                Text("今天已学 $todayMin 分钟", fontSize = 12.sp, color = Color(0xFF8A7A68))

                Spacer(Modifier.height(24.dp))

                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    OutlinedButton(
                        onClick = { if (session.isPaused) vm.resumeFocus() else vm.pauseFocus() },
                        modifier = Modifier.height(48.dp).widthIn(min = 112.dp),
                        shape = CircleShape,
                        colors = ButtonDefaults.outlinedButtonColors(
                            contentColor = Color(0xFF3A3028),
                        ),
                    ) {
                        Text(if (session.isPaused) "继续" else "暂停", fontSize = 15.sp)
                    }
                    Button(
                        onClick = { vm.endFocus() },
                        modifier = Modifier.height(48.dp).widthIn(min = 112.dp),
                        shape = CircleShape,
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFB8501F)),
                    ) {
                        Text("结束", fontSize = 15.sp)
                    }
                }
            }

            Spacer(Modifier.weight(1f))

            // ---------- 底部提示 ----------
            Text(
                text = "切后台、锁屏都不会丢时间；暂停期间不算学习",
                fontSize = 11.sp,
                color = Color(0xFF9A8A78),
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(bottom = 20.dp),
            )
        }
    }

    // ---------- 结束结算 ----------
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
                    if (sum.netMs > 0) {
                        Spacer(Modifier.height(8.dp))
                        Text("净学习 ${sum.netMs / 1000} 秒", fontSize = 12.sp, color = Color(0xFF8A7A68))
                    }
                }
            },
            confirmButton = {
                if (sum.taskContent != null && !sum.tooShort) {
                    Button(onClick = { vm.completeFromSummary(sum.hours) }) {
                        Text("标记完成")
                    }
                } else {
                    Button(onClick = { vm.dismissSummary() }) {
                        Text("好")
                    }
                }
            },
            dismissButton = {
                if (sum.taskContent != null && !sum.tooShort) {
                    TextButton(onClick = { vm.dismissSummary() }) {
                        Text("先不标记")
                    }
                }
            },
        )
    }
}

/** 番茄钟开关 + 时长选择 */
@Composable
private fun PomodoroPicker(current: Int, onPick: (Int) -> Unit) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        FilterChip(
            selected = current > 0,
            onClick = { onPick(if (current > 0) 0 else 25) },
            label = { Text(if (current > 0) "番茄钟 开" else "番茄钟 关") },
        )
        if (current > 0) {
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(25, 45, 60).forEach { m ->
                    FilterChip(
                        selected = current == m,
                        onClick = { onPick(m) },
                        label = { Text("$m 分") },
                    )
                }
            }
        }
    }
}