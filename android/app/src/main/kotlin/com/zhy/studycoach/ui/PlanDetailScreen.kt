package com.zhy.studycoach.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zhy.studycoach.data.DayPlan
import com.zhy.studycoach.data.PlanRecord
import com.zhy.studycoach.data.Store

/**
 * 计划详情：一份计划完整的日程表。
 *
 * 「今天」页只看今天；这里能往前翻往后翻，看整份计划怎么排的。
 * 每天可以展开看任务，能直接勾选打卡（和「今天」页共用同一份记录）。
 */
@Composable
fun PlanDetailScreen(
    vm: AppVm,
    plan: PlanRecord,
) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version

    val days = remember(plan.id, vm.version) { vm.store.days(plan) }
    val marks = remember(plan.id, vm.version) { vm.store.marks(plan.id) }
    val today = Store.today()

    // 打开页面就去问一次"每天学多久"的建议
    LaunchedEffect(plan.id) { vm.loadSuggestion(plan.id) }

    // 默认展开今天所在的那一天
    var expanded by remember(plan.id) {
        mutableStateOf(days.firstOrNull { it.date == today }?.date ?: days.firstOrNull()?.date)
    }

    val allTasks = days.sumOf { it.tasks.size }
    val allDone = days.sumOf { d -> d.tasks.count { marks["${d.date}#${it.index}"] == "done" } }
    val rate = if (allTasks == 0) 0 else allDone * 100 / allTasks

    LazyColumn(
        Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        // ---------- 概览 ----------
        item {
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp)) {
                    Text(
                        plan.title,
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        "${plan.startDate} 起 · ${plan.totalDays} 天",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )

                    Spacer(Modifier.size(12.dp))

                    Row(verticalAlignment = Alignment.Bottom) {
                        Text(
                            "$rate%",
                            style = MaterialTheme.typography.headlineMedium,
                            fontWeight = FontWeight.Bold,
                        )
                        Text(
                            "  整体完成 · $allDone/$allTasks 项",
                            style = MaterialTheme.typography.bodySmall,
                            modifier = Modifier.padding(bottom = 4.dp),
                        )
                    }
                    LinearProgressIndicator(
                        progress = { rate / 100f },
                        modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                    )
                }
            }
        }

        item {
            Text(
                "每天安排（点一天展开）",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(top = 6.dp),
            )
        }

        // ---------- 每天学多久：系统建议 ----------
        item {
            LoadAdviceCard(vm, plan)
        }

        if (days.isEmpty()) {
            item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(20.dp)) {
                        Text("这份计划没有日程数据", fontWeight = FontWeight.Medium)
                        Text(
                            "可能是生成时出错了。删掉重新建一份试试。",
                            style = MaterialTheme.typography.bodySmall,
                        )
                    }
                }
            }
        }

        items(days, key = { it.date }) { day ->
            DayRow(
                day = day,
                marks = marks,
                isToday = day.date == today,
                expanded = expanded == day.date,
                onToggle = { expanded = if (expanded == day.date) null else day.date },
                onCheck = { index, done ->
                    val hours = day.tasks.firstOrNull { it.index == index }?.hours ?: 0.0
                    vm.checkout(plan.id, day.date, index, hours, done)
                },
            )
        }
    }
}

