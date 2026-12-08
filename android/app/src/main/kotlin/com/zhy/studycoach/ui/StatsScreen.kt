package com.zhy.studycoach.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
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

@Composable
fun StatsScreen(vm: AppVm) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version
    val plan = vm.current

    if (plan == null) {
        EmptyBlock("没有可统计的计划", "先在「计划」页建一份，打卡之后这里会有数据。")
        return
    }

    val stat = vm.store.weekStat(plan)
    val rate = if (stat.total == 0) 0 else stat.done * 100 / stat.total

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text("最近 7 天", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Text(plan.title, style = MaterialTheme.typography.bodyMedium)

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
                    "柱子越高，那天完成的任务越多",
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.padding(bottom = 12.dp),
                )
                Row(
                    Modifier.fillMaxWidth().height(90.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Bottom,
                ) {
                    val max = maxOf(1, stat.byDay.maxOfOrNull { it.second } ?: 1)
                    stat.byDay.forEach { (date, n) ->
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Box(
                                Modifier
                                    .width(22.dp)
                                    .height((70 * n / max).dp)
                                    .background(
                                        if (n > 0) MaterialTheme.colorScheme.primary
                                        else MaterialTheme.colorScheme.surfaceVariant,
                                        shape = MaterialTheme.shapes.extraSmall,
                                    ),
                            )
                            Text(
                                date.takeLast(2),
                                style = MaterialTheme.typography.labelSmall,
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
