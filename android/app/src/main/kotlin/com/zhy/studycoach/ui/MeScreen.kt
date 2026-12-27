package com.zhy.studycoach.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.foundation.layout.width
import androidx.compose.ui.unit.sp
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp

/**
 * 「我的」页。
 *
 * 数据来自：
 *  - 昵称 / 头像 / 学习号 → 云端 /api/me/profile
 *  - 计划份数 → 本地数据库（离线也能显示）
 *
 * 加载失败不阻塞：头像和各个入口照常显示，只是学习号那一行给个提示。
 */
@Composable
fun MeScreen(
    vm: AppVm,
    onOpenPet: () -> Unit = {},
    onOpenQr: () -> Unit = {},
    onOpenScan: () -> Unit = {},
    onOpenBuddies: () -> Unit = {},
    onOpenProfile: () -> Unit = {},
    onOpenStats: () -> Unit = {},
    onOpenSettings: () -> Unit = {},
    scrollState: androidx.compose.foundation.ScrollState = rememberScrollState(),
) {
    LaunchedEffect(Unit) { vm.loadProfile() }

    var confirmLogout by remember { mutableStateOf(false) }

    val profile = vm.profile
    val name = profile?.displayName?.takeIf { it.isNotBlank() }
        ?: vm.nickname.ifBlank { "同学" }

    Column(
        Modifier.fillMaxSize().verticalScroll(scrollState).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        // ---------- 顶部：头像 + 名字 + 学习号 ----------
        Row(verticalAlignment = Alignment.CenterVertically) {
            Avatar(name = name, avatar = profile?.avatar ?: "", size = 72.dp)

            Spacer(Modifier.size(14.dp))

            Column(Modifier.weight(1f)) {
                Text(
                    name,
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold,
                )
                Spacer(Modifier.height(4.dp))

                when {
                    vm.profileLoading -> Row(verticalAlignment = Alignment.CenterVertically) {
                        CircularProgressIndicator(Modifier.size(12.dp), strokeWidth = 1.5.dp)
                        Spacer(Modifier.size(6.dp))
                        Text("正在读取学习号…", style = MaterialTheme.typography.bodySmall)
                    }

                    profile?.code?.isNotBlank() == true -> Text(
                        "学习号 ${profile.code}",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )

                    vm.profileError != null -> Column {
                        Text(
                            "学习号读取失败",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.error,
                        )
                        Text(
                            vm.profileError ?: "",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.error,
                        )
                        TextButton(
                            onClick = { vm.loadProfile(force = true) },
                            contentPadding = androidx.compose.foundation.layout.PaddingValues(0.dp),
                        ) { Text("重试") }
                    }

                    else -> Text(
                        "学习号未获取",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }

        // ---------- 个人中心统计 ----------
        //
        // 真实数据来自 /api/me/stats：累计时长、任务完成、连续天数、
        // 最近 8 周学习日历。拉不到时用本地数据兜底。
        ProfileStatsBlock(vm)

        // ---------- 入口列表 ----------
        Card(Modifier.fillMaxWidth()) {
            Column {
                MeRow("卷卷", tail = "看看它", onClick = onOpenPet)
                HorizontalDivider()
                MeRow("编辑资料", onClick = onOpenProfile)
                HorizontalDivider()
                MeRow(
                    "学习数据",
                    tail = "${vm.plans.size} 份计划",
                    onClick = onOpenStats,
                )
                HorizontalDivider()
                MeRow("我的二维码", tail = if (profile?.code.isNullOrBlank()) null else profile.code, onClick = onOpenQr)
                HorizontalDivider()
                MeRow("扫一扫加搭子", onClick = onOpenScan)
                HorizontalDivider()
                MeRow("设置", onClick = onOpenSettings)
            }
        }

        // ---------- 退出登录 ----------
        Card(Modifier.fillMaxWidth()) {
            Box(
                Modifier
                    .fillMaxWidth()
                    .clickable { confirmLogout = true }
                    .padding(16.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    "退出登录",
                    color = MaterialTheme.colorScheme.error,
                    fontWeight = FontWeight.Medium,
                )
            }
        }
    }

    if (confirmLogout) {
        AlertDialog(
            onDismissRequest = { confirmLogout = false },
            title = { Text("退出登录") },
            text = { Text("退出后需要重新登录才能生成新计划。已经存好的计划和打卡记录不会被删除。") },
            confirmButton = {
                TextButton(onClick = {
                    confirmLogout = false
                    vm.logout()
                }) { Text("退出", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = {
                TextButton(onClick = { confirmLogout = false }) { Text("取消") }
            },
        )
    }
}

/** 「我的」页里的一行入口 */
@Composable
private fun MeRow(
    label: String,
    tail: String? = null,
    onClick: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 15.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))

        if (tail != null) {
            Text(
                tail,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.size(6.dp))
        }

        Icon(
            Icons.AutoMirrored.Filled.KeyboardArrowRight,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(20.dp),
        )
    }
}
/* ================= 个人中心统计 ================= */

/**
 * 统计块：累计学习时长、任务完成、连续学习天数、最近 8 周学习日历。
 *
 * 优先用云端 /api/me/stats（真实数据）；拿不到就用本地兜底（不显示错误）。
 */
@Composable
private fun ProfileStatsBlock(vm: AppVm) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version
    LaunchedEffect(Unit) { vm.loadProfileStats() }

    val stats = vm.profileStats
    val totals = stats?.optJSONObject("learning")
    val tasks = stats?.optJSONObject("tasks")
    val streak = stats?.optInt("streak") ?: 0
    val totalHours = totals?.optDouble("hours") ?: 0.0
    val totalMinutes = totals?.optInt("minutes") ?: 0
    val activeDays = totals?.optInt("activeDays") ?: 0
    val done = tasks?.optInt("done") ?: 0
    val total = tasks?.optInt("total") ?: 0
    val percent = tasks?.optInt("percent") ?: 0
    val todayDone = tasks?.optInt("todayDone") ?: 0
    val todayTotal = tasks?.optInt("todayTotal") ?: 0
    val weeks = stats?.optJSONArray("weeks")

    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(14.dp),
    ) {
        Column(Modifier.fillMaxWidth().padding(14.dp)) {
            // 四格数字
            Row(Modifier.fillMaxWidth()) {
                StatCell(
                    Modifier.weight(1f),
                    value = if (totalHours >= 1) "%.1f".format(totalHours) else "${totalMinutes}",
                    unit = if (totalHours >= 1) "小时" else "分钟",
                    label = "累计学习",
                )
                StatCell(Modifier.weight(1f), value = "$done/$total", unit = "项", label = "完成任务")
                StatCell(Modifier.weight(1f), value = "$streak", unit = "天", label = "连续学习")
                StatCell(Modifier.weight(1f), value = "$activeDays", unit = "天", label = "有学习")
            }

            if (todayTotal > 0) {
                HorizontalDivider(Modifier.padding(vertical = 10.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        "今天",
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.width(34.dp),
                    )
                    LinearProgressIndicator(
                        progress = { if (todayTotal == 0) 0f else todayDone.toFloat() / todayTotal },
                        modifier = Modifier.weight(1f).height(6.dp).clip(RoundedCornerShape(999.dp)),
                        color = MaterialTheme.colorScheme.primary,
                        trackColor = MaterialTheme.colorScheme.primaryContainer,
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        "$todayDone / $todayTotal",
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            // 最近 8 周学习日历
            if (weeks != null && weeks.length() > 0) {
                HorizontalDivider(Modifier.padding(vertical = 10.dp))
                Text(
                    "最近 8 周",
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(6.dp))

                // 按周分列：每列 7 天
                val list = (0 until weeks.length()).mapNotNull { i ->
                    weeks.optJSONObject(i)?.let { it.optString("date") to it.optInt("minutes") }
                }
                val cols = list.chunked(7)
                Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                    cols.forEach { week ->
                        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            week.forEach { (_, m) ->
                                Box(
                                    Modifier
                                        .size(14.dp)
                                        .clip(RoundedCornerShape(3.dp))
                                        .background(calendarColor(m)),
                                )
                            }
                        }
                    }
                }
                Spacer(Modifier.height(4.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("少", fontSize = 10.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.width(4.dp))
                    listOf(0, 15, 60, 120, 240).forEach { m ->
                        Box(Modifier.size(10.dp).clip(RoundedCornerShape(2.dp)).background(calendarColor(m)))
                        Spacer(Modifier.width(3.dp))
                    }
                    Text("多", fontSize = 10.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

@Composable
private fun StatCell(modifier: Modifier, value: String, unit: String, label: String) {
    Column(modifier, horizontalAlignment = Alignment.CenterHorizontally) {
        // 标签在上、数值在下：一眼能读懂「累计学习 16.8 小时」
        Text(
            label,
            fontSize = 12.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Row(verticalAlignment = Alignment.Bottom) {
            Text(
                value,
                fontSize = 19.sp,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.padding(top = 2.dp),
            )
            if (unit.isNotBlank()) {
                Text(
                    " ",
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(bottom = 2.dp),
                )
            }
        }
    }
}

/** 学习日历格子颜色：分钟数越多越深（用低饱和绿） */
@Composable
private fun calendarColor(minutes: Int): androidx.compose.ui.graphics.Color {
    val scheme = MaterialTheme.colorScheme
    return when {
        // 空白日也给一点可见度，让整个网格连成一片，而不是散点
        minutes <= 0 -> scheme.outlineVariant.copy(alpha = 0.55f)
        minutes < 15 -> scheme.primary.copy(alpha = 0.25f)
        minutes < 60 -> scheme.primary.copy(alpha = 0.45f)
        minutes < 120 -> scheme.primary.copy(alpha = 0.7f)
        else -> scheme.primary
    }
}