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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zhy.studycoach.data.Buddy

/**
 * 学习搭子列表页。
 *
 * 三块内容：
 *  1. 有人想加你（可同意 / 拒绝）
 *  2. 我的搭子（点进去聊天）
 *  3. 我发出去还没被同意的邀请
 */
@Composable
fun BuddiesScreen(
    vm: AppVm,
    onOpenChat: (Buddy) -> Unit = {},
) {
    LaunchedEffect(Unit) { vm.loadBuddies() }

    var adding by remember { mutableStateOf(false) }
    var input by remember { mutableStateOf("") }
    var confirmRemove by remember { mutableStateOf<Buddy?>(null) }

    val list = vm.buddies

    LazyColumn(
        Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // ---------- 加搭子按钮 ----------
        item {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Button(onClick = { adding = !adding }) {
                    Text(if (adding) "收起" else "+ 加搭子")
                }
            }
        }

        // ---------- 加搭子面板 ----------
        if (adding) {
            item {
                Card {
                    Column(Modifier.padding(16.dp)) {
                        Text(
                            "输入对方的手机号，或 6 位学习号",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Spacer(Modifier.height(10.dp))

                        OutlinedTextField(
                            value = input,
                            onValueChange = { v -> input = v.filter { it.isDigit() }.take(11) },
                            label = { Text("手机号 / 学习号") },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(
                                keyboardType = KeyboardType.Number,
                                imeAction = ImeAction.Done,
                            ),
                            modifier = Modifier.fillMaxWidth(),
                        )

                        Spacer(Modifier.height(10.dp))

                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            TextButton(onClick = { adding = false; input = "" }) { Text("取消") }
                            Button(
                                enabled = vm.buddiesLoading.not() &&
                                    (input.length == 11 || input.length == 6),
                                onClick = {
                                    vm.inviteBuddy(input) { ok ->
                                        if (ok) {
                                            input = ""
                                            adding = false
                                        }
                                    }
                                },
                            ) {
                                Text(if (vm.buddiesLoading) "发送中…" else "发送邀请")
                            }
                        }

                        vm.buddiesError?.let {
                            Text(
                                it,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.error,
                                modifier = Modifier.padding(top = 6.dp),
                            )
                        }
                    }
                }
            }
        }

        // ---------- 加载状态 ----------
        if (vm.buddiesLoading && list.buddies.isEmpty() && list.incoming.isEmpty()) {
            item {
                Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 2.dp)
                }
            }
        }

        // ---------- 错误提示 ----------
        if (!adding) {
            vm.buddiesError?.let { msg ->
                item { ErrorBar(msg) { vm.buddiesError = null } }
            }
        }

        // ---------- 有人想加你 ----------
        if (list.incoming.isNotEmpty()) {
            item {
                Text(
                    "有人想加你",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
            }
            items(list.incoming, key = { "in-${it.id}" }) { b ->
                Card {
                    Row(
                        Modifier.fillMaxWidth().padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Avatar(name = b.name.ifBlank { "?" }, avatar = "", size = 40.dp)
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text(b.name.ifBlank { "未命名" }, fontWeight = FontWeight.Medium)
                            Text(
                                "想和你互相监督着学",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        val busy = vm.busyBuddyId == b.id
                        TextButton(
                            enabled = !busy,
                            onClick = { vm.decideBuddy(b.id, "reject") },
                        ) { Text("拒绝") }
                        Button(
                            enabled = !busy,
                            onClick = { vm.decideBuddy(b.id, "accept") },
                        ) { Text(if (busy) "…" else "同意") }
                    }
                }
            }
        }

        // ---------- 我的搭子 ----------
        item {
            Text(
                "我的搭子",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
        }

        if (list.buddies.isEmpty() && !vm.buddiesLoading) {
            item {
                Card {
                    Column(
                        Modifier.fillMaxWidth().padding(28.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text(
                            "还没有搭子",
                            fontWeight = FontWeight.Medium,
                        )
                        Spacer(Modifier.height(6.dp))
                        Text(
                            "加上一个，互相看得见对方今天做到哪",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }

        items(list.buddies, key = { "b-${it.id}" }) { b ->
            Card {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clickable { onOpenChat(b) }
                        .padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    BuddyAvatar(name = b.name.ifBlank { "?" }, unread = b.unread)
                    Spacer(Modifier.width(12.dp))

                    Column(Modifier.weight(1f)) {
                        Text(
                            b.name.ifBlank { "未命名" },
                            fontWeight = FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            b.preview,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }

                    TextButton(onClick = { confirmRemove = b }) {
                        Text("解除", fontSize = 12.sp, color = MaterialTheme.colorScheme.error)
                    }
                }
            }
        }

        // ---------- 发出的邀请 ----------
        if (list.outgoing.isNotEmpty()) {
            item {
                Text(
                    "等待对方同意",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
            }
            items(list.outgoing, key = { "out-${it.id}" }) { b ->
                Card {
                    Row(
                        Modifier.fillMaxWidth().padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Avatar(name = b.name.ifBlank { "?" }, avatar = "", size = 36.dp)
                        Spacer(Modifier.width(12.dp))
                        Text(
                            b.name.ifBlank { "对方" },
                            modifier = Modifier.weight(1f),
                        )
                        Text(
                            "还没回复",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
    }

    // 解除确认
    confirmRemove?.let { b ->
        AlertDialog(
            onDismissRequest = { confirmRemove = null },
            title = { Text("解除搭子") },
            text = { Text("解除后你们看不到对方的打卡情况了。聊天记录也会一起清掉。") },
            confirmButton = {
                TextButton(onClick = {
                    vm.removeBuddy(b.id)
                    confirmRemove = null
                }) { Text("解除", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = {
                TextButton(onClick = { confirmRemove = null }) { Text("取消") }
            },
        )
    }
}

/** 带未读数角标的头像 */
@Composable
private fun BuddyAvatar(name: String, unread: Int) {
    Box {
        Avatar(name = name, avatar = "", size = 44.dp)

        if (unread > 0) {
            Box(
                Modifier
                    .align(Alignment.TopEnd)
                    .background(MaterialTheme.colorScheme.error, CircleShape)
                    .padding(horizontal = 5.dp, vertical = 1.dp),
            ) {
                Text(
                    if (unread > 99) "99+" else "$unread",
                    color = MaterialTheme.colorScheme.onError,
                    fontSize = 10.sp,
                )
            }
        }
    }
}