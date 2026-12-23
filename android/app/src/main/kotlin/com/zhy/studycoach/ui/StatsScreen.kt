package com.zhy.studycoach.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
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
import com.zhy.studycoach.data.PlanRecord
import com.zhy.studycoach.data.Store
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/** 时间范围 */
private data class Range(val key: String, val label: String, val days: Int)

private val RANGES = listOf(
    Range("7", "近 7 天", 7),
    Range("30", "近 30 天", 30),
    Range("90", "近 90 天", 90),
    Range("all", "全部", 3650),
)

/**
 * 学习数据页。
 *
 * 口径（和首页、专注页完全一致）：
 *   任务实耗 = 已完成任务的实际用时（优先 real_hours，没有才用 actual_hours）
 *   自由自习 = 没有关联任务的会话净时长
 *   总投入   = 任务实耗 + 自由自习
 *
 * 只有标记完成的任务才算时长——改未完成任务的预计时长不会让这个数字变大。
 */
@Composable
fun StatsScreen(vm: AppVm) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version
    val today = Store.today()

    var rangeKey by remember { mutableStateOf("30") }
    var planFilter by remember { mutableStateOf<String?>(null) } // null = 全部计划

    val range = RANGES.firstOrNull { it.key == rangeKey } ?: RANGES[1]

    // 参与统计的计划
    val scoped: List<PlanRecord> = remember(bump, planFilter) {
        if (planFilter != null) vm.plans.filter { it.id == planFilter }
        else vm.plans
    }

    // 逐日统计
    data class DayStat(val date: String, val label: String, val taskMinutes: Double, val freeMinutes: Double) {
        val total get() = taskMinutes + freeMinutes
    }

    val days: List<DayStat> = remember(bump, rangeKey, planFilter) {
        if (rangeKey == "all") {
            // 全部：只画真的有数据的日子
            val map = mutableMapOf<String, Double>()
            for (p in scoped) {
                for (d in vm.store.days(p)) {
                    val m = vm.store.actualHoursOn(p, d.date) * 60
                    if (m > 0) map[d.date] = (map[d.date] ?: 0.0) + m
                }
            }
            if (planFilter == null) {
                val f = vm.store.freeStudyByDate()
                for ((date, min) in f) map[date] = (map[date] ?: 0.0) + min
            }
            map.entries.sortedBy { it.key }.map { (date, task) ->
                DayStat(date, date.substring(5).replace("-", "/"), task, 0.0)
            }
        } else {
            (range.days - 1 downTo 0).map { offset ->
                val date = LocalDate.now().minusDays(offset.toLong()).toString()
                var taskMin = 0.0
                for (p in scoped) taskMin += vm.store.actualHoursOn(p, date) * 60
                val freeMin = if (planFilter == null) vm.store.freeStudyMinutesOn(date) else 0.0
                val label = if (range.days > 31) {
                    if (date.endsWith("-01") || offset == 0) date.substring(5, 7).toInt().toString() + "月" else ""
                } else {
                    date.substring(8).trimStart('0')
                }
                DayStat(date, label, taskMin, freeMin)
            }
        }
    }

    val totalTask = days.sumOf { it.taskMinutes }
    val totalFree = days.sumOf { it.freeMinutes }
    val totalMin = totalTask + totalFree
    val activeDays = days.count { it.total > 0 }

    // 单计划执行情况
    val planRows = remember(bump, planFilter, rangeKey) {
        scoped.map { p ->
            val allDays = vm.store.days(p)
            val marks = vm.store.marks(p.id)
            val totalTasks = allDays.sumOf { it.tasks.size }
            val doneTasks = allDays.sumOf { d -> d.tasks.count { marks["${d.date}#${it.index}"] == "done" } }
            val plannedHours = allDays.sumOf { d -> d.tasks.sumOf { it.hours } }
            // 这份计划在范围内的实际时长，只算它自己的
            val scopeStart = if (rangeKey == "all") "0000-00-00"
            else LocalDate.now().minusDays((range.days - 1).toLong()).toString()
            val actualMinutes = allDays
                .filter { it.date >= scopeStart }
                .sumOf { d -> vm.store.actualHoursOn(p, d.date) * 60 }
            PlanRow(p.id, p.title, doneTasks, totalTasks, plannedHours, actualMinutes / 60)
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        contentPadding = PaddingValues(16.dp),
    ) {
        item {
            Text("学习数据", fontSize = 24.sp, fontWeight = FontWeight.Bold)
        }

        // ---------- 时间范围 ----------
        item {
            Row(
                Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                RANGES.forEach { r ->
                    FilterChip(
                        selected = rangeKey == r.key,
                        onClick = { rangeKey = r.key },
                        label = { Text(r.label, fontSize = 12.sp) },
                    )
                }
            }
        }

        // ---------- 计划筛选 ----------
        if (vm.plans.size > 1) {
            item {
                Row(
                    Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    FilterChip(
                        selected = planFilter == null,
                        onClick = { planFilter = null },
                        label = { Text("全部计划", fontSize = 12.sp) },
                    )
                    vm.plans.take(10).forEach { p ->
                        FilterChip(
                            selected = planFilter == p.id,
                            onClick = { planFilter = p.id },
                            label = {
                                Text(
                                    p.title,
                                    fontSize = 12.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            },
                        )
                    }
                }
            }
        }

        // ---------- 概要 ----------
        item {
            Card {
                Column(Modifier.padding(14.dp)) {
                    Row(Modifier.fillMaxWidth()) {
                        StatCell(Modifier.weight(1f), minutesText(totalMin.toInt()), "总投入")
                        StatCell(Modifier.weight(1f), minutesText(totalTask.toInt()), "任务实耗")
                        StatCell(Modifier.weight(1f), minutesText(totalFree.toInt()), "自由自习")
                        StatCell(Modifier.weight(1f), "$activeDays", "有学习的天数")
                    }
                    Spacer(Modifier.height(8.dp))
                    Text(
                        "总投入 = 任务实耗 + 自由自习。只有标记完成的任务才算时长。",
                        fontSize = 11.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }

        // ---------- 趋势图 ----------
        item {
            Card {
                Column(Modifier.padding(14.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("学习时长趋势", fontSize = 14.sp, fontWeight = FontWeight.Medium)
                        Spacer(Modifier.weight(1f))
                        Text(
                            "$activeDays 天有学习",
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Spacer(Modifier.height(12.dp))

                    if (days.all { it.total <= 0 }) {
                        Text(
                            "这段时间还没有学习记录。",
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    } else {
                        val maxMin = days.maxOf { it.total }.coerceAtLeast(1.0)
                        Row(
                            Modifier.fillMaxWidth().height(120.dp).horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(3.dp),
                            verticalAlignment = Alignment.Bottom,
                        ) {
                            days.forEach { d ->
                                Column(
                                    Modifier
                                        .width(if (days.size > 40) 10.dp else 18.dp)
                                        .fillMaxHeight(),
                                    verticalArrangement = Arrangement.Bottom,
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                ) {
                                    Box(
                                        Modifier
                                            .fillMaxWidth()
                                            .height(
                                                ((d.total / maxMin) * 88).coerceAtLeast(if (d.total > 0) 4.0 else 0.0).dp
                                            )
                                            .clip(RoundedCornerShape(topStart = 2.dp, topEnd = 2.dp))
                                            .background(
                                                if (d.taskMinutes > 0) MaterialTheme.colorScheme.primary
                                                else MaterialTheme.colorScheme.primary
                                            ),
                                    )
                                    Spacer(Modifier.height(3.dp))
                                    Text(d.label, fontSize = 8.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                                }
                            }
                        }
                    }
                }
            }
        }

        // ---------- 各计划执行情况 ----------
        if (planRows.isNotEmpty()) {
            item {
                Text("计划执行情况", fontSize = 14.sp, fontWeight = FontWeight.Medium)
            }
            items(planRows.size) { i ->
                val p = planRows[i]
                Card {
                    Column(Modifier.padding(14.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                p.title,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Medium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f),
                            )
                            Text(
                                "${fmt1(p.actualHours)}h / 计划 ${fmt1(p.plannedHours)}h",
                                fontSize = 11.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Spacer(Modifier.height(6.dp))
                        val pct = if (p.plannedHours > 0) {
                            (p.actualHours / p.plannedHours * 100).coerceIn(0.0, 100.0)
                        } else 0.0
                        LinearProgressIndicator(
                            progress = { (pct / 100).toFloat() },
                            modifier = Modifier.fillMaxWidth().height(6.dp).clip(CircleShape),
                        )
                        Spacer(Modifier.height(6.dp))
                        Text(
                            "${p.doneTasks}/${p.totalTasks} 项已完成",
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
    }
}

private data class PlanRow(
    val id: String,
    val title: String,
    val doneTasks: Int,
    val totalTasks: Int,
    val plannedHours: Double,
    val actualHours: Double,
)

@Composable
private fun StatCell(modifier: Modifier, value: String, label: String) {
    Column(modifier, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(value, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
        Spacer(Modifier.height(2.dp))
        Text(label, fontSize = 10.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
    }
}

private fun fmt1(v: Double): String =
    if (v == v.toInt().toDouble()) "${v.toInt()}" else String.format("%.1f", v)