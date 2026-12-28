package com.zhy.studycoach.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp
import com.zhy.studycoach.R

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
        // ---------- 右上角：扫一扫（小图标） ----------
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            Box(
                Modifier
                    .size(36.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .clickable { onOpenScan() },
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    painter = painterResource(R.drawable.ic_scan),
                    contentDescription = "扫一扫",
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(22.dp),
                )
            }
        }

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

                    profile?.code?.isNotBlank() == true -> Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            "学习号 ${profile.code}",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Spacer(Modifier.width(6.dp))
                        Box(
                            Modifier
                                .size(28.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .clickable { onOpenQr() },
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                painter = painterResource(R.drawable.ic_qr),
                                contentDescription = "我的二维码",
                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.size(17.dp),
                            )
                        }
                    }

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

                // 按周分列：每列 7 天（周日在上、周六在下），顶部标月份、左侧标星期
                val list = (0 until weeks.length()).mapNotNull { i ->
                    weeks.optJSONObject(i)?.let { it.optString("date") to it.optInt("minutes") }
                }
                val cols = list.chunked(7)
                var picked by remember { mutableStateOf<Pair<String, Int>?>(null) }
                val cell = 17.dp
                val gap = 3.dp
                val colW = 17.dp
                val dim = MaterialTheme.colorScheme.onSurfaceVariant

                // 顶部月份标注：某列周日跨月时才显示
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Spacer(Modifier.width(14.dp))
                    Spacer(Modifier.width(2.dp))
                    cols.forEachIndexed { ci, week ->
                        val first = week.firstOrNull()?.first
                        val prev = cols.getOrNull(ci - 1)?.firstOrNull()?.first
                        Box(Modifier.width(colW).height(14.dp), contentAlignment = Alignment.Center) {
                            if (first != null && (ci == 0 || monthOfIso(first) != monthOfIso(prev ?: first))) {
                                Text(
                                    "${monthOfIso(first)}月",
                                    fontSize = 8.sp,
                                    color = dim,
                                    maxLines = 1,
                                    softWrap = false,
                                )
                            }
                        }
                        if (ci < cols.size - 1) Spacer(Modifier.width(gap))
                    }
                }
                Spacer(Modifier.height(2.dp))

                Row {
                    // 左侧星期：日 一 二 三 四 五 六
                    Column(verticalArrangement = Arrangement.spacedBy(gap)) {
                        listOf("日", "一", "二", "三", "四", "五", "六").forEach { wd ->
                            Box(Modifier.width(14.dp).height(cell), contentAlignment = Alignment.Center) {
                                Text(wd, fontSize = 9.sp, color = dim)
                            }
                        }
                    }
                    Spacer(Modifier.width(2.dp))
                    cols.forEachIndexed { ci, week ->
                        Column(verticalArrangement = Arrangement.spacedBy(gap)) {
                            week.forEach { (date, m) ->
                                val selected = picked?.first == date
                                Box(
                                    Modifier
                                        .size(cell)
                                        .clip(RoundedCornerShape(3.dp))
                                        .background(calendarColor(m))
                                        .then(
                                            if (selected) Modifier.border(
                                                1.5.dp,
                                                MaterialTheme.colorScheme.primary,
                                                RoundedCornerShape(3.dp),
                                            ) else Modifier
                                        )
                                        .clickable { picked = date to m },
                                )
                            }
                        }
                        if (ci < cols.size - 1) Spacer(Modifier.width(gap))
                    }
                }
                Spacer(Modifier.height(6.dp))

                // 点格子看当天时长；没点时给个提示
                val sel = picked
                Text(
                    if (sel != null) {
                        val day = prettyDate(sel.first)
                        val wd = weekdayCn(sel.first)
                        if (sel.second <= 0) "$day $wd · 没有学习"
                        else "$day $wd · 学了 ${sel.second} 分钟"
                    } else {
                        "点一下格子，看当天学了多久"
                    },
                    fontSize = 12.sp,
                    color = if (sel != null) MaterialTheme.colorScheme.onSurface else dim,
                )
                Spacer(Modifier.height(6.dp))

                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("少", fontSize = 10.sp, color = dim)
                    Spacer(Modifier.width(4.dp))
                    listOf(0, 15, 60, 120, 240).forEach { m ->
                        Box(Modifier.size(10.dp).clip(RoundedCornerShape(2.dp)).background(calendarColor(m)))
                        Spacer(Modifier.width(3.dp))
                    }
                    Text("多", fontSize = 10.sp, color = dim)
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

private fun monthOfIso(iso: String): Int =
    runCatching { java.time.LocalDate.parse(iso).monthValue }.getOrDefault(0)

private fun prettyDate(iso: String): String =
    runCatching {
        val d = java.time.LocalDate.parse(iso)
        "${d.monthValue} 月 ${d.dayOfMonth} 日"
    }.getOrDefault(iso)

private fun weekdayCn(iso: String): String =
    runCatching {
        when (java.time.LocalDate.parse(iso).dayOfWeek) {
            java.time.DayOfWeek.MONDAY -> "周一"
            java.time.DayOfWeek.TUESDAY -> "周二"
            java.time.DayOfWeek.WEDNESDAY -> "周三"
            java.time.DayOfWeek.THURSDAY -> "周四"
            java.time.DayOfWeek.FRIDAY -> "周五"
            java.time.DayOfWeek.SATURDAY -> "周六"
            else -> "周日"
        }
    }.getOrDefault("")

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