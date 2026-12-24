package com.zhy.studycoach.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zhy.studycoach.data.Store
import com.zhy.studycoach.data.Task
import com.zhy.studycoach.ui.theme.Paper

/**
 * 今天首页。
 *
 * 设计要点（docs/design-system.md）：
 *   - 头部精简：只有「今天」+ 日期 + 连续天数，不堆信息
 *   - 突出「下一项」：暖色 CTA，一眼知道该做什么
 *   - 任务按计划分组、用紧凑列表行（不是大卡片），一屏能看到 6-8 项
 *   - 「今天投入」数字区是唯一的白卡片
 *   - 自由自习入口放在列表末尾，不抢主流程
 *   - 卷卷以立体猫头鹰悬浮在右下角（由外层 App 负责，这里只留出底部空间）
 */
@Composable
fun TodayScreen(
    vm: AppVm,
    onStartFocus: (Task?, String) -> Unit = { _, _ -> },
    onOpenFocusFree: () -> Unit = {},
    onOpenPlan: (com.zhy.studycoach.data.PlanRecord) -> Unit = {},
    onOpenChat: () -> Unit = {},
) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version
    val today = Store.today()

    data class Group(val planId: String, val title: String, val tasks: List<Task>, val marks: Map<String, String>)

    // 用 remember(bump) 包一层：activePlans 是派生的 getter，
    // Compose 不会主动观察它——不包的话云端同步后界面还停在空状态。
    val groups = remember(bump) {
        vm.activePlans.mapNotNull { p ->
            val ts = vm.store.tasksOn(p, today)
            if (ts.isEmpty()) null else Group(p.id, p.title, ts, vm.store.marks(p.id))
        }
    }

    val allTasks = groups.flatMap { g -> g.tasks.map { g to it } }
    val total = allTasks.size
    val done = allTasks.count { (g, t) -> g.marks["$today#${t.index}"] == "done" }
    val remaining = total - done

    // 今日计划时长（全部任务预计之和）
    val targetMinutes = (allTasks.sumOf { (_, t) -> t.hours } * 60).toInt()
    // 今日实际投入（统一口径：任务实耗 + 自由自习）
    val actualMinutes = remember(bump, total) { vm.todayMinutes() }

    // 下一项：优先「学」，其次最短
    val nextTask = allTasks
        .filter { (g, t) -> g.marks["$today#${t.index}"] != "done" }
        .sortedWith(
            compareBy(
                { (_, t) -> when (t.priority) { "high" -> 0; "normal" -> 1; else -> 2 } },
                { (_, t) -> t.hours },
            )
        )
        .firstOrNull()

    val budgetHours = vm.store.getSetting("daily_budget", "3").toDoubleOrNull() ?: 3.0
    val overBudget = targetMinutes > budgetHours * 60 + 1

    // 正在改实际用时的任务：Pair(planId, task)
    var editing by remember { mutableStateOf<Pair<String, Task>?>(null) }

    LaunchedEffect(Unit) {
        while (true) {
            val sec = vm.store.getSetting("nudge_interval_seconds", "").toLongOrNull() ?: 60L
            kotlinx.coroutines.delay(sec * 1000)
            vm.checkNudge()
        }
    }

    if (vm.activePlans.isEmpty()) {
        EmptyBlock(
            title = "还没有计划",
            desc = "去「计划」页新建一份，AI 会按你的课程大纲排出每天做什么。",
        )
        return
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(0.dp),
        // 底部留 200dp：卷卷（猫头鹰 64 + 气泡展开约 120）在右下角，
        // 列表滚到底时最后一行任务和自由自习入口都不会被压住
        contentPadding = PaddingValues(top = 4.dp, bottom = 200.dp),
    ) {
        /* ---------- 头部：标题 + 日期 + 连续天数 ---------- */
        item {
            Row(
                Modifier.fillMaxWidth().padding(vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text(
                        "今天",
                        fontSize = 26.sp,
                        fontWeight = FontWeight.SemiBold,
                        letterSpacing = (-0.5).sp,
                    )
                    Text(
                        formatTodayLabel(today),
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Medium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 2.dp),
                    )
                }
                val streak = vm.store.streak(vm.activePlans.firstOrNull() ?: vm.plans.first()).current
                if (streak > 0) {
                    Surface(
                        shape = RoundedCornerShape(6.dp),
                        color = MaterialTheme.colorScheme.primaryContainer,
                    ) {
                        Text(
                            "已学 $streak 天",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            color = MaterialTheme.colorScheme.onPrimaryContainer,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                        )
                    }
                }
            }
        }

        /* ---------- 今天投入（唯一的白卡片） ---------- */
        item {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
            ) {
                Column(Modifier.padding(16.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
                        Column(Modifier.weight(1f)) {
                            Text(
                                "今天投入",
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Text(
                                minutesText(actualMinutes),
                                fontSize = 28.sp,
                                fontWeight = FontWeight.SemiBold,
                                letterSpacing = (-0.5).sp,
                                modifier = Modifier.padding(top = 2.dp),
                            )
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            Text(
                                "计划",
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Text(
                                minutesText(targetMinutes),
                                fontSize = 16.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }

                    Spacer(Modifier.height(12.dp))
                    LinearProgressIndicator(
                        progress = { if (targetMinutes <= 0) 0f else (actualMinutes.toFloat() / targetMinutes).coerceIn(0f, 1f) },
                        modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(999.dp)),
                        color = MaterialTheme.colorScheme.primary,
                        trackColor = MaterialTheme.colorScheme.primaryContainer,
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        if (total == 0) "今天没有安排"
                        else if (remaining == 0) "全部做完了 · $total 项"
                        else "做完 $done / $total 项 · 剩 $remaining 项",
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )

                    if (overBudget) {
                        Spacer(Modifier.height(10.dp))
                        Text(
                            "今天排的比每天预算多（设的 ${budgetHours.toInt()} 小时）",
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.onTertiaryContainer,
                        )
                    }
                }
            }
        }

        /* ---------- 下一项（暖色 CTA） ---------- */
        nextTask?.let { (g, t) ->
            item {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(top = 12.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(MaterialTheme.colorScheme.tertiaryContainer)
                        .clickable { onStartFocus(t, g.title) }
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        Modifier.size(34.dp).clip(CircleShape)
                            .background(MaterialTheme.colorScheme.tertiary),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text("▶", fontSize = 12.sp, color = Color.White)
                    }
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            "开始下一项",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.onTertiaryContainer,
                        )
                        Text(
                            t.content,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(top = 2.dp),
                        )
                    }
                    Spacer(Modifier.width(8.dp))
                    Text(
                        minutesText((t.hours * 60).toInt()),
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onTertiaryContainer.copy(alpha = 0.75f),
                    )
                }
            }
        }

        /* ---------- 任务：按计划分组，紧凑列表 ---------- */
        if (groups.isEmpty()) {
            item {
                Text(
                    "今天没有安排。可以去「计划」页看看，或者直接开始自由自习。",
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 20.dp),
                )
            }
        } else {
            groups.forEach { g ->
                val gDone = g.tasks.count { g.marks["$today#${it.index}"] == "done" }
                item(key = "h-${g.planId}") {
                    Row(
                        Modifier.fillMaxWidth().padding(top = 20.dp, bottom = 4.dp),
                        verticalAlignment = Alignment.Bottom,
                    ) {
                        Text(
                            g.title,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.weight(1f),
                        )
                        Text(
                            "$gDone / ${g.tasks.size}",
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }

                items(g.tasks.size, key = { i -> "${g.planId}#${g.tasks[i].index}" }) { idx ->
                    val task = g.tasks[idx]
                    TaskRow(
                        task = task,
                        checked = g.marks["$today#${task.index}"] == "done",
                        actualHours = vm.store.actualHoursMap(g.planId)["$today#${task.index}"],
                        divider = idx < g.tasks.size - 1,
                        onToggle = { on ->
                            val actual = vm.store.actualHoursMap(g.planId)["$today#${task.index}"]
                            vm.checkout(g.planId, today, task.index, actual ?: task.hours, on)
                        },
                        onStartFocus = { onStartFocus(task, g.title) },
                        onEditHours = { editing = Pair(g.planId, task) },
                    )
                }
            }
        }

        /* ---------- 自由自习入口（不抢主流程） ---------- */
        item {
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(top = 20.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .clickable { onOpenFocusFree() }
                    .padding(vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    "自由自习",
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.primary,
                    fontWeight = FontWeight.Medium,
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    "不计任务，直接开始计时",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }

    // 改实际用时：只改这条打卡的时长，不影响任务预计时长
    editing?.let { (planId, task) ->
        val current = vm.store.actualHoursMap(planId)["$today#${task.index}"]
        EditHoursDialog(
            taskContent = task.content,
            initial = current ?: task.hours,
            onDismiss = { editing = null },
            onConfirm = { h ->
                vm.checkout(planId, today, task.index, h, true)
                editing = null
            },
        )
    }
}

/* ---------------- 任务行 ---------------- */

@Composable
private fun TaskRow(
    task: Task,
    checked: Boolean,
    actualHours: Double?,
    divider: Boolean,
    onToggle: (Boolean) -> Unit,
    onStartFocus: () -> Unit,
    onEditHours: () -> Unit,
) {
    Column {
        Row(
            Modifier.fillMaxWidth().padding(vertical = 11.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .size(22.dp)
                    .clip(RoundedCornerShape(6.dp))
                    .border(
                        1.6.dp,
                        if (checked) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f),
                        RoundedCornerShape(6.dp),
                    )
                    .background(if (checked) MaterialTheme.colorScheme.primary else Color.Transparent)
                    .clickable { onToggle(!checked) },
                contentAlignment = Alignment.Center,
            ) {
                if (checked) Text("✓", fontSize = 13.sp, color = Color.White, fontWeight = FontWeight.Bold)
            }

            Spacer(Modifier.width(12.dp))

            Column(
                Modifier.weight(1f).clickable {
                    if (checked) onEditHours() else onStartFocus()
                },
            ) {
                Text(
                    task.content,
                    fontSize = 14.sp,
                    fontWeight = if (checked) FontWeight.Normal else FontWeight.Medium,
                    color = if (checked) MaterialTheme.colorScheme.onSurfaceVariant
                    else MaterialTheme.colorScheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    buildString {
                        when {
                            actualHours != null && actualHours > 0 -> append("已完成 · 实际 ${fmtHours(actualHours)} 小时")
                            checked -> append("已完成")
                            else -> append("约 ${fmtHours(task.hours)} 小时")
                        }
                        append(" · ")
                        append(
                            when (task.priority) {
                                "high" -> "重要"
                                "low" -> "次要"
                                else -> "普通"
                            }
                        )
                    },
                    fontSize = 12.sp,
                    color = if (!checked && task.priority == "high")
                        MaterialTheme.colorScheme.onTertiaryContainer
                    else MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }

            IconButton(
                onClick = onStartFocus,
                modifier = Modifier.size(40.dp),
            ) {
                Text(
                    "▶",
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.primary,
                )
            }
        }
        if (divider) {
            HorizontalDivider(thickness = 1.dp, color = MaterialTheme.colorScheme.outlineVariant)
        }
    }
}

/* ---------------- 改实际用时 ---------------- */

@Composable
private fun EditHoursDialog(
    taskContent: String,
    initial: Double,
    onDismiss: () -> Unit,
    onConfirm: (Double) -> Unit,
) {
    var text by remember { mutableStateOf(fmtHours(initial)) }
    val parsed = text.toDoubleOrNull()
    val valid = parsed != null && parsed >= 0.1 && parsed <= 12

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("实际用了多久", fontSize = 16.sp) },
        text = {
            Column {
                Text(taskContent, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = text,
                    onValueChange = { text = it },
                    label = { Text("小时") },
                    singleLine = true,
                    isError = text.isNotEmpty() && !valid,
                    supportingText = {
                        if (text.isNotEmpty() && !valid) {
                            Text("填 0.1 到 12 之间", fontSize = 11.sp)
                        } else {
                            Text("只影响统计，不改任务的预计时长", fontSize = 11.sp)
                        }
                    },
                )
            }
        },
        confirmButton = {
            Button(onClick = { parsed?.let(onConfirm) }, enabled = valid) { Text("保存") }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("取消") }
        },
    )
}

