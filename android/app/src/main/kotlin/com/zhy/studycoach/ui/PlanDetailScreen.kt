package com.zhy.studycoach.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zhy.studycoach.data.DayPlan
import com.zhy.studycoach.data.PlanRecord
import com.zhy.studycoach.data.Store
import com.zhy.studycoach.data.Task

/**
 * 计划详情：一份计划完整的日程表。
 *
 * 能改标题、按天增删改任务、按建议或自己选每天学多久、删除整份计划。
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

    // 默认看今天所在的那一天；今天不在计划里就看第一天
    val initialDay = remember(plan.id) {
        days.firstOrNull { it.date == today }?.date ?: days.firstOrNull()?.date ?: today
    }
    var selectedDate by remember(plan.id) { mutableStateOf(initialDay) }
    var expanded by remember(plan.id) { mutableStateOf<String?>(initialDay) }
    var showAllDays by remember(plan.id) { mutableStateOf(false) }

    var editingTitle by remember { mutableStateOf(false) }
    var editTask by remember { mutableStateOf<Task?>(null) }
    var addTaskDate by remember { mutableStateOf<String?>(null) }
    var deleteTask by remember { mutableStateOf<Task?>(null) }
    var confirmDeletePlan by remember { mutableStateOf(false) }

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
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            plan.title,
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.weight(1f),
                        )
                        TextButton(
                            onClick = {
                                vm.taskError = null
                                editingTitle = true
                            },
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                            modifier = Modifier.height(32.dp),
                        ) { Text("改标题", fontSize = 12.sp) }
                    }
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
                "每天安排",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(top = 6.dp),
            )
        }

        /* ---------- 日历：选一天看这天的安排 ---------- */
        item {
            MonthCalendarCard(
                vm = vm,
                selected = selectedDate,
                today = today,
                onPick = {
                    selectedDate = it
                    expanded = it
                },
                planId = plan.id,
            )
        }

        if (days.size > 1) {
            item {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = { showAllDays = !showAllDays }) {
                        Text(
                            if (showAllDays) "只看选中的这一天" else "查看全部 ${days.size} 天",
                            fontSize = 13.sp,
                        )
                    }
                }
            }
        }

        // ---------- 每天学多久：系统建议 + 自己选 ----------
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

        val selectedDay = days.firstOrNull { it.date == selectedDate }
        if (!showAllDays && selectedDay == null && days.isNotEmpty()) {
            item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp)) {
                        Text("这天不在这份计划里", fontWeight = FontWeight.Medium)
                        Text(
                            "计划日期是 ${days.first().date} 到 ${days.last().date}",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
        val visibleDays = if (showAllDays) days else listOfNotNull(selectedDay)
        items(visibleDays, key = { it.date }) { day ->
            DayRow(
                day = day,
                marks = marks,
                isToday = day.date == today,
                expanded = expanded == day.date,
                saving = vm.taskSaving,
                onToggle = { expanded = if (expanded == day.date) null else day.date },
                onCheck = { index, done ->
                    val hours = day.tasks.firstOrNull { it.index == index }?.hours ?: 0.0
                    vm.checkout(plan.id, day.date, index, hours, done)
                },
                onEditTask = {
                    vm.taskError = null
                    editTask = it
                },
                onDeleteTask = { deleteTask = it },
                onAddTask = {
                    vm.taskError = null
                    addTaskDate = day.date
                },
            )
        }

        item {
            TextButton(
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                enabled = !vm.taskSaving,
                onClick = { confirmDeletePlan = true },
            ) {
                Text("删除这份计划", color = MaterialTheme.colorScheme.error)
            }
        }
    }

    // ---------- 弹窗：改标题 ----------
    if (editingTitle) {
        androidx.compose.runtime.key(plan.id) {
            PlanTitleDialog(
                initial = plan.title,
                busy = vm.taskSaving,
                error = vm.taskError,
                onDismiss = {
                    editingTitle = false
                    vm.taskError = null
                },
                onSave = { title ->
                    vm.updatePlanTitle(plan.id, title) { ok -> if (ok) editingTitle = false }
                },
            )
        }
    }

    // ---------- 弹窗：编辑任务 ----------
    editTask?.let { t ->
        androidx.compose.runtime.key(t.date, t.index) {
            TaskEditDialog(
                isNew = false,
                initialContent = t.content,
                initialHours = t.hours,
                busy = vm.taskSaving,
                error = vm.taskError,
                onDismiss = {
                    editTask = null
                    vm.taskError = null
                },
                onSave = { content, hours ->
                    vm.updatePlanTask(plan.id, t.date, t.index, content, hours) { ok ->
                        if (ok) editTask = null
                    }
                },
            )
        }
    }

    // ---------- 弹窗：添加任务 ----------
    addTaskDate?.let { date ->
        androidx.compose.runtime.key(date) {
            TaskEditDialog(
                isNew = true,
                initialContent = "",
                initialHours = 0.5,
                busy = vm.taskSaving,
                error = vm.taskError,
                onDismiss = {
                    addTaskDate = null
                    vm.taskError = null
                },
                onSave = { content, hours ->
                    vm.addPlanTask(plan.id, date, content, hours) { ok ->
                        if (ok) {
                            addTaskDate = null
                            expanded = date
                        }
                    }
                },
            )
        }
    }

    // ---------- 弹窗：删除任务确认 ----------
    deleteTask?.let { t ->
        AlertDialog(
            onDismissRequest = { deleteTask = null },
            title = { Text("删除任务") },
            text = { Text("确定删除「${t.content}」吗？这项的打卡记录也会一起删掉。") },
            confirmButton = {
                TextButton(
                    enabled = !vm.taskSaving,
                    onClick = {
                        vm.deletePlanTask(plan.id, t.date, t.index) { ok -> if (ok) deleteTask = null }
                    },
                ) { Text(if (vm.taskSaving) "删除中…" else "删除", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { deleteTask = null }) { Text("取消") } },
        )
    }

    // ---------- 弹窗：删除计划确认 ----------
    if (confirmDeletePlan) {
        AlertDialog(
            onDismissRequest = { confirmDeletePlan = false },
            title = { Text("删除计划") },
            text = { Text("确定删除「${plan.title}」吗？计划里的打卡记录也会一起删掉，删了不能恢复。") },
            confirmButton = {
                TextButton(onClick = {
                    confirmDeletePlan = false
                    vm.deletePlan(plan.id)
                }) { Text("删除", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmDeletePlan = false }) { Text("取消") } },
        )
    }
}

/** 改计划标题弹窗 */
@Composable
private fun PlanTitleDialog(
    initial: String,
    busy: Boolean,
    error: String?,
    onDismiss: () -> Unit,
    onSave: (String) -> Unit,
) {
    var text by remember { mutableStateOf(initial) }
    val valid = text.trim().isNotEmpty()

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("修改计划标题") },
        text = {
            Column {
                OutlinedTextField(
                    value = text,
                    onValueChange = { text = it.take(40) },
                    label = { Text("计划标题") },
                    singleLine = true,
                    isError = !valid,
                    modifier = Modifier.fillMaxWidth(),
                )
                if (error != null) {
                    Text(
                        error,
                        color = MaterialTheme.colorScheme.error,
                        fontSize = 12.sp,
                        modifier = Modifier.padding(top = 6.dp),
                    )
                }
            }
        },
        confirmButton = {
            TextButton(enabled = valid && !busy, onClick = { onSave(text.trim()) }) {
                Text(if (busy) "保存中…" else "保存")
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } },
    )
}

