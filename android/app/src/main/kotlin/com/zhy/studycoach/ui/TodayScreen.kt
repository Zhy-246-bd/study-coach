package com.zhy.studycoach.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.sp
import com.zhy.studycoach.data.Progress
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.LaunchedEffect
import com.zhy.studycoach.data.Store

@Composable
fun TodayScreen(vm: AppVm) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version
    val plan = vm.current

    if (plan == null) {
        EmptyBlock(
            title = "还没有计划",
            desc = "去「计划」页新建一份，AI 会按你的课程大纲排出每天做什么。",
        )
        return
    }

    val today = Store.today()
    val tasks = vm.store.tasksOn(plan, today)
    val marks = vm.store.marks(plan.id)
    val done = tasks.count { marks["$today#${it.index}"] == "done" }
    val progress = vm.store.dayProgress(plan)

    // 定时检查要不要主动说句话；有人操作时自动重置计时
    LaunchedEffect(Unit) {
        while (true) {
            // 默认每分钟查一次；调试时可以用设置里的 nudge_interval_seconds 缩短
            val sec = vm.store.getSetting("nudge_interval_seconds", "").toLongOrNull() ?: 60L
            kotlinx.coroutines.delay(sec * 1000)
            vm.checkNudge()
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Column {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        plan.title,
                        style = MaterialTheme.typography.headlineSmall,
                        fontWeight = FontWeight.Bold,
                    )
                    if (progress.streak > 0) {
                        Spacer(Modifier.width(8.dp))
                        StreakBadge(progress.streak)
                    }
                }
                Text("$today · 今天 ${tasks.size} 项", style = MaterialTheme.typography.bodySmall)
                LinearProgressIndicator(
                    progress = { if (tasks.isEmpty()) 0f else done.toFloat() / tasks.size },
                    modifier = Modifier.fillMaxWidth().padding(top = 10.dp),
                )
            }
        }

        // ---------- 卷卷刚说的话 ----------
        vm.petLine?.let { line ->
            item {
                PetSayCard(
                    line = line,
                    poke = vm.petPoke,
                    onDismiss = { vm.clearPetLine() },
                )
            }
        }

        // ---------- 投入时长 + 对比昨天/上周 ----------
        if (tasks.isNotEmpty()) {
            item {
                EffortBlock(
                    minutes = progress.minutes,
                    targetMinutes = (tasks.sumOf { it.hours } * 60).toInt(),
                    compare = Progress.compareText(progress),
                    weekCompare = Progress.weekCompareText(progress),
                )
            }
        }

        if (tasks.isEmpty()) {
            item {
                Card {
                    Column(Modifier.padding(20.dp)) {
                        Text("今天没有安排", fontWeight = FontWeight.Medium)
                        Text(
                            "这份计划的今天没有任务（可能是休息日，或计划已结束）。",
                            style = MaterialTheme.typography.bodySmall,
                        )
                    }
                }
            }
        } else {
            items(tasks, key = { it.index }) { task ->
                val checked = marks["$today#${task.index}"] == "done"
                Card {
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Checkbox(
                            checked = checked,
                            onCheckedChange = { vm.checkout(plan.id, today, task.index, task.hours, it) },
                        )
                        Column(Modifier.weight(1f)) {
                            Text(
                                task.content,
                                fontWeight = if (checked) FontWeight.Normal else FontWeight.Medium,
                            )
                            Text("${task.hours}h · ${when (task.priority) {
                                "high" -> "重要"
                                "low" -> "次要"
                                else -> "普通"
                            }}", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
        }

        item {
            Text(
                "点前面的方框打卡。数据存在手机本地，关掉应用也不会丢。",
                style = MaterialTheme.typography.bodySmall,
                modifier = Modifier.padding(vertical = 8.dp),
            )
        }
    }
}

/**
 * 连续打卡徽章。
 * 3 天以上变暖色，让"坚持住了"这件事被看见。
 */
@Composable
private fun StreakBadge(days: Int) {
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

/**
 * 今日投入时长 + 和目标比 + 对比昨天/上周。
 *
 * 分钟数来自任务估计时长，所以文案一律带"约"。
 */
@Composable
private fun EffortBlock(
    minutes: Int,
    targetMinutes: Int,
    compare: String?,
    weekCompare: String?,
) {
    val target = targetMinutes.coerceAtLeast(1)
    val pct = (minutes.toFloat() / target).coerceIn(0f, 1f)

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().padding(14.dp)) {
            Row(verticalAlignment = Alignment.Bottom) {
                Text("今天投入", style = MaterialTheme.typography.bodyMedium)
                Spacer(Modifier.width(8.dp))
                Text(
                    Progress.minutesText(minutes),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                Spacer(Modifier.weight(1f))
                Text(
                    "目标${Progress.minutesText(targetMinutes)}",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            LinearProgressIndicator(
                progress = { pct },
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 8.dp)
                    .clip(RoundedCornerShape(50)),
            )

            val line = listOfNotNull(compare, weekCompare).joinToString(" · ")
            if (line.isNotBlank()) {
                Text(
                    line,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }
        }
    }
}

/**
 * 卷卷刚说的话。
 *
 * 打完卡弹出来，点一下收掉。
 * 不同类型的停留时间不一样：
 *   - 打卡反馈：6 秒（人正看着，够读完）
 *   - 主动提醒：20 秒（人可能在发呆，得给足注意时间）
 */
@Composable
private fun PetSayCard(line: String, poke: Int, onDismiss: () -> Unit) {
    val isNudge = line.startsWith("快一小时") ||
        line.startsWith("今天还没开始") ||
        line.startsWith("这个点了")
    val stayMs = if (isNudge) 20_000L else 6_000L

    LaunchedEffect(poke, line) {
        kotlinx.coroutines.delay(stayMs)
        onDismiss()
    }

    Card(
        Modifier
            .fillMaxWidth()
            .clickable { onDismiss() },
    ) {
        Row(
            Modifier.fillMaxWidth().padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // 卷卷的小头像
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

@Composable
fun EmptyBlock(title: String, desc: String, action: (@Composable () -> Unit)? = null) {
    Column(
        Modifier.fillMaxSize().padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        Text(
            desc,
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.padding(top = 8.dp, bottom = 16.dp),
        )
        action?.invoke()
    }
}

@Composable
fun ErrorBar(message: String, onRetry: (() -> Unit)? = null) {
    Card {
        Column(Modifier.fillMaxWidth().padding(14.dp)) {
            Text("出错了", fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.error)
            Text(message, style = MaterialTheme.typography.bodySmall)
            if (onRetry != null) {
                Button(onClick = onRetry, modifier = Modifier.padding(top = 8.dp)) { Text("重试") }
            }
        }
    }
}
