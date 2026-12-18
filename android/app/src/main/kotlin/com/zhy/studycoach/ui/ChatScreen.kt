package com.zhy.studycoach.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zhy.studycoach.data.Buddy
import com.zhy.studycoach.data.ChatRules
import com.zhy.studycoach.data.Message

/**
 * 和某个搭子的一对一聊天。
 *
 * 左上角返回回搭子列表；消息按时间正序，自己的靠右、对方的靠左。
 */
@Composable
fun ChatScreen(
    vm: AppVm,
    peer: Buddy?,
) {
    val peerUserId = peer?.userId.orEmpty()
    val myId = vm.profile?.id.orEmpty().ifBlank { vm.remote.myUserId.takeIf { it.isNotBlank() } ?: "" }

    var draft by remember { mutableStateOf("") }
    val listState = rememberLazyListState()

    // 进入页面时拉一次消息
    LaunchedEffect(peerUserId) {
        if (peerUserId.isNotBlank()) vm.openChat(peerUserId)
    }

    // 有新消息就滚到底
    LaunchedEffect(vm.messages.size) {
        if (vm.messages.isNotEmpty()) {
            listState.animateScrollToItem(vm.messages.lastIndex)
        }
    }

    Column(Modifier.fillMaxSize()) {
        // ---------- 对方信息条 ----------
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Avatar(name = peer?.name.orEmpty().ifBlank { "?" }, avatar = "", size = 34.dp)
            Spacer(Modifier.size(10.dp))
            Column {
                Text(
                    peer?.name.orEmpty().ifBlank { "搭子" },
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Medium,
                )
                if (!peer?.stateCn.isNullOrBlank()) {
                    Text(
                        peer.stateCn,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
        HorizontalDivider()

        // ---------- 消息区 ----------
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                vm.chatLoading && vm.messages.isEmpty() -> Box(
                    Modifier.fillMaxSize(),
                    contentAlignment = Alignment.Center,
                ) { CircularProgressIndicator(Modifier.size(26.dp), strokeWidth = 2.dp) }

                vm.messages.isEmpty() -> Column(
                    Modifier.fillMaxSize().padding(32.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                ) {
                    Text("还没有聊过", fontWeight = FontWeight.Medium)
                    Spacer(Modifier.size(6.dp))
                    Text(
                        "打个招呼，约着一起学",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }

                else -> LazyColumn(
                    state = listState,
                    modifier = Modifier.fillMaxSize().padding(horizontal = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = 12.dp),
                ) {
                    items(vm.messages, key = { it.id.ifBlank { it.text + it.at } }) { m ->
                        MessageBubble(message = m, mine = m.isMine(myId))
                    }
                }
            }
        }

        // ---------- 错误提示 ----------
        vm.chatError?.let { msg ->
            Text(
                msg,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
            )
        }

        HorizontalDivider()

        // ---------- 输入区 ----------
        Row(
            Modifier
                .fillMaxWidth()
                .imePadding()
                .navigationBarsPadding()
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.Bottom,
        ) {
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = ChatRules.clamp(it) },
                placeholder = { Text("说点什么…", style = MaterialTheme.typography.bodyMedium) },
                maxLines = 4,
                shape = RoundedCornerShape(20.dp),
                supportingText = if (draft.length > ChatRules.MAX - 30) {
                    { Text("${draft.length}/${ChatRules.MAX}") }
                } else null,
                modifier = Modifier.weight(1f),
            )

            Spacer(Modifier.size(8.dp))

            FilledIconButton(
                enabled = !vm.chatSending && ChatRules.canSend(draft),
                onClick = {
                    val text = draft
                    vm.sendMessage(text) { draft = "" }
                },
            ) {
                if (vm.chatSending) {
                    CircularProgressIndicator(
                        Modifier.size(16.dp),
                        strokeWidth = 2.dp,
                        color = MaterialTheme.colorScheme.onPrimary,
                    )
                } else {
                    Icon(
                        Icons.AutoMirrored.Filled.Send,
                        contentDescription = "发送",
                        modifier = Modifier.size(18.dp),
                    )
                }
            }
        }
    }
}

/** 一条消息气泡 */
@Composable
private fun MessageBubble(message: Message, mine: Boolean) {
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start,
    ) {
        Column(
            horizontalAlignment = if (mine) Alignment.End else Alignment.Start,
        ) {
            Box(
                Modifier
                    .widthIn(max = 260.dp)
                    .clip(
                        RoundedCornerShape(
                            topStart = 14.dp,
                            topEnd = 14.dp,
                            bottomStart = if (mine) 14.dp else 4.dp,
                            bottomEnd = if (mine) 4.dp else 14.dp,
                        ),
                    )
                    .background(
                        if (mine) MaterialTheme.colorScheme.primary
                        else MaterialTheme.colorScheme.surfaceVariant,
                    )
                    .padding(horizontal = 12.dp, vertical = 8.dp),
            ) {
                Text(
                    message.text,
                    style = MaterialTheme.typography.bodyMedium,
                    color = if (mine) MaterialTheme.colorScheme.onPrimary
                    else MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            formatTime(message.at)?.let { t ->
                Text(
                    t,
                    style = MaterialTheme.typography.labelSmall,
                    fontSize = 10.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 2.dp, start = 4.dp, end = 4.dp),
                )
            }
        }
    }
}

/**
 * 把 ISO 时间戳格式化成「今天 14:05」或「12-10 14:05」。
 * 解析失败就返回 null，不显示时间。
 */
internal fun formatTime(raw: String): String? {
    if (raw.isBlank()) return null
    return runCatching {
        // 服务端是 2026-12-11T06:12:33.123Z 这种
        val instant = java.time.Instant.parse(raw)
        val zone = java.time.ZoneId.systemDefault()
        val dt = instant.atZone(zone)
        val today = java.time.LocalDate.now(zone)
        val hm = "%02d:%02d".format(dt.hour, dt.minute)
        if (dt.toLocalDate() == today) "今天 $hm"
        else "%02d-%02d %s".format(dt.monthValue, dt.dayOfMonth, hm)
    }.getOrNull()
}