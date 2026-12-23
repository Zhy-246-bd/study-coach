package com.zhy.studycoach.ui

import androidx.compose.foundation.background
import androidx.compose.material3.IconButton
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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

/**
 * 今日学习工作台。
 *
 * 这一版从"只看当前计划"改成"所有未归档计划的今天汇总"：
 *   - 今日计划时长 = 所有任务预计时长之和（不再写死 1 小时）
 *   - 今日投入 = 任务实耗 + 自由自习（统一口径）
 *   - 「开始下一项」直接进任务专注
 *   - 多计划超过每日总预算时提示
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

    // 所有未归档计划的今日任务
    data class Group(val planId: String, val title: String, val tasks: List<Task>, val marks: Map<String, String>)

    // 用 remember(bump) 包一层：
    // activePlans 是从 vm.plans 派生的普通 getter，Compose 不会主动观察它。
    // 不包的话，云端同步下来之后界面还停在「还没有计划」。
    val groups = remember(bump) {
        vm.activePlans.mapNotNull { p ->
            val ts = vm.store.tasksOn(p, today)
            if (ts.isEmpty()) null else Group(p.id, p.title, ts, vm.store.marks(p.id))
        }
    }

    val allTasks = groups.flatMap { g -> g.tasks.map { g to it } }
    val total = allTasks.size
    val done = allTasks.count { (g, t) -> g.marks["$today#${t.index}"] == "done" }

    // 今日计划时长（全部任务预计之和）
    val targetMinutes = (allTasks.sumOf { (_, t) -> t.hours } * 60).toInt()
    // 今日实际投入（统一口径）
    val actualMinutes = remember(bump) { vm.todayMinutes() }

    // 正在改实际用时的任务：Pair(planId, task)
    var editing by remember { mutableStateOf<Pair<String, Task>?>(null) }

    // 下一项
    val nextTask = allTasks.firstOrNull { (g, t) -> g.marks["$today#${t.index}"] != "done" }

    // 每日总预算
    val budgetHours = vm.store.getSetting("daily_budget", "3").toDoubleOrNull() ?: 3.0
    val overBudget = targetMinutes > budgetHours * 60 + 1

    // 定时检查要不要主动说句话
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

    Column(Modifier.fillMaxSize()) {
    LazyColumn(
        modifier = Modifier.fillMaxWidth().weight(1f).padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        // 底部留够 96dp：卷卷浮球在右下角，最后几行的打卡框和
        // 专注按钮不能被它压住（能滚动到底，但滚到底时也不重叠）
        contentPadding = PaddingValues(top = 12.dp, bottom = 180.dp),
    ) {
        // ---------- 顶部：日期 + 总进度 ----------
        item {
            Column {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("今天", fontSize = 24.sp, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.width(8.dp))
                    Text(today, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Spacer(Modifier.height(10.dp))
                if (total > 0) {
                    LinearProgressIndicator(
                        progress = { done.toFloat() / total },
                        modifier = Modifier.fillMaxWidth().height(8.dp).clip(CircleShape),
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        if (done == total) "全做完了 · $total 项"
                        else "做了 $done 项，还剩 ${total - done} 项",
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }

        // ---------- 卷卷说的话 ----------
        vm.petLine?.let { line ->
            item {
                PetSayCard(line = line, poke = vm.petPoke, onDismiss = { vm.clearPetLine() })
            }
        }

        // ---------- 卷卷建议 ----------
        //
        // 不再在首屏铺大块卡片（用户明确要求：任务和打卡是主角）。
        // 建议由右下角卷卷旁边的一行小气泡承载，展开才看全文。
        // 这里只在「拿不到建议」时给一个能重试的窄条。
        vm.adviceError?.let { err ->
            item {
                Row(
                    Modifier.fillMaxWidth().padding(vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "卷卷暂时联系不上" + ": " + err,
                        fontSize = 11.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.weight(1f),
                    )
                    TextButton(onClick = { vm.loadAdvice() }) { Text("重试", fontSize = 11.sp) }
                }
            }
        }

        // ---------- 今日投入 ----------
        if (total > 0) {
            item {
                Card {
                    Column(Modifier.padding(14.dp)) {
                        Row(verticalAlignment = Alignment.Bottom) {
                            Text("今天投入", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Spacer(Modifier.width(8.dp))
                            Text(
                                minutesText(actualMinutes),
                                fontSize = 22.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                            Spacer(Modifier.weight(1f))
                            Text(
                                "计划 ${minutesText(targetMinutes)}",
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Spacer(Modifier.height(6.dp))
                        Text(
                            "自由自习也计入；只有标记完成的任务才算时长",
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )

                        if (overBudget) {
                            Spacer(Modifier.height(10.dp))
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = MaterialTheme.colorScheme.errorContainer,
                            ) {
                                Column(Modifier.padding(10.dp)) {
                                    Text(
                                        "今天 ${if (groups.size > 1) "${groups.size} 个计划加起来" else "计划"}要 " +
                                            "${minutesText(targetMinutes)}，超过你设的每天 ${budgetHours.toInt()} 小时",
                                        fontSize = 12.sp,
                                        color = MaterialTheme.colorScheme.onErrorContainer,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        // ---------- 开始下一项 ----------
        nextTask?.let { (g, t) ->
            item {
                Surface(
                    onClick = { onStartFocus(t, g.title) },
                    shape = RoundedCornerShape(14.dp),
                    color = MaterialTheme.colorScheme.primaryContainer,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 60.dp),
                ) {
                    Row(
                        Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            Modifier.size(30.dp).clip(CircleShape)
                                .background(MaterialTheme.colorScheme.primary),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text("▶", fontSize = 11.sp, color = MaterialTheme.colorScheme.onPrimary)
                        }
                        Spacer(Modifier.width(10.dp))
                        Column(Modifier.weight(1f)) {
                            Text(
                                "开始下一项",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.primary,
                            )
                            Text(
                                t.content,
                                fontSize = 13.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Spacer(Modifier.width(8.dp))
                        Text(
                            minutesText((t.hours * 60).toInt()),
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }

        // ---------- 任务列表（按计划分组） ----------
        if (groups.isEmpty()) {
            item {
                Card {
                    Column(Modifier.padding(20.dp)) {
                        Text("今天没有安排", fontWeight = FontWeight.Medium)
                        Text(
                            "所有计划的今天都是空的（可能是休息日，或计划已结束）。",
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        } else {
            groups.forEach { g ->
                item(key = "h-${g.planId}") {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            g.title,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                            modifier = Modifier.weight(1f),
                        )
                        val gDone = g.tasks.count { g.marks["$today#${it.index}"] == "done" }
                        Text(
                            "$gDone/${g.tasks.size}",
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }

                items(g.tasks, key = { "${g.planId}#${it.index}" }) { task ->
                    val checked = g.marks["$today#${task.index}"] == "done"
                    val actual = vm.store.actualHoursMap(g.planId)["$today#${task.index}"]

                    TaskRow(
                        task = task,
                        checked = checked,
                        actualHours = actual,
                        onToggle = { on ->
                            // 勾上时用「实际用时」优先，没有就用预计时长
                            vm.checkout(g.planId, today, task.index, actual ?: task.hours, on)
                        },
                        onStartFocus = { onStartFocus(task, g.title) },
                        onEditHours = { editing = Pair(g.planId, task) },
                    )
                }
            }
        }

    }

    // 说明文字固定在列表下方（不随列表滚动）。
    // 右边留出 96dp 给卷卷（猫头鹰 + 它上方的小气泡），
    // 这样无论列表多长、气泡有没有展开，都不会压住文字。
    Text(
        "点方框打卡，点 ▶ 是对着这一项专注。数据存在手机本地，关掉应用也不会丢。",
        fontSize = 11.sp,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier
            .padding(start = 16.dp, end = 96.dp, top = 6.dp, bottom = 6.dp),
    )
    Spacer(Modifier.height(104.dp))
    }

    // 改实际用时：只改这条打卡的时长，不影响任务本身的预计时长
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

/** 修改某项任务的实际用时 */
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
        title = { Text("实际用了多久") },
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
                            Text("改这个只影响统计，不改任务的预计时长", fontSize = 11.sp)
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

