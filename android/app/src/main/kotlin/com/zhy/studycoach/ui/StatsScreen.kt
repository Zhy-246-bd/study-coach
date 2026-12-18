package com.zhy.studycoach.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Card
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.zhy.studycoach.data.Streaks

/** 独立的统计页（从「我的 → 学习数据」进来用） */
@Composable
fun StatsScreen(vm: AppVm) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version
    val plan = vm.current

    if (plan == null) {
        EmptyBlock("没有可统计的计划", "先在「计划」页建一份，打卡之后这里会有数据。")
        return
    }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text("最近 7 天", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Text(plan.title, style = MaterialTheme.typography.bodyMedium)
        StatsContent(vm, plan, embedded = false)
    }
}

/**
 * 统计内容本体。
 * @param embedded true 表示嵌在别的页面里（计划页），不再自己滚动、标题也由外层给
 */
@Composable
fun StatsContent(
    vm: AppVm,
    plan: com.zhy.studycoach.data.PlanRecord,
    embedded: Boolean,
) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version

    val stat = vm.store.weekStat(plan)
    val streak = vm.store.streak(plan)
    val rate = if (stat.total == 0) 0 else stat.done * 100 / stat.total

    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        StreakCard(streak)

        Card {
            Column(Modifier.fillMaxWidth().padding(16.dp)) {
                Row(verticalAlignment = Alignment.Bottom) {
                    Text("$rate%", style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.Bold)
                    Text(
                        "  完成率 · ${stat.done}/${stat.total} 项",
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(bottom = 6.dp),
                    )
                }
                LinearProgressIndicator(
                    progress = { rate / 100f },
                    modifier = Modifier.fillMaxWidth().padding(top = 10.dp),
                )
                Text(
                    "实际学习 ${"%.1f".format(stat.hours)} 小时",
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.padding(top = 10.dp),
                )
            }
        }

        Card {
            Column(Modifier.fillMaxWidth().padding(16.dp)) {
                Text("每天做了多少", fontWeight = FontWeight.Medium)
                Text(
                    "柱子越高，那天完成的任务越多；灰色表示那天没有安排任务",
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.padding(bottom = 12.dp),
                )
                Row(
                    Modifier.fillMaxWidth().height(96.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Bottom,
                ) {
                    // byDay 固定是 7 天，没任务的那天也画出来（灰色空柱）
                    val max = maxOf(1, stat.byDay.maxOfOrNull { it.second } ?: 1)
                    stat.byDay.forEachIndexed { idx, (date, n) ->
                        val isToday = idx == stat.byDay.lastIndex
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Box(
                                Modifier
                                    .width(24.dp)
                                    // 有数据按比例，没数据留 4dp 的灰色底条
                                    .height((if (n > 0) 70 * n / max else 4).dp)
                                    .background(
                                        if (n > 0) MaterialTheme.colorScheme.primary
                                        else MaterialTheme.colorScheme.surfaceVariant,
                                        shape = MaterialTheme.shapes.extraSmall,
                                    ),
                            )
                            Text(
                                weekdayLabel(date),
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = if (isToday) FontWeight.Bold else FontWeight.Normal,
                                color = if (isToday) MaterialTheme.colorScheme.primary
                                else MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(top = 4.dp),
                            )
                        }
                    }
                }
            }
        }

        if (stat.total == 0) {
            Card {
                Column(Modifier.padding(16.dp)) {
                    Text("这周还没有可统计的任务", fontWeight = FontWeight.Medium)
                    Text("去「今天」页打卡，这里就会有数据。", style = MaterialTheme.typography.bodySmall)
                }
            }
        }

        Text(
            "数据全部来自手机本地的打卡记录，不联网也能看。",
            style = MaterialTheme.typography.bodySmall,
        )
    }
}
@Composable
private fun StreakCard(streak: Streaks.Result) {
    Card {
        Column(Modifier.fillMaxWidth().padding(16.dp)) {
            if (streak.spans.isEmpty()) {
                // 一次都没打过卡
                Text("还没有开始打卡", fontWeight = FontWeight.Medium)
                Text(
                    "今天完成一项任务，就开始记录连续天数了。",
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.padding(top = 4.dp),
                )
                return@Column
            }

            Row(verticalAlignment = Alignment.Bottom) {
                Text(
                    "${streak.current}",
                    style = MaterialTheme.typography.headlineLarge,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    "  天连续",
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(bottom = 8.dp),
                )
                Spacer(Modifier.weight(1f))
                Column(horizontalAlignment = Alignment.End) {
                    Text(
                        "最长 ${streak.best} 天",
                        style = MaterialTheme.typography.bodySmall,
                    )
                    Text(
                        "共 ${streak.spans.size} 段",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            Text(
                hintFor(streak),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 8.dp),
            )
        }
    }
}

/** 根据当前状态给一句鼓励/提醒 */
private fun hintFor(streak: Streaks.Result): String = when {
    streak.current == 0 && streak.best > 0 ->
        "已经断了，今天补上就能重新算起。"
    streak.current == 0 ->
        "今天完成一项就算开始。"
    streak.current >= streak.best && streak.current >= 3 ->
        "正在打破自己的记录，继续保持。"
    streak.current >= 3 ->
        "已经连续 ${streak.current} 天，离最长记录还差 ${streak.best - streak.current} 天。"
    else ->
        "连续 ${streak.current} 天，坚持三天以上更容易形成习惯。"
}

/** yyyy-MM-dd → 周几 */
private fun weekdayLabel(date: String): String = when (Streaks.toEpochDay(date)?.let {
    java.time.LocalDate.ofEpochDay(it).dayOfWeek.value
}) {
    1 -> "一"
    2 -> "二"
    3 -> "三"
    4 -> "四"
    5 -> "五"
    6 -> "六"
    7 -> "日"
    else -> "?"
}