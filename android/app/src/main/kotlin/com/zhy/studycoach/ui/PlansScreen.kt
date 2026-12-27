package com.zhy.studycoach.ui

import androidx.compose.foundation.clickable
import androidx.compose.ui.unit.sp
import com.zhy.studycoach.data.PlanRecord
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
fun PlansScreen(vm: AppVm, onOpenDetail: (PlanRecord) -> Unit = {}) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version

    // 用户是否主动点了「新建」；点过（或取消过）就不再自动弹表单
    var creating by remember { mutableStateOf(false) }
    // 用户是否取消过表单 —— 没有计划时，取消后要停在空列表上，不能又弹回来
    var cancelled by remember { mutableStateOf(false) }
    // 已归档计划默认折叠
    var showArchived by remember { mutableStateOf(false) }

    val showForm = creating || (vm.plans.isEmpty() && !cancelled)

    if (showForm) {
        CreatePlanForm(
            vm = vm,
            // 用户点取消：回到列表，别再自动弹表单
            onCancel = {
                creating = false
                cancelled = true
            },
            // 生成成功：同样回到列表
            onCreated = {
                creating = false
                cancelled = true
            },
        )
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

        // 按状态分组：进行中 / 已完成 / 已到期 / 已归档
        @Suppress("UNUSED_VARIABLE") val bump = vm.version
        val grouped = vm.activePlans.groupBy { p -> summarizePlan(vm, p).status }
        if (vm.activePlans.isNotEmpty()) {
            val order = listOf(
                PlanStatus.Active to "进行中",
                PlanStatus.Upcoming to "未开始",
                PlanStatus.Done to "已完成",
                PlanStatus.Ended to "已到期",
            )
            for ((status, label) in order) {
                val list = grouped[status] ?: continue
                item(key = "h-$status") {
                    Row(
                        Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            "$label · ${list.size}",
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                items(list, key = { it.id }) { p ->
                    PlanCard(vm, p, selected = p.id == vm.selectedId, onOpenDetail = onOpenDetail)
                }
            }
        }

        if (vm.archivedPlans.isNotEmpty()) {
            item {
                TextButton(onClick = { showArchived = !showArchived }) {
                    Text(if (showArchived) "收起已归档" else "查看已归档（${vm.archivedPlans.size}）")
                }
            }
            if (showArchived) {
                items(vm.archivedPlans, key = { it.id }) { p ->
                    PlanCard(vm, p, selected = p.id == vm.selectedId, onOpenDetail = onOpenDetail)
                }
            }
        }

        // 当前计划的数据，直接接在列表下面 —— 统计不再单独占一个底部标签
        val current = vm.current
        if (current != null) {
            item {
                Column(Modifier.padding(top = 10.dp)) {
                    Text(
                        "「${current.title}」的数据",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        "换一份计划，这里跟着变",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(bottom = 10.dp),
                    )
                }
            }

            // 统计已经独立成「学习数据」页（从「我的」进去），
            // 这里不再内嵌一份，避免两处口径不一致。
        }
    }
}

@Composable
private fun CreatePlanForm(vm: AppVm, onCancel: () -> Unit, onCreated: () -> Unit = onCancel) {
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
            CoursewarePicker(
                vm = vm,
                onOutline = { text -> syllabus = text },
                hasOutline = syllabus.isNotBlank(),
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
                        ) { ok -> if (ok) onCreated() }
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
