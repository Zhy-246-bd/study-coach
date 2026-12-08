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
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
fun PlansScreen(vm: AppVm) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version
    var creating by remember { mutableStateOf(vm.plans.isEmpty()) }

    if (creating) {
        CreatePlanForm(vm) { creating = false }
        return
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("我的计划", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Button(onClick = { creating = true }) { Text("新建") }
            }
        }

        vm.error?.let { msg ->
            item { ErrorBar(msg) { vm.error = null } }
        }

        if (vm.plans.isEmpty()) {
            item {
                Card {
                    Column(Modifier.padding(20.dp)) {
                        Text("还没有计划", fontWeight = FontWeight.Medium)
                        Text(
                            "点「新建」，填上课程名和大纲，AI 会排出每天学什么。",
                            style = MaterialTheme.typography.bodySmall,
                        )
                    }
                }
            }
        }

        items(vm.plans, key = { it.id }) { p ->
            val selected = p.id == vm.selectedId
            Card {
                Column(Modifier.fillMaxWidth().padding(14.dp)) {
                    Text(
                        if (selected) "● ${p.title}" else "○ ${p.title}",
                        fontWeight = FontWeight.Medium,
                    )
                    Text(
                        "${p.startDate} 起 · ${p.totalDays} 天",
                        style = MaterialTheme.typography.bodySmall,
                    )
                    Row(
                        Modifier.padding(top = 6.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        TextButton(onClick = { vm.select(p.id) }) { Text("设为当前") }
                        TextButton(onClick = { vm.deletePlan(p.id) }) {
                            Text("删除", color = MaterialTheme.colorScheme.error)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CreatePlanForm(vm: AppVm, onCancel: () -> Unit) {
    var title by remember { mutableStateOf("") }
    var days by remember { mutableStateOf("14") }
    var hours by remember { mutableStateOf("1") }
    var weak by remember { mutableStateOf("") }
    var syllabus by remember { mutableStateOf("") }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Text("新建计划", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Text(
                "填得越具体，AI 排得越准。大纲那一栏最关键——不填就只能排通用节奏。",
                style = MaterialTheme.typography.bodySmall,
            )
        }

        item {
            OutlinedTextField(
                value = title,
                onValueChange = { title = it },
                label = { Text("计划名称，如「数字经济技术基础」") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = days,
                    onValueChange = { days = it.filter { c -> c.isDigit() }.take(3) },
                    label = { Text("多少天") },
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                )
                OutlinedTextField(
                    value = hours,
                    onValueChange = { hours = it.filter { c -> c.isDigit() || c == '.' }.take(4) },
                    label = { Text("每天小时") },
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                )
            }
        }

        item {
            OutlinedTextField(
                value = weak,
                onValueChange = { weak = it },
                label = { Text("薄弱点（逗号分隔，可空）") },
                modifier = Modifier.fillMaxWidth(),
            )
        }

        item {
            OutlinedTextField(
                value = syllabus,
                onValueChange = { syllabus = it },
                label = { Text("课程大纲 / 章节（强烈建议填）") },
                minLines = 4,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        item {
            if (!vm.loading && vm.error != null) {
                ErrorBar(vm.error!!) { vm.error = null }
            }
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                TextButton(onClick = onCancel, enabled = !vm.loading) { Text("取消") }
                Button(
                    enabled = !vm.loading && title.isNotBlank() && syllabus.isNotBlank(),
                    onClick = {
                        vm.createPlan(
                            title = title.trim(),
                            days = days.toIntOrNull() ?: 14,
                            workdayHours = hours.toDoubleOrNull() ?: 1.0,
                            weekendHours = (hours.toDoubleOrNull() ?: 1.0) + 1,
                            weak = weak,
                            conditions = "",
                            syllabus = syllabus,
                        ) { ok -> if (ok) onCancel() }
                    },
                ) {
                    Text(if (vm.loading) "AI 排期中…" else "让 AI 生成")
                }
                if (vm.loading) {
                    CircularProgressIndicator(Modifier.padding(8.dp))
                }
            }
        }

        item {
            if (syllabus.isBlank()) {
                Text(
                    "没填大纲：AI 只能排通用节奏，章节名是猜的，可能和你的课对不上。",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                )
            }
        }
    }
}