/* ---------------- 小工具 ---------------- */

private fun fmtHours(h: Double): String =
    if (h == h.toInt().toDouble()) "${h.toInt()}" else String.format("%.1f", h)

/** 2026-12-23 → 12 月 23 日 周三 */
internal fun formatTodayLabel(iso: String): String {
    val parts = iso.split("-")
    if (parts.size != 3) return iso
    val y = parts[0].toIntOrNull() ?: return iso
    val m = parts[1].toIntOrNull() ?: return iso
    val d = parts[2].toIntOrNull() ?: return iso
    val wd = runCatching {
        java.time.LocalDate.of(y, m, d).dayOfWeek.value
    }.getOrNull()
    val cn = when (wd) {
        1 -> "周一"; 2 -> "周二"; 3 -> "周三"; 4 -> "周四"
        5 -> "周五"; 6 -> "周六"; 7 -> "周日"; else -> ""
    }
    return "$m 月 $d 日 $cn"
}

internal fun minutesText(minutes: Int): String = when {
    minutes <= 0 -> "0 分钟"
    minutes < 60 -> "$minutes 分钟"
    minutes % 60 == 0 -> "${minutes / 60} 小时"
    else -> "${minutes / 60} 小时 ${minutes % 60} 分"
}

/** 连续打卡徽章（其它页面在引用） */
@Composable
internal fun StreakBadge(days: Int) {
    val hot = days >= 3
    Box(
        Modifier
            .clip(RoundedCornerShape(6.dp))
            .background(
                if (hot) MaterialTheme.colorScheme.primaryContainer
                else MaterialTheme.colorScheme.surfaceVariant,
            )
            .padding(horizontal = 8.dp, vertical = 3.dp),
    ) {
        Text(
            "连续 $days 天",
            fontSize = 12.sp,
            fontWeight = if (hot) FontWeight.SemiBold else FontWeight.Normal,
            color = if (hot) MaterialTheme.colorScheme.onPrimaryContainer
            else MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/** 今日投入块（兼容旧调用） */
@Composable
internal fun EffortBlock(
    minutes: Int,
    targetMinutes: Int,
    compare: String?,
    weekCompare: String?,
) {
    Card(
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
    ) {
        Column(Modifier.padding(14.dp)) {
            Row(verticalAlignment = Alignment.Bottom) {
                Text("今天投入", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.width(8.dp))
                Text(minutesText(minutes), fontSize = 22.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.weight(1f))
                Text("计划 ${minutesText(targetMinutes)}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (!compare.isNullOrBlank() || !weekCompare.isNullOrBlank()) {
                Spacer(Modifier.height(6.dp))
                Text(
                    listOfNotNull(compare, weekCompare).filter { it.isNotBlank() }.joinToString(" · "),
                    fontSize = 11.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

/** 卷卷刚说的话（打卡后弹出，点一下收掉） */
@Composable
internal fun PetSayCard(line: String, poke: Int, onDismiss: () -> Unit) {
    val isNudge = line.startsWith("快一小时") ||
        line.startsWith("今天还没开始") ||
        line.startsWith("这个点了")
    val stayMs = if (isNudge) 20_000L else 6_000L

    LaunchedEffect(poke, line) {
        kotlinx.coroutines.delay(stayMs)
        onDismiss()
    }

    Card(
        Modifier.fillMaxWidth().clickable { onDismiss() },
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                "卷卷",
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.primary,
            )
            Spacer(Modifier.width(10.dp))
            Text(
                line,
                fontSize = 13.sp,
                lineHeight = 19.sp,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

/** 空状态块：标题 + 说明 + 可选按钮 */
@Composable
fun EmptyBlock(
    title: String,
    desc: String,
    action: (@Composable () -> Unit)? = null,
) {
    Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(title, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
            Spacer(Modifier.height(6.dp))
            Text(
                desc,
                fontSize = 13.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                lineHeight = 20.sp,
            )
            if (action != null) {
                Spacer(Modifier.height(16.dp))
                action()
            }
        }
    }
}