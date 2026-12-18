package com.zhy.studycoach.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.zhy.studycoach.notify.ReminderScheduler

@Composable
fun SettingsScreen(vm: AppVm) {
    val ctx = LocalContext.current
    var name by remember { mutableStateOf(vm.nickname) }
    var base by remember { mutableStateOf(vm.remote.baseUrl) }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text("设置", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)

        Card {
            Column(Modifier.fillMaxWidth().padding(16.dp)) {
                Text("昵称", fontWeight = FontWeight.Medium)
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it.take(12) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                )
                Button(onClick = { vm.setName(name) }) { Text("保存") }
            }
        }

        Card {
            Row(
                Modifier.fillMaxWidth().padding(16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(Modifier.weight(1f)) {
                    Text("每天提醒打卡", fontWeight = FontWeight.Medium)
                    Text(
                        "晚上 8 点发一条通知（系统通知，离线也生效）",
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
                Switch(
                    checked = vm.remindOn,
                    onCheckedChange = { on ->
                        vm.setRemind(on)
                        if (on) ReminderScheduler.schedule(ctx) else ReminderScheduler.cancel(ctx)
                    },
                )
            }
        }

        Card {
            Column(Modifier.fillMaxWidth().padding(16.dp)) {
                Text("AI 服务地址", fontWeight = FontWeight.Medium)
                Text(
                    "生成计划时调用这个地址（只用来调大模型，计划和打卡都在本地）",
                    style = MaterialTheme.typography.bodySmall,
                )
                OutlinedTextField(
                    value = base,
                    onValueChange = { base = it },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                )
                Button(onClick = { vm.remote.baseUrl = base }) { Text("保存地址") }
            }
        }

        Card {
            Column(Modifier.fillMaxWidth().padding(16.dp)) {
                Text("账号", fontWeight = FontWeight.Medium)
                TextButton(onClick = { vm.logout() }) { Text("退出登录") }
            }
        }

        Card {
            Column(Modifier.fillMaxWidth().padding(16.dp)) {
                Text("关于", fontWeight = FontWeight.Medium)
                Text(
                    "学习教练 · 本地版\n" +
                        "计划、打卡、统计都存在手机本地数据库（4 张表）；\n" +
                        "只有「生成计划」需要联网调用 AI。\n" +
                        "断网时照样能看计划、打卡、看统计。",
                    style = MaterialTheme.typography.bodySmall,
                )
            }
        }
    }
}