/** 单个任务行：勾选 + 内容 + 专注按钮 */
@Composable
private fun TaskRow(
    task: Task,
    checked: Boolean,
    actualHours: Double?,
    onToggle: (Boolean) -> Unit,
    onStartFocus: () -> Unit,
    onEditHours: () -> Unit,
) {
    Card {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Checkbox(checked = checked, onCheckedChange = onToggle)
            Column(Modifier.weight(1f)) {
                Text(
                    task.content,
                    fontSize = 14.sp,
                    fontWeight = if (checked) FontWeight.Normal else FontWeight.Medium,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    buildString {
                        append(
                            when {
                                actualHours != null && actualHours > 0 ->
                                    "实际 ${fmtHours(actualHours)}h"
                                // 已完成但没填时长：显示"已完成"，别显示无意义的 0h
                                checked -> "已完成"
                                else -> "约 ${fmtHours(task.hours)}h"
                            }
                        )
                        append(" · ")
                        append(
                            when (task.priority) {
                                "high" -> "重要"
                                "low" -> "次要"
                                else -> "普通"
                            }
                        )
                        // 已完成的任务可以点这里改实际用时
                        if (checked) append(" · 点这里改用时")
                    },
                    fontSize = 11.sp,
                    color = if (checked) MaterialTheme.colorScheme.primary
                    else MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier
                        .clickable(enabled = checked) { onEditHours() }
                        .padding(vertical = 2.dp),
                )
            }
            IconButton(onClick = onStartFocus, modifier = Modifier.size(44.dp)) {
                Text("▶", fontSize = 13.sp, color = MaterialTheme.colorScheme.primary)
            }
        }
    }
}

