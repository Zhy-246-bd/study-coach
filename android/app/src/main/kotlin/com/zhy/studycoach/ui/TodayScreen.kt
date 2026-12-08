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

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Column {
                Text(plan.title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Text("$today · 今天 ${tasks.size} 项", style = MaterialTheme.typography.bodySmall)
                LinearProgressIndicator(
                    progress = { if (tasks.isEmpty()) 0f else done.toFloat() / tasks.size },
                    modifier = Modifier.fillMaxWidth().padding(top = 10.dp),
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