/** 编辑 / 添加任务弹窗 */
@Composable
private fun TaskEditDialog(
    isNew: Boolean,
    initialContent: String,
    initialHours: Double,
    busy: Boolean,
    error: String?,
    onDismiss: () -> Unit,
    onSave: (String, Double) -> Unit,
) {
    var content by remember { mutableStateOf(initialContent) }
    var hoursText by remember { mutableStateOf(fmtHours(initialHours)) }
    val hours = hoursText.toDoubleOrNull()
    val hoursOk = hours != null && hours >= 0.1 && hours <= 8
    val contentOk = content.trim().isNotEmpty()
    val valid = hoursOk && contentOk

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (isNew) "添加任务" else "编辑任务") },
        text = {
            Column {
                OutlinedTextField(
                    value = content,
                    onValueChange = { content = it.take(100) },
                    label = { Text("任务内容") },
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = hoursText,
                    onValueChange = { hoursText = it },
                    label = { Text("预计时长（小时）") },
                    singleLine = true,
                    isError = hoursText.isNotEmpty() && !hoursOk,
                    supportingText = { Text("0.1 到 8 小时", fontSize = 12.sp) },
                    modifier = Modifier.fillMaxWidth(),
                )
                if (error != null) {
                    Text(
                        error,
                        color = MaterialTheme.colorScheme.error,
                        fontSize = 12.sp,
                        modifier = Modifier.padding(top = 6.dp),
                    )
                }
            }
        },
        confirmButton = {
            Button(
                enabled = valid && !busy,
                onClick = { hours?.let { onSave(content.trim(), it) } },
            ) { Text(if (busy) "保存中…" else "保存") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } },
    )
}

