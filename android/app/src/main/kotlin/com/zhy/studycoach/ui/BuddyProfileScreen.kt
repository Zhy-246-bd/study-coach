package com.zhy.studycoach.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zhy.studycoach.data.Buddy

/**
 * 搭子主页：从聊天页点对方头像进来。
 *
 * 显示对方公开的学习状态和日常（7 天有效）；
 * 可以一起学习（发起/接受/结束共同自习）、拍一拍、发消息，也能在这里发自己的日常。
 */
@Composable
fun BuddyProfileScreen(
    vm: AppVm,
    buddy: Buddy?,
    onOpenChat: () -> Unit = {},
) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version
    val userId = buddy?.userId.orEmpty()

    LaunchedEffect(userId) {
        if (userId.isNotBlank()) {
            vm.openBuddyDetail(userId)
            vm.loadCoStudy()
        }
    }

    val detail = vm.buddyDetail
    val name = buddy?.name.orEmpty()
        .ifBlank { detail?.optString("name").orEmpty() }
        .ifBlank { "搭子" }
    val avatar = buddy?.avatar.orEmpty()
        .ifBlank { detail?.optString("avatar").orEmpty() }

    // 共同自习状态：进行中 / 待我接受 / 等待对方
    val cs = vm.coStudyHome
    val active = cs?.optJSONObject("coStudy")
    val activeForThis = active != null &&
        (active.optString("from_id") == userId || active.optString("to_id") == userId)
    val activeId = active?.optString("id").orEmpty()

    var incomingId by remember { mutableStateOf("") }
    cs?.optJSONArray("pending")?.let { arr ->
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            if (o.optString("fromId") == userId) incomingId = o.optString("id")
        }
    }
    var outgoingId by remember { mutableStateOf("") }
    cs?.optJSONArray("outgoing")?.let { arr ->
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            if (o.optString("toId") == userId) outgoingId = o.optString("id")
        }
    }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Card(shape = RoundedCornerShape(14.dp)) {
            Column(Modifier.fillMaxWidth().padding(16.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Avatar(name = name, avatar = avatar, size = 64.dp)
                    Spacer(Modifier.width(14.dp))
                    Column(Modifier.weight(1f)) {
                        Text(name, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
                        if (!buddy?.stateCn.isNullOrBlank()) {
                            Text(
                                buddy.stateCn,
                                fontSize = 13.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }

                Spacer(Modifier.height(12.dp))

                if (vm.buddyDetailLoading && detail == null) {
                    Text(
                        "加载中…",
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                } else if (detail != null) {
                    val statusHidden = detail.optBoolean("statusHidden", false)
                    val hoursHidden = detail.optBoolean("hoursHidden", false)
                    val studyingObj = detail.optJSONObject("studying")

                    Text(
                        if (statusHidden) "对方关闭了学习状态展示"
                        else if (studyingObj != null) "正在学习 · ${studyingObj.optInt("minutes", 0)} 分钟"
                        else "现在没有在学习",
                        fontSize = 13.sp,
                        color = if (studyingObj != null && !statusHidden) MaterialTheme.colorScheme.primary
                        else MaterialTheme.colorScheme.onSurfaceVariant,
                    )

                    if (!statusHidden) {
                        Spacer(Modifier.height(10.dp))
                        Row(Modifier.fillMaxWidth()) {
                            ProfileStat(
                                Modifier.weight(1f),
                                "${detail.optInt("todayDone")}/${detail.optInt("todayTotal")}",
                                "今日完成",
                            )
                            ProfileStat(
                                Modifier.weight(1f),
                                if (hoursHidden) "—" else "${detail.optDouble("todayHours", 0.0)} h",
                                "今日时长",
                            )
                            ProfileStat(
                                Modifier.weight(1f),
                                "${detail.optInt("streak")}",
                                "连续天数",
                            )
                        }
                    } else {
                        Spacer(Modifier.height(6.dp))
                        Text(
                            "学习数据已隐藏",
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }

                    val code = detail.optString("code")
                    if (code.isNotBlank()) {
                        Spacer(Modifier.height(8.dp))
                        Text(
                            "搭子码 $code",
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    val lastTask = detail.optString("lastTask")
                    if (lastTask.isNotBlank()) {
                        Spacer(Modifier.height(4.dp))
                        Text(
                            "最近完成：$lastTask",
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }

                Spacer(Modifier.height(14.dp))

                // ---------- 一起学习 ----------
                if (activeForThis) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            "一起自习中",
                            fontSize = 14.sp,
                            color = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.weight(1f),
                        )
                        OutlinedButton(onClick = { vm.endCoStudy(userId, activeId) }) {
                            Text("结束")
                        }
                    }
                } else if (incomingId.isNotBlank()) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            "$name 邀请你一起自习",
                            fontSize = 14.sp,
                            modifier = Modifier.weight(1f),
                        )
                        TextButton(onClick = { vm.respondCoStudy(userId, incomingId, false) }) {
                            Text("婉拒")
                        }
                        Button(onClick = { vm.respondCoStudy(userId, incomingId, true) }) {
                            Text("接受")
                        }
                    }
                } else if (outgoingId.isNotBlank()) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            "已邀请一起自习，等对方回应",
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.weight(1f),
                        )
                        TextButton(onClick = { vm.loadCoStudy() }) { Text("刷新") }
                    }
                } else {
                    Button(
                        onClick = { vm.inviteCoStudy(userId) },
                        modifier = Modifier.fillMaxWidth(),
                        enabled = userId.isNotBlank(),
                    ) { Text("一起学习") }
                }

                Spacer(Modifier.height(8.dp))

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = onOpenChat, modifier = Modifier.weight(1f)) {
                        Text("发消息")
                    }
                    OutlinedButton(
                        onClick = { vm.nudgeBuddy(userId) },
                        enabled = !vm.nudging && userId.isNotBlank(),
                        modifier = Modifier.weight(1f),
                    ) { Text(if (vm.nudging) "…" else "拍一拍") }
                }
            }
        }

        // ---------- TA 的日常 ----------
        Card(shape = RoundedCornerShape(14.dp)) {
            Column(Modifier.fillMaxWidth().padding(14.dp)) {
                BuddyMomentsBlock(vm)
            }
        }

        // ---------- 我的日常（方便在这里直接发） ----------
        MyMomentsCard(vm)
    }
}

@Composable
private fun ProfileStat(modifier: Modifier, value: String, label: String) {
    Column(modifier, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(value, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        Text(label, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
