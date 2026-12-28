package com.zhy.studycoach.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.YearMonth

/**
 * 「今天」页底部的月历。
 *
 * 点某一天就切到那一天（上面标题、任务列表跟着变）；
 * 有任务的日期下面有个小圆点，全部做完是绿色，没做完是灰色。
 */
@Composable
fun MonthCalendarCard(
    vm: AppVm,
    selected: String,
    today: String,
    onPick: (String) -> Unit,
    /** 传了 planId 就只标这份计划的任务（计划详情页用） */
    planId: String? = null,
) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version
    var cursor by remember { mutableStateOf(selected.take(7)) }
    LaunchedEffect(selected) {
        if (selected.take(7) != cursor) cursor = selected.take(7)
    }

    val ym = runCatching { YearMonth.parse(cursor) }.getOrElse { YearMonth.now() }
    val first = ym.atDay(1)
    val leading = first.dayOfWeek.value - 1 // 周一=1 → 前面空 0 格
    val start = first.minusDays(leading.toLong())
    val cells = (0 until 42).map { start.plusDays(it.toLong()) }

    // date → (总任务数, 已完成数)
    val markMap = remember(bump, cursor, planId) {
        val dateSet = cells.map { it.toString() }.toSet()
        val out = mutableMapOf<String, Pair<Int, Int>>()
        val targets = if (planId != null) vm.plans.filter { it.id == planId } else vm.activePlans
        for (p in targets) {
            val m = vm.store.marks(p.id)
            for (d in vm.store.days(p)) {
                if (d.date !in dateSet) continue
                val total = d.tasks.size
                if (total == 0) continue
                val done = d.tasks.count { m["${d.date}#${it.index}"] == "done" }
                val cur = out[d.date] ?: (0 to 0)
                out[d.date] = (cur.first + total) to (cur.second + done)
            }
        }
        out
    }

    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(14.dp),
    ) {
        Column(Modifier.fillMaxWidth().padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "‹",
                    fontSize = 22.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .clickable { cursor = ym.minusMonths(1).toString() }
                        .padding(horizontal = 12.dp, vertical = 2.dp),
                )
                Text(
                    "${ym.year} 年 ${ym.monthValue} 月",
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    "›",
                    fontSize = 22.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .clickable { cursor = ym.plusMonths(1).toString() }
                        .padding(horizontal = 12.dp, vertical = 2.dp),
                )
            }
            Spacer(Modifier.height(6.dp))
            Row(Modifier.fillMaxWidth()) {
                listOf("一", "二", "三", "四", "五", "六", "日").forEach { w ->
                    Text(
                        w,
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
            Spacer(Modifier.height(2.dp))

            cells.chunked(7).forEach { week ->
                Row(Modifier.fillMaxWidth()) {
                    week.forEach { d ->
                        val iso = d.toString()
                        val inMonth = d.monthValue == ym.monthValue
                        val isSel = iso == selected
                        val isTd = iso == today
                        val mark = markMap[iso]
                        Box(
                            Modifier
                                .weight(1f)
                                .padding(vertical = 2.dp)
                                .clickable { onPick(iso) },
                            contentAlignment = Alignment.Center,
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Box(
                                    Modifier
                                        .size(32.dp)
                                        .clip(CircleShape)
                                        .background(
                                            when {
                                                isSel -> MaterialTheme.colorScheme.primary
                                                isTd -> MaterialTheme.colorScheme.primaryContainer
                                                else -> Color.Transparent
                                            },
                                        ),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(
                                        "${d.dayOfMonth}",
                                        fontSize = 13.sp,
                                        fontWeight = if (isSel || isTd) FontWeight.SemiBold else FontWeight.Normal,
                                        color = when {
                                            isSel -> MaterialTheme.colorScheme.onPrimary
                                            isTd -> MaterialTheme.colorScheme.onPrimaryContainer
                                            inMonth -> MaterialTheme.colorScheme.onSurface
                                            else -> MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.45f)
                                        },
                                    )
                                }
                                Box(
                                    Modifier
                                        .size(5.dp)
                                        .clip(CircleShape)
                                        .background(
                                            when {
                                                mark == null -> Color.Transparent
                                                mark.second >= mark.first -> MaterialTheme.colorScheme.primary
                                                else -> MaterialTheme.colorScheme.outline
                                            },
                                        ),
                                )
                            }
                        }
                    }
                }
            }

            if (selected != today) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = { onPick(today) }) { Text("回到今天", fontSize = 13.sp) }
                }
            }
        }
    }
}
