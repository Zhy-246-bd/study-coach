package com.zhy.studycoach.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zhy.studycoach.data.PlanChangePreview

/**
 * 计划调整的确认弹窗。
 *
 * 用户点“确认”之前，必须看清楚三件事：
 *   1. 改的是什么（一句话摘要）
 *   2. 影响哪几天（逐日前后对照）
 *   3. 时长怎么变（总量前后）
 *
 * 已打过卡的日子不参与改动，这里也要明说，否则用户会担心历史记录被动。
 */
@Composable
fun PlanChangeDialog(
    preview: PlanChangePreview,
    busy: Boolean,
    onConfirm: () -> Unit,
    onCancel: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = { if (!busy) onCancel() },
        title = {
            Text("确认调整「${preview.title}」", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
        },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text(
                    preview.summary,
                    fontSize = 13.sp,
                    lineHeight = 20.sp,
                )

                // 总时长变化
                if (preview.hoursBefore > 0 || preview.hoursAfter > 0) {
                    Spacer(Modifier.height(12.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("总时长", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Spacer(Modifier.width(8.dp))
                        Text(
                            "${fmt(preview.hoursBefore)}h → ${fmt(preview.hoursAfter)}h",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                        )
                        val delta = preview.hoursAfter - preview.hoursBefore
                        if (kotlin.math.abs(delta) > 0.05) {
                            Spacer(Modifier.width(6.dp))
                            Text(
                                if (delta < 0) "少 ${fmt(-delta)}h" else "多 ${fmt(delta)}h",
                                fontSize = 13.sp,
                                color = if (delta < 0) MaterialTheme.colorScheme.primary
                                else MaterialTheme.colorScheme.error,
                            )
                        }
                    }
                }

                // 逐日对照（最多列 5 天）
                if (preview.samples.isNotEmpty()) {
                    Spacer(Modifier.height(12.dp))
                    Text(
                        "会变的日子",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                    )
                    Spacer(Modifier.height(6.dp))
                    preview.samples.take(5).forEach { s ->
                        Row(
                            Modifier.fillMaxWidth().padding(vertical = 3.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(s.date.substring(5), fontSize = 13.sp, modifier = Modifier.width(52.dp))
                            Text(
                                "${s.beforeCount} 项 ${fmt(s.beforeHours)}h",
                                fontSize = 13.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(" → ", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(
                                "${s.afterCount} 项 ${fmt(s.afterHours)}h",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                    }
                    if (preview.changedDays > 5) {
                        Text(
                            "还有 ${preview.changedDays - 5} 天也会有变化",
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 4.dp),
                        )
                    }
                }

                // 保住的部分
                if (preview.frozenDays > 0) {
                    Spacer(Modifier.height(10.dp))
                    Surface(
                        shape = CircleShape,
                        color = MaterialTheme.colorScheme.surfaceVariant,
                    ) {
                        Text(
                            "已经打过卡的 ${preview.frozenDays} 天原样保留，不会动",
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                        )
                    }
                }

                Spacer(Modifier.height(10.dp))
                Text(
                    "改完不满意可以撤销。",
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        confirmButton = {
            Button(onClick = onConfirm, enabled = !busy) {
                Text(if (busy) "改着…" else "就这么改")
            }
        },
        dismissButton = {
            TextButton(onClick = onCancel, enabled = !busy) { Text("算了") }
        },
    )
}

private fun fmt(v: Double): String =
    if (v == v.toInt().toDouble()) "${v.toInt()}" else String.format("%.1f", v)