/** 一天：标题行 +（展开后）任务列表 */
@Composable
private fun DayRow(
    day: DayPlan,
    marks: Map<String, String>,
    isToday: Boolean,
    expanded: Boolean,
    saving: Boolean,
    onToggle: () -> Unit,
    onCheck: (index: Int, done: Boolean) -> Unit,
    onEditTask: (Task) -> Unit,
    onDeleteTask: (Task) -> Unit,
    onAddTask: () -> Unit,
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
                        fontSize = 13.sp,
                        fontWeight = if (isToday) FontWeight.Bold else FontWeight.Normal,
                        color = if (isToday) MaterialTheme.colorScheme.onPrimary
                        else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Text(
                        day.weekday,
                        fontSize = 13.sp,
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
                                fontSize = 13.sp,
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
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.primary,
                )
            }

            // 展开的任务
            if (expanded) {
                Column(Modifier.padding(start = 14.dp, end = 14.dp, bottom = 12.dp)) {
                    if (day.tasks.isEmpty()) {
                        Text(
                            "这天没有排任务",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Spacer(Modifier.height(4.dp))
                    } else {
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
                                TextButton(
                                    enabled = !saving,
                                    onClick = { onEditTask(task) },
                                    contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp),
                                    modifier = Modifier.height(32.dp),
                                ) { Text("改", fontSize = 12.sp) }
                                TextButton(
                                    enabled = !saving,
                                    onClick = { onDeleteTask(task) },
                                    contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp),
                                    modifier = Modifier.height(32.dp),
                                ) { Text("删", fontSize = 12.sp, color = MaterialTheme.colorScheme.error) }
                            }
                        }
                    }
                    TextButton(
                        enabled = !saving,
                        onClick = onAddTask,
                        contentPadding = PaddingValues(horizontal = 4.dp, vertical = 0.dp),
                        modifier = Modifier.height(32.dp),
                    ) { Text("＋ 添加任务", fontSize = 13.sp) }
                }
            }
        }
    }
}

/**
 * 「每天学多久」的建议卡片。
 *
 * 数据来自 /api/plans/:id/suggest-load —— 服务端按真实打卡记录算，
 * 有时还会让 AI 解释理由。用户可以按建议调整，也可以自己选一个时长。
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
                    "没算出来建议，可以自己选一个时间。",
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
                                        "已调整，日程会同步更新。"
                                    } else {
                                        vm.loadApplyError
                                    }
                                    if (ok) vm.loadSuggestion(plan.id, force = true)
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

            // 自己选每天学多久（没有建议 / 建议和现在一样时也能改）
            if (s != null && s.currentHours > 0) {
                Spacer(Modifier.height(12.dp))
                Text(
                    "我自己选时间",
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.Medium,
                )
                Spacer(Modifier.height(6.dp))
                Row(
                    Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    listOf(0.5, 1.0, 1.5, 2.0, 3.0).forEach { h ->
                        val on = kotlin.math.abs(s.currentHours - h) < 0.15
                        OutlinedButton(
                            enabled = !vm.loadApplying,
                            onClick = {
                                val next = Math.round(s.currentLoad * (h / s.currentHours) * 10) / 10.0
                                val clamped = next.coerceIn(0.1, 1.6)
                                vm.applySuggestion(plan.id, clamped) { ok ->
                                    appliedMsg = if (ok) {
                                        "已调整，日程会同步更新。"
                                    } else {
                                        vm.loadApplyError
                                    }
                                    if (ok) vm.loadSuggestion(plan.id, force = true)
                                }
                            },
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
                            modifier = Modifier.height(34.dp),
                        ) {
                            Text(
                                "${fmtHours(h)} 小时",
                                fontSize = 12.sp,
                                color = if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
                            )
                        }
                    }
                }
                Text(
                    "选一个每天真正拿得出来的时间，剩余的天会按这个量重排。",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 4.dp),
                )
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