private fun fmtHours(h: Double): String =
    if (h == h.toInt().toDouble()) "${h.toInt()}" else String.format("%.1f", h)

internal fun minutesText(minutes: Int): String = when {
    minutes <= 0 -> "0 分钟"
    minutes < 60 -> "$minutes 分钟"
    minutes % 60 == 0 -> "${minutes / 60} 小时"
    else -> "${minutes / 60} 小时 ${minutes % 60} 分"
}

/**
 * 连续打卡徽章。
 */
@Composable
internal fun StreakBadge(days: Int) {
    val hot = days >= 3
    Box(
        Modifier
            .clip(RoundedCornerShape(50))
            .background(
                if (hot) MaterialTheme.colorScheme.primaryContainer
                else MaterialTheme.colorScheme.surfaceVariant,
            )
            .padding(horizontal = 10.dp, vertical = 3.dp),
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

@Composable
internal fun EffortBlock(
    minutes: Int,
    targetMinutes: Int,
    compare: String?,
    weekCompare: String?,
) {
    Card {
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

/** 空状态块：标题 + 说明 + 可选按钮 */
@Composable
fun EmptyBlock(
    title: String,
    desc: String,
    action: (@Composable () -> Unit)? = null,
) {
    Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
        Card {
            Column(
                Modifier.padding(22.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(title, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                Spacer(Modifier.height(6.dp))
                Text(
                    desc,
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                )
                if (action != null) {
                    Spacer(Modifier.height(14.dp))
                    action()
                }
            }
        }
    }
}

/**
 * 卷卷刚说的话。
 *
 * 打完卡弹出来，点一下收掉。
 * 打卡反馈停 6 秒；主动提醒停 20 秒（人可能在发呆，得给足注意时间）。
 */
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

    Card(Modifier.fillMaxWidth().clickable { onDismiss() }) {
        Row(
            Modifier.fillMaxWidth().padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .size(34.dp)
                    .clip(RoundedCornerShape(50))
                    .background(MaterialTheme.colorScheme.primaryContainer),
                contentAlignment = Alignment.Center,
            ) {
                Text("卷", style = MaterialTheme.typography.labelMedium)
            }
            Spacer(Modifier.width(10.dp))
            Text(
                line,
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.weight(1f),
            )
        }
    }
}
