package com.zhy.studycoach.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp

/**
 * 「我的」页。
 *
 * 数据来自：
 *  - 昵称 / 头像 / 学习号 → 云端 /api/me/profile
 *  - 计划份数 → 本地数据库（离线也能显示）
 *
 * 加载失败不阻塞：头像和各个入口照常显示，只是学习号那一行给个提示。
 */
@Composable
fun MeScreen(
    vm: AppVm,
    onOpenPet: () -> Unit = {},
    onOpenQr: () -> Unit = {},
    onOpenScan: () -> Unit = {},
    onOpenBuddies: () -> Unit = {},
    onOpenProfile: () -> Unit = {},
    onOpenStats: () -> Unit = {},
    onOpenSettings: () -> Unit = {},
) {
    LaunchedEffect(Unit) { vm.loadProfile() }

    var confirmLogout by remember { mutableStateOf(false) }

    val profile = vm.profile
    val name = profile?.displayName?.takeIf { it.isNotBlank() }
        ?: vm.nickname.ifBlank { "同学" }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        // ---------- 顶部：头像 + 名字 + 学习号 ----------
        Row(verticalAlignment = Alignment.CenterVertically) {
            Avatar(name = name, avatar = profile?.avatar ?: "", size = 72.dp)

            Spacer(Modifier.size(14.dp))

            Column(Modifier.weight(1f)) {
                Text(
                    name,
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold,
                )
                Spacer(Modifier.height(4.dp))

                when {
                    vm.profileLoading -> Row(verticalAlignment = Alignment.CenterVertically) {
                        CircularProgressIndicator(Modifier.size(12.dp), strokeWidth = 1.5.dp)
                        Spacer(Modifier.size(6.dp))
                        Text("正在读取学习号…", style = MaterialTheme.typography.bodySmall)
                    }

                    profile?.code?.isNotBlank() == true -> Text(
                        "学习号 ${profile.code}",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )

                    vm.profileError != null -> Column {
                        Text(
                            "学习号读取失败",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.error,
                        )
                        Text(
                            vm.profileError ?: "",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.error,
                        )
                        TextButton(
                            onClick = { vm.loadProfile(force = true) },
                            contentPadding = androidx.compose.foundation.layout.PaddingValues(0.dp),
                        ) { Text("重试") }
                    }

                    else -> Text(
                        "学习号未获取",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }

        // ---------- 入口列表 ----------
        Card(Modifier.fillMaxWidth()) {
            Column {
                MeRow("卷卷", tail = "看看它", onClick = onOpenPet)
                HorizontalDivider()
                MeRow("编辑资料", onClick = onOpenProfile)
                HorizontalDivider()
                MeRow(
                    "学习数据",
                    tail = "${vm.plans.size} 份计划",
                    onClick = onOpenStats,
                )
                HorizontalDivider()
                MeRow("学习搭子", onClick = onOpenBuddies)
                HorizontalDivider()
                MeRow("我的二维码", tail = if (profile?.code.isNullOrBlank()) null else profile.code, onClick = onOpenQr)
                HorizontalDivider()
                MeRow("扫一扫加搭子", onClick = onOpenScan)
                HorizontalDivider()
                MeRow("设置", onClick = onOpenSettings)
            }
        }

        // ---------- 退出登录 ----------
        Card(Modifier.fillMaxWidth()) {
            Box(
                Modifier
                    .fillMaxWidth()
                    .clickable { confirmLogout = true }
                    .padding(16.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    "退出登录",
                    color = MaterialTheme.colorScheme.error,
                    fontWeight = FontWeight.Medium,
                )
            }
        }
    }

    if (confirmLogout) {
        AlertDialog(
            onDismissRequest = { confirmLogout = false },
            title = { Text("退出登录") },
            text = { Text("退出后需要重新登录才能生成新计划。已经存好的计划和打卡记录不会被删除。") },
            confirmButton = {
                TextButton(onClick = {
                    confirmLogout = false
                    vm.logout()
                }) { Text("退出", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = {
                TextButton(onClick = { confirmLogout = false }) { Text("取消") }
            },
        )
    }
}

/** 「我的」页里的一行入口 */
@Composable
private fun MeRow(
    label: String,
    tail: String? = null,
    onClick: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 15.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))

        if (tail != null) {
            Text(
                tail,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.size(6.dp))
        }

        Icon(
            Icons.AutoMirrored.Filled.KeyboardArrowRight,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(20.dp),
        )
    }
}