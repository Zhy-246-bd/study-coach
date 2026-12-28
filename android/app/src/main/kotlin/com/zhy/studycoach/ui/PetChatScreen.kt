package com.zhy.studycoach.ui

import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.Surface
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * 跟卷卷说话。
 *
 * 流程：发一句 → 服务端解析意图 → 回一句话。
 * 如果要改计划，会给一段"要我改吗"的确认；点确认才真的执行（POST /api/pet/act）。
 * autoApply 为 true 的（比如"每天改成2小时"）直接执行并显示结果。
 */
@Composable
fun PetChatScreen(vm: AppVm) {
    var draft by remember { mutableStateOf("") }
    val listState = rememberLazyListState()
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()

    // 选一个课件（.pptx / .pdf），读出字节交给 vm 去解析并发送
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null && !vm.petChatSending) {
            scope.launch {
                try {
                    val resolver = ctx.contentResolver
                    var name = "课件"
                    resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                        ?.use { c ->
                            if (c.moveToFirst()) {
                                val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                                if (idx >= 0) {
                                    c.getString(idx)?.takeIf { it.isNotBlank() }?.let { name = it }
                                }
                            }
                        }
                    val mime = resolver.getType(uri)
                        ?: if (name.endsWith(".pdf", true)) "application/pdf"
                        else "application/vnd.openxmlformats-officedocument.presentationml.presentation"
                    val bytes = withContext(Dispatchers.IO) {
                        resolver.openInputStream(uri)?.use { it.readBytes() }
                    } ?: throw IllegalStateException("读不到这个文件")
                    vm.sendPetCourseware(name, bytes, mime)
                } catch (e: Exception) {
                    vm.petChatError = e.message ?: "读不到这个文件"
                }
            }
        }
    }

    // 有新的对话内容就滚到底
    LaunchedEffect(vm.petChatTurns.size, vm.petChatPending) {
        val total = vm.petChatTurns.size + if (vm.petChatPending != null) 1 else 0
        if (total > 0) listState.animateScrollToItem(total - 1)
    }

    Column(Modifier.fillMaxSize()) {
        // ---------- 对话区 ----------
        Box(Modifier.weight(1f).fillMaxWidth()) {
            if (vm.petChatTurns.isEmpty() && vm.petChatPending == null) {
                Column(
                    Modifier.fillMaxSize().padding(32.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                ) {
                    Text("和卷卷说说", fontWeight = FontWeight.Medium)
                    Spacer(Modifier.size(8.dp))
                    Text(
                        "比如「每天只能学一小时」「我想加一个复习计划」。加计划时卷卷会先问清天数、每天多久、薄弱点，也可以把课件（.pptx / .pdf）直接发给它。",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.size(16.dp))
                    // 现成的例子，点一下就发
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(
                            "每天只能学一小时",
                            "听力更要紧",
                            "最近任务太多了",
                        ).forEach { sample ->
                            OutlinedButton(onClick = { vm.sendPetMessage(sample) }) {
                                Text(sample, fontSize = 14.sp)
                            }
                        }
                    }
                }
            } else {
                LazyColumn(
                    state = listState,
                    modifier = Modifier.fillMaxSize().padding(horizontal = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = 12.dp),
                ) {
                    itemsIndexed(vm.petChatTurns) { index, turn ->
                        when (turn) {
                            is PetTurn.Mine -> Bubble(turn.text, mine = true)
                            is PetTurn.Reply -> Bubble(turn.text, mine = false)
                            is PetTurn.Note -> NoteRow(turn.text, turn.ok)
                            is PetTurn.Confirm -> ConfirmCard(
                                summary = turn.summary,
                                onYes = { vm.confirmPetAction() },
                                onNo = { vm.declinePetAction() },
                            )
                        }
                    }

                    if (vm.petChatPending != null) {
                        item {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                CircularProgressIndicator(Modifier.size(14.dp), strokeWidth = 2.dp)
                                Spacer(Modifier.size(8.dp))
                                Text(
                                    "卷卷正在想…",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
            }
        }

        // ---------- 错误 ----------
        vm.petChatError?.let { msg ->
            Text(
                msg,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
            )
        }

        HorizontalDivider()

        // ---------- 快捷操作 ----------
        // 一句话能说清楚的事做成 chip，点一下直接发
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 6.dp)
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            val chips = listOf(
                "分析最近一周",
                "最近太累，少一点",
                "重新安排剩余任务",
                "每天改成 2 小时",
                "截止日期延后一周",
            )
            chips.forEach { label ->
                Surface(
                    shape = RoundedCornerShape(999.dp),
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    modifier = Modifier.clickable(enabled = !vm.petChatSending) {
                        vm.sendPetMessage(label)
                    },
                ) {
                    Text(
                        label,
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                    )
                }
            }
        }

        // ---------- 输入区 ----------
        // 主界面外层的 Box 已经统一处理键盘 imePadding，这里不能再加一次，
        // 否则输入框会被键盘顶到屏幕中间（上面空出一大块）。
        Column(Modifier.fillMaxWidth()) {
            // 发课件 + 建计划进度
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                TextButton(
                    enabled = !vm.petChatSending,
                    onClick = {
                        picker.launch(
                            arrayOf(
                                "application/pdf",
                                "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                            ),
                        )
                    },
                ) {
                    Text(
                        if (vm.petChatSending) "处理中…" else "📎 发课件（.pptx / .pdf）",
                        fontSize = 13.sp,
                    )
                }
                vm.petChatDraftNotice?.let { notice ->
                    Text(
                        notice,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 2,
                        modifier = Modifier.weight(1f),
                    )
                }
            }

            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                verticalAlignment = Alignment.Bottom,
            ) {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { if (it.length <= 200) draft = it },
                    placeholder = { Text("跟卷卷说点什么…", style = MaterialTheme.typography.bodyMedium) },
                    maxLines = 4,
                    shape = RoundedCornerShape(20.dp),
                    modifier = Modifier.weight(1f),
                )

                Spacer(Modifier.size(8.dp))

                FilledIconButton(
                    enabled = !vm.petChatSending && draft.isNotBlank(),
                    onClick = {
                        val text = draft.trim()
                        if (text.isNotEmpty()) {
                            vm.sendPetMessage(text)
                            draft = ""
                        }
                    },
                ) {
                    if (vm.petChatSending) {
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
}

/** 对话气泡 */
@Composable
private fun Bubble(text: String, mine: Boolean) {
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start,
    ) {
        Box(
            Modifier
                .widthIn(max = 280.dp)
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
                text,
                style = MaterialTheme.typography.bodyMedium,
                color = if (mine) MaterialTheme.colorScheme.onPrimary
                else MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

/** 系统提示（比如"已经改好了"） */
@Composable
private fun NoteRow(text: String, ok: Boolean) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
        Text(
            text,
            style = MaterialTheme.typography.bodySmall,
            color = if (ok) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error,
            modifier = Modifier
                .clip(RoundedCornerShape(8.dp))
                .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f))
                .padding(horizontal = 10.dp, vertical = 6.dp),
        )
    }
}

/** 改计划的确认卡片 */
@Composable
private fun ConfirmCard(summary: String, onYes: () -> Unit, onNo: () -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp)) {
            Text("要这么办吗", fontWeight = FontWeight.Medium, style = MaterialTheme.typography.bodyMedium)
            Spacer(Modifier.size(6.dp))
            Text(
                summary,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.size(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                TextButton(onClick = onNo) { Text("算了") }
                Button(onClick = onYes) { Text("确认") }
            }
        }
    }
}