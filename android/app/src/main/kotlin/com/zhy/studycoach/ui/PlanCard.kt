package com.zhy.studycoach.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.IconButton
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zhy.studycoach.data.PlanRecord
import com.zhy.studycoach.data.Store
import java.time.LocalDate
import java.time.temporal.ChronoUnit

/** 计划在列表里的展示状态 */
enum class PlanStatus(val label: String) {
    Active("进行中"),
    Done("已完成"),
    Ended("已结束"),
    Archived("已归档"),
    Upcoming("未开始"),
}

/** 计划卡片上要显示的数字 */
data class PlanSummary(
    val status: PlanStatus,
    val rate: Int,
    val doneTasks: Int,
    val totalTasks: Int,
    val remainDays: Int,
    val endDate: String,
)

/** 从本地数据算出卡片需要的全部信息 */
fun summarizePlan(vm: AppVm, p: PlanRecord): PlanSummary {
    val today = Store.today()
    val days = vm.store.days(p)
    val marks = vm.store.marks(p.id)

    val totalTasks = days.sumOf { it.tasks.size }
    val doneTasks = days.sumOf { d ->
        d.tasks.count { marks["${d.date}#${it.index}"] == "done" }
    }
    val rate = if (totalTasks > 0) Math.round(doneTasks * 100f / totalTasks) else 0

    val endDate = runCatching {
        LocalDate.parse(p.startDate).plusDays((p.totalDays - 1).toLong()).toString()
    }.getOrElse { p.startDate }

    val remainDays = runCatching {
        ChronoUnit.DAYS.between(LocalDate.parse(today), LocalDate.parse(endDate)).toInt()
            .coerceAtLeast(0)
    }.getOrDefault(0)

    val status = when {
        p.archivedAt != null -> PlanStatus.Archived
        endDate < today -> PlanStatus.Ended
        totalTasks > 0 && doneTasks >= totalTasks -> PlanStatus.Done
        p.startDate > today -> PlanStatus.Upcoming
        else -> PlanStatus.Active
    }

    return PlanSummary(status, rate, doneTasks, totalTasks, remainDays, endDate)
}

/**
 * 计划卡片。
 *
 * 手机上一眼要看到：还剩多少天、做到哪了、现在什么状态。
 * 管理入口（归档/删除）直接放在卡片下方，不弹窗——
 * 小屏弹窗容易挡住内容。
 */
@Composable
fun PlanCard(
    vm: AppVm,
    p: PlanRecord,
    selected: Boolean,
    onOpenDetail: (PlanRecord) -> Unit,
) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version
    val s = remember(bump, p.id, p.archivedAt) { summarizePlan(vm, p) }
    val archived = p.archivedAt != null
    var confirmDelete by remember { mutableStateOf(false) }

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth()) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .clickable { onOpenDetail(p) }
                    .padding(14.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (selected) {
                        Text(
                            "● ",
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.primary,
                        )
                    }
                    Text(
                        p.title,
                        fontWeight = FontWeight.Medium,
                        fontSize = 15.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(8.dp))
                    StatusChip(s.status)
                    // 管理菜单：放在标题行右侧（不单独占一栏）
                    var menuOpen by remember { mutableStateOf(false) }
                    Box {
                        IconButton(
                            onClick = { menuOpen = true },
                            modifier = Modifier.size(48.dp),
                        ) {
                            Text("⋯", fontSize = 18.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                            if (!selected && !archived) {
                                DropdownMenuItem(
                                    text = { Text("设为当前", fontSize = 14.sp) },
                                    onClick = { menuOpen = false; vm.select(p.id) },
                                )
                            }
                            DropdownMenuItem(
                                text = { Text(if (archived) "恢复" else "归档", fontSize = 14.sp) },
                                onClick = { menuOpen = false; vm.setArchived(p.id, !archived) },
                            )
                            DropdownMenuItem(
                                text = { Text("删除", fontSize = 14.sp, color = MaterialTheme.colorScheme.error) },
                                onClick = { menuOpen = false; confirmDelete = true },
                            )
                        }
                    }
                }

                Spacer(Modifier.height(8.dp))

                // 完成率进度条
                Row(verticalAlignment = Alignment.CenterVertically) {
                    LinearProgressIndicator(
                        progress = { s.rate / 100f },
                        modifier = Modifier.weight(1f).height(6.dp).clip(CircleShape),
                        color = if (archived) MaterialTheme.colorScheme.outline
                        else MaterialTheme.colorScheme.primary,
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        "${s.rate}%",
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }

                Spacer(Modifier.height(6.dp))
                Text(
                    buildString {
                        append("${s.doneTasks}/${s.totalTasks} 项")
                        append(" · ")
                        append(
                            when (s.status) {
                                PlanStatus.Ended, PlanStatus.Archived -> "${s.endDate} 截止"
                                PlanStatus.Done -> "全部完成"
                                else -> if (s.remainDays > 0) "还剩 ${s.remainDays} 天" else "今天到期"
                            }
                        )
                    },
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

        }
    }

    // 删除前确认，避免误触
    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("删除计划") },
            text = { Text("确定删除「${p.title}」吗？计划里的打卡记录也会一起删掉，删了不能恢复。") },
            confirmButton = {
                TextButton(onClick = {
                    confirmDelete = false
                    vm.deletePlan(p.id)
                }) { Text("删除", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = {
                TextButton(onClick = { confirmDelete = false }) { Text("取消") }
            },
        )
    }
}

@Composable
private fun StatusChip(status: PlanStatus) {
    val (bg, fg) = when (status) {
        PlanStatus.Active -> MaterialTheme.colorScheme.primaryContainer to
            MaterialTheme.colorScheme.onPrimaryContainer
        PlanStatus.Done -> MaterialTheme.colorScheme.secondaryContainer to
            MaterialTheme.colorScheme.onSecondaryContainer
        PlanStatus.Ended -> MaterialTheme.colorScheme.surfaceVariant to
            MaterialTheme.colorScheme.onSurfaceVariant
        PlanStatus.Archived -> MaterialTheme.colorScheme.surfaceVariant to
            MaterialTheme.colorScheme.outline
        PlanStatus.Upcoming -> MaterialTheme.colorScheme.tertiaryContainer to
            MaterialTheme.colorScheme.onTertiaryContainer
    }
    Surface(shape = RoundedCornerShape(50), color = bg) {
        Text(
            status.label,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
            fontSize = 10.sp,
            color = fg,
        )
    }
}