/** 一天：标题行 +（展开后）任务列表 */
@Composable
private fun DayRow(
    day: DayPlan,
    marks: Map<String, String>,
    isToday: Boolean,
    expanded: Boolean,
    onToggle: () -> Unit,
    onCheck: (index: Int, done: Boolean) -> Unit,
) {
    val done = day.tasks.count { marks["${day.date}#${it.index}"] == "done" }
    val total = day.tasks.size
    val allDone = total > 0 && done == total
    val isPast = day.date < Store.today()

    Card(Modifier.fillMaxWidth()) {
        Column {
            // 头部
            Row(
                Modifier
                    .fillMaxWidth()
                    .clickable(onClick = onToggle)
                    .padding(horizontal = 14.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                // 日期块
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier
                        .width(52.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(
                            if (isToday) MaterialTheme.colorScheme.primary
                            else MaterialTheme.colorScheme.surfaceVariant,
                        )
                        .padding(vertical = 6.dp),
                ) {
                    Text(
                        day.date.takeLast(5),
                        fontSize = 12.sp,
                        fontWeight = if (isToday) FontWeight.Bold else FontWeight.Normal,
                        color = if (isToday) MaterialTheme.colorScheme.onPrimary
                        else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Text(
                        day.weekday,
                        fontSize = 11.sp,
                        color = if (isToday) MaterialTheme.colorScheme.onPrimary
                        else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }

                Spacer(Modifier.width(12.dp))

                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            if (isToday) "今天" else day.phase.ifBlank { "学习" },
                            fontWeight = FontWeight.Medium,
                            style = MaterialTheme.typography.bodyLarge,
                        )
                        if (isToday) {
                            Spacer(Modifier.width(6.dp))
                            Text(
                                "· 进行中",
                                fontSize = 11.sp,
                                color = MaterialTheme.colorScheme.primary,
                            )
                        }
                    }
                    Text(
                        when {
                            total == 0 -> "休息日"
                            else -> "$done/$total 项${if (allDone) " · 已完成" else ""}"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = when {
                            allDone -> MaterialTheme.colorScheme.primary
                            isPast && done < total -> MaterialTheme.colorScheme.error
                            else -> MaterialTheme.colorScheme.onSurfaceVariant
                        },
                    )
                }

                Text(
                    if (expanded) "收起" else "展开",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.primary,
                )
            }

            // 展开的任务
            if (expanded && day.tasks.isNotEmpty()) {
                Column(Modifier.padding(start = 14.dp, end = 14.dp, bottom = 12.dp)) {
                    day.tasks.forEach { task ->
                        val checked = marks["${day.date}#${task.index}"] == "done"
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(
                                checked = checked,
                                // 未来的日子不让提前打勾，避免自己骗自己
                                enabled = day.date <= Store.today(),
                                onCheckedChange = { onCheck(task.index, it) },
                            )
                            Column(Modifier.weight(1f)) {
                                Text(
                                    task.content,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = if (checked)
                                        MaterialTheme.colorScheme.onSurfaceVariant
                                    else MaterialTheme.colorScheme.onSurface,
                                )
                                Text(
                                    "${"%.1f".format(task.hours)} 小时 · ${task.priority}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
            } else if (expanded) {
                Box(Modifier.padding(start = 14.dp, bottom = 14.dp)) {
                    Text(
                        "这天没有排任务",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

/**
 * 「每天学多久」的建议卡片。
 *
 * 数据来自 /api/plans/:id/suggest-load —— 服务端按真实打卡记录算，
 * 有时还会让 AI 解释理由。用户点一下就能按建议调整。
 *
 * 重要：调整改的是云端的计划。这个 App 的日程存在本地，
 * 所以调完要明说「云端改好了，本地日程要重新生成」。
 */
@Composable
private fun LoadAdviceCard(vm: AppVm, plan: PlanRecord) {
    var appliedMsg by remember(plan.id) { mutableStateOf<String?>(null) }
    var expandedFacts by remember(plan.id) { mutableStateOf(false) }

    val s = vm.loadSuggestion

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("每天学多久", fontWeight = FontWeight.Medium, style = MaterialTheme.typography.bodyLarge)
                Spacer(Modifier.weight(1f))
                if (s != null && s.currentHours > 0) {
                    Text(
                        "现在约 ${fmtHours(s.currentHours)} 小时",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            Spacer(Modifier.height(10.dp))

            when {
                vm.loadSuggestLoading && s == null -> Row(verticalAlignment = Alignment.CenterVertically) {
                    CircularProgressIndicator(Modifier.size(12.dp), strokeWidth = 1.5.dp)
                    Spacer(Modifier.size(8.dp))
                    Text("正在看你的打卡记录…", style = MaterialTheme.typography.bodySmall)
                }

                s == null -> Text(
                    "没算出来建议，检查一下网络。",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )

                !s.enough -> Text(
                    s.reason.ifBlank { "数据还不够，先按现在的安排走。" },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )

                else -> {
                    // 建议多少
                    Row(verticalAlignment = Alignment.Bottom) {
                        Text("建议改成 ", style = MaterialTheme.typography.bodyMedium)
                        Text(
                            "${fmtHours(s.hours)} 小时",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.primary,
                        )
                        if (s.currentHours > 0) {
                            Text(
                                "（现在 ${fmtHours(s.currentHours)} 小时）",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }

                    if (s.reason.isNotBlank()) {
                        Text(
                            s.reason,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 6.dp),
                        )
                    }

                    // 依据的数字，默认收起
                    Text(
                        if (expandedFacts) "收起依据" else "看依据",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.primary,
                        modifier = Modifier
                            .padding(top = 8.dp)
                            .clickable { expandedFacts = !expandedFacts },
                    )
                    if (expandedFacts) {
                        Text(
                            "最近 7 天到期 ${s.due} 项 · 完成 ${s.done} 项 · 完成率 ${s.rate}%" +
                                (if (s.daysMissed > 0) " · 连续 ${s.daysMissed} 天没动" else "") +
                                " · 还剩 ${s.daysLeft} 天",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 4.dp),
                        )
                    }

                    if (!s.isSameAsNow) {
                        Button(
                            enabled = !vm.loadApplying,
                            onClick = {
                                vm.applySuggestion(plan.id, s.load) { ok ->
                                    appliedMsg = if (ok) {
                                        "云端已改成 ${fmtHours(s.hours)} 小时。手机里的日程要重新生成才会更新。"
                                    } else {
                                        vm.loadApplyError
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
                        ) {
                            Text(
                                if (vm.loadApplying) "调整中…"
                                else "按建议改成 ${fmtHours(s.hours)} 小时",
                            )
                        }
                    }
                }
            }

            appliedMsg?.let { msg ->
                Text(
                    msg,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }

            vm.loadApplyError?.takeIf { appliedMsg == null }?.let { err ->
                Text(
                    err,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }
        }
    }
}

/** 1.0 → "1"，1.5 → "1.5" */
private fun fmtHours(h: Double): String =
    if (h % 1.0 == 0.0) h.toInt().toString() else ((h * 10).toInt() / 10.0).toString()