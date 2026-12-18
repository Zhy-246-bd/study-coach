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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.zhy.studycoach.data.PetState

/**
 * 卷卷页。
 *
 * 上半屏是 3D 形象（SceneView），下半屏是状态、台词和"戳一下"。
 * 数据来自 /api/pet；网络不通时用本地打卡数据兜底。
 */
@Composable
fun PetScreen(
    vm: AppVm,
    onOpenChat: () -> Unit = {},
) {
    LaunchedEffect(Unit) { vm.loadPet() }

    val pet = vm.pet
    var poke by remember { mutableIntStateOf(0) }

    Column(Modifier.fillMaxSize()) {
        // ---------- 3D 区域 ----------
        Box(
            Modifier
                .fillMaxWidth()
                .weight(1f)
                .clip(RoundedCornerShape(bottomStart = 24.dp, bottomEnd = 24.dp))
                .background(MaterialTheme.colorScheme.surfaceVariant),
        ) {
            PetScene(
                sleepy = pet?.state == "sleepy" || pet?.state == "waiting",
                poke = poke,
                modifier = Modifier.fillMaxSize(),
            )

            // 右上角状态胶囊
            if (pet != null && pet.cn.isNotBlank()) {
                Box(
                    Modifier
                        .align(Alignment.TopEnd)
                        .padding(12.dp)
                        .clip(RoundedCornerShape(50))
                        .background(MaterialTheme.colorScheme.surface.copy(alpha = 0.85f))
                        .padding(horizontal = 12.dp, vertical = 6.dp),
                ) {
                    Text(
                        pet.cn,
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.Medium,
                    )
                }
            }

            // 加载中
            if (vm.petLoading && pet == null) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 2.dp)
                }
            }
        }

        // ---------- 信息区 ----------
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            // 台词气泡
            Text(
                pet?.line?.ifBlank { "我在这儿陪着你。" } ?: "我在这儿陪着你。",
                style = MaterialTheme.typography.titleMedium,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )

            // 今日进度
            pet?.let { p ->
                if (p.total > 0) {
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            "${p.done}/${p.total}",
                            style = MaterialTheme.typography.headlineMedium,
                            fontWeight = FontWeight.Bold,
                        )
                        Spacer(Modifier.size(6.dp))
                        Text(
                            "今天完成",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }

            // 连续天数
            pet?.let { p ->
                if (p.streak > 0) {
                    Text(
                        "已经连续 $ 天".replace("$ ", "${p.streak} "),
                        style = MaterialTheme.typography.bodyMedium,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }

            // 错误提示（有兜底数据时只提示，不影响使用）
            vm.petError?.let { msg ->
                Text(
                    msg,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )
            }

            // 主要入口：跟卷卷说一句，能让它改计划
            Button(onClick = onOpenChat, modifier = Modifier.fillMaxWidth()) {
                Text("跟卷卷说说")
            }

            // 次要操作
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                OutlinedButton(
                    onClick = { poke += 1 },
                    modifier = Modifier.weight(1f),
                ) { Text("戳一下") }

                OutlinedButton(
                    onClick = { vm.loadPet() },
                    enabled = !vm.petLoading,
                    modifier = Modifier.weight(1f),
                ) { Text(if (vm.petLoading) "刷新中…" else "刷新") }
            }
        }
    }
}