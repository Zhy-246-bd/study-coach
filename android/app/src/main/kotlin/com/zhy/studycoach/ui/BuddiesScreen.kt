package com.zhy.studycoach.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zhy.studycoach.data.Buddy

/**
 * 学习搭子首页（底部导航第 3 个入口）。
 *
 * 信息层级：
 *   1. 顶部：我的搭子码 + 加搭子
 *   2. 正在学习（优先展示）
 *   3. 待处理邀请（别人想加你）
 *   4. 我的搭子（点进聊天；右上角「⋯」看详情/解除）
 *   5. 我发出的邀请（可撤回）
 *   6. 空 / 加载 / 异常状态
 */
@Composable
fun BuddiesScreen(
    vm: AppVm,
    onOpenChat: (Buddy) -> Unit = {},
) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version
    LaunchedEffect(Unit) {
        vm.loadBuddies()
        vm.loadCoStudy()
        vm.loadMyMoments()
    }

    var adding by remember { mutableStateOf(false) }
    var input by remember { mutableStateOf("") }
    var confirmRemove by remember { mutableStateOf<Buddy?>(null) }
    var detailOf by remember { mutableStateOf<Buddy?>(null) }

    val list = vm.buddies
    val studying = list.buddies.filter { it.studying }
    val cs = vm.coStudyHome

    LazyColumn(
        Modifier.fillMaxSize().padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(top = 8.dp, bottom = 160.dp),
    ) {
        /* ---------- 顶部：我的搭子码 + 加搭子 ---------- */
        item {
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text(
                        "学习搭子",
                        fontSize = 22.sp,
                        fontWeight = FontWeight.SemiBold,
                        letterSpacing = (-0.3).sp,
                    )
                    if (list.code.isNotBlank()) {
                        Text(
                            "我的搭子码 ${list.code}",
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 2.dp),
                        )
                    }
                }
                TextButton(onClick = { vm.copyBuddyCode() }) { Text("复制码", fontSize = 14.sp) }
                TextButton(
                    onClick = { adding = !adding },
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                    modifier = Modifier.height(36.dp),
                ) { Text(if (adding) "收起" else "＋ 加搭子", fontSize = 13.sp, color = MaterialTheme.colorScheme.primary) }
            }
        }

        /* ---------- 加搭子面板 ---------- */
        if (adding) {
            item {
                Card(
                    shape = RoundedCornerShape(14.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                ) {
                    Column(Modifier.padding(14.dp)) {
                        Text(
                            "输入对方的 6 位搭子码，或手机号",
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Spacer(Modifier.height(8.dp))
                        OutlinedTextField(
                            value = input,
                            onValueChange = { v -> input = v.filter { it.isDigit() }.take(11) },
                            label = { Text("搭子码 / 手机号") },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(
                                keyboardType = KeyboardType.Number,
                                imeAction = ImeAction.Done,
                            ),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Spacer(Modifier.height(8.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            TextButton(onClick = { adding = false; input = "" }) { Text("取消") }
                            Button(
                                enabled = !vm.buddiesLoading && (input.length == 11 || input.length == 6),
                                onClick = {
                                    vm.inviteBuddy(input) { ok -> if (ok) { input = ""; adding = false } }
                                },
                            ) { Text(if (vm.buddiesLoading) "发送中…" else "发送邀请") }
                        }
                        vm.buddiesError?.let {
                            Text(
                                it,
                                fontSize = 13.sp,
                                color = MaterialTheme.colorScheme.error,
                                modifier = Modifier.padding(top = 4.dp),
                            )
                        }
                    }
                }
            }
        }

        /* ---------- 加载 / 错误 ---------- */
        if (vm.buddiesLoading && list.buddies.isEmpty() && list.incoming.isEmpty()) {
            item {
                Box(Modifier.fillMaxWidth().padding(28.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(Modifier.size(26.dp), strokeWidth = 2.dp)
                }
            }
        }
        if (!adding) {
            vm.buddiesError?.let { msg ->
                item { ErrorBar(msg) { vm.buddiesError = null } }
            }
        }

        /* ---------- 一起学习（共同自习） ---------- */
        if (cs != null) {
            val active = cs.optJSONObject("coStudy")
            val pending = cs.optJSONArray("pending")
            val outgoing = cs.optJSONArray("outgoing")
            val hasAny = active != null ||
                (pending != null && pending.length() > 0) ||
                (outgoing != null && outgoing.length() > 0)
            if (hasAny) {
                item {
                    Card(
                        shape = RoundedCornerShape(14.dp),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    ) {
                        Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("一起学习", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            if (active != null) {
                                val myId = vm.profile?.id.orEmpty().ifBlank { vm.remote.myUserId.takeIf { it.isNotBlank() } ?: "" }
                                val otherId = if (active.optString("from_id") == myId) active.optString("to_id") else active.optString("from_id")
                                val otherName = list.buddies.firstOrNull { it.userId == otherId }?.name ?: "搭子"
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text("正在和 $otherName 一起自习", fontSize = 14.sp, color = MaterialTheme.colorScheme.primary, modifier = Modifier.weight(1f))
                                    TextButton(onClick = { vm.endCoStudy(otherId, active.optString("id")) }) { Text("结束") }
                                }
                            }
                            if (pending != null) {
                                for (i in 0 until pending.length()) {
                                    val o = pending.optJSONObject(i)
                                    if (o != null) {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Text("${o.optString("name").ifBlank { "搭子" }} 邀请你一起自习", fontSize = 14.sp, modifier = Modifier.weight(1f))
                                            TextButton(onClick = { vm.respondCoStudy(o.optString("fromId"), o.optString("id"), false) }) { Text("婉拒") }
                                            Button(onClick = { vm.respondCoStudy(o.optString("fromId"), o.optString("id"), true) }) { Text("接受") }
                                        }
                                    }
                                }
                            }
                            if (outgoing != null) {
                                for (i in 0 until outgoing.length()) {
                                    val o = outgoing.optJSONObject(i)
                                    if (o != null) {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Text("已邀请 ${o.optString("name").ifBlank { "搭子" }} 一起自习，等对方回应", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
                                            TextButton(onClick = { vm.loadCoStudy() }) { Text("刷新") }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        /* ---------- 我的学习日常 ---------- */
        item { MyMomentsCard(vm) }
        /* ---------- 顶部汇总：待处理邀请 + 未读消息 ---------- */
        if (list.incoming.isNotEmpty() || list.unreadTotal > 0 || studying.isNotEmpty()) {
            item {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.55f))
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    val parts = buildList {
                        if (list.incoming.isNotEmpty()) add("待处理邀请 ${list.incoming.size}")
                        if (list.unreadTotal > 0) add("未读消息 ${list.unreadTotal}")
                        if (studying.isNotEmpty()) add("${studying.size} 人在学")
                    }
                    Text(
                        parts.joinToString(" · "),
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }

        /* ---------- 待处理邀请 ---------- */
        if (list.incoming.isNotEmpty()) {
            item { SectionTitle("待处理邀请 · ${list.incoming.size}") }
            items(list.incoming, key = { "in-${it.id}" }) { b ->
                Card(
                    shape = RoundedCornerShape(14.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                ) {
                    Row(
                        Modifier.fillMaxWidth().padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Avatar(name = b.name.ifBlank { "?" }, avatar = b.avatar, size = 40.dp)
                        Spacer(Modifier.width(10.dp))
                        Column(Modifier.weight(1f)) {
                            Text(b.name.ifBlank { "未命名" }, fontSize = 14.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(
                                "想和你互相监督着学",
                                fontSize = 13.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        val busy = vm.busyBuddyId == b.id
                        TextButton(enabled = !busy, onClick = { vm.decideBuddy(b.id, "reject") }) {
                            Text("拒绝", fontSize = 14.sp)
                        }
                        Button(
                            enabled = !busy,
                            onClick = { vm.decideBuddy(b.id, "accept") },
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp),
                            modifier = Modifier.height(36.dp),
                        ) { Text(if (busy) "…" else "同意", fontSize = 13.sp) }
                    }
                }
            }
        }

        /* ---------- 我的搭子 ---------- */
        item { SectionTitle("我的搭子 · ${list.buddies.size}") }

        if (list.buddies.isEmpty() && !vm.buddiesLoading) {
            item {
                Card(
                    shape = RoundedCornerShape(14.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                ) {
                    Column(
                        Modifier.fillMaxWidth().padding(28.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text("还没有搭子", fontWeight = FontWeight.Medium)
                        Spacer(Modifier.height(6.dp))
                        Text(
                            "把上面的搭子码发给朋友，或者输入对方的码加一个",
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                        )
                    }
                }
            }
        }

        items(list.buddies, key = { "b-${it.id}" }) { b ->
            val isStudying = b.studying
            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
            ) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clickable { onOpenChat(b) }
                        .padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box {
                        if (isStudying) {
                            Box(
                                Modifier
                                    .size(46.dp)
                                    .clip(CircleShape)
                                    .background(MaterialTheme.colorScheme.primaryContainer),
                                contentAlignment = Alignment.Center,
                            ) { }
                        }
                        Avatar(
                            name = b.name.ifBlank { "?" },
                            avatar = b.avatar,
                            size = 44.dp,
                            modifier = (if (isStudying) Modifier.padding(2.dp).size(40.dp) else Modifier)
                                .clickable { detailOf = b },
                        )
                        if (b.unread > 0) {
                            Box(
                                Modifier
                                    .align(Alignment.TopEnd)
                                    .background(MaterialTheme.colorScheme.error, CircleShape)
                                    .padding(horizontal = 5.dp, vertical = 1.dp),
                            ) {
                                Text(
                                    if (b.unread > 99) "99+" else "${b.unread}",
                                    color = MaterialTheme.colorScheme.onError,
                                    fontSize = 10.sp,
                                )
                            }
                        }
                    }
                    Spacer(Modifier.width(10.dp))

                    Column(Modifier.weight(1f)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                b.name.ifBlank { "未命名" },
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Medium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f, fill = false),
                            )
                            if (isStudying) {
                                Spacer(Modifier.width(6.dp))
                                Surface(
                                    shape = RoundedCornerShape(4.dp),
                                    color = MaterialTheme.colorScheme.primaryContainer,
                                ) {
                                    Text(
                                        if (b.studyingPaused) "暂停中" else "学习中",
                                        fontSize = 10.sp,
                                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                                        modifier = Modifier.padding(horizontal = 5.dp, vertical = 1.dp),
                                    )
                                }
                            }
                        }
                        Text(
                            b.preview,
                            fontSize = 13.sp,
                            color = if (isStudying) MaterialTheme.colorScheme.primary
                            else MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(top = 1.dp),
                        )
                    }

                    // 行内两个动作：一起学（邀请共同自习）+ 发消息（进聊天）
                    Column(horizontalAlignment = Alignment.End) {
                        TextButton(
                            onClick = { vm.inviteCoStudy(b.userId) },
                            contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp),
                            modifier = Modifier.height(32.dp),
                        ) { Text("一起学", fontSize = 14.sp, color = MaterialTheme.colorScheme.primary) }
                        TextButton(
                            onClick = { onOpenChat(b) },
                            contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp),
                            modifier = Modifier.height(32.dp),
                        ) { Text("发消息", fontSize = 14.sp, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    }
                }
            }
        }

        /* ---------- 发出的邀请（可撤回） ---------- */
        if (list.outgoing.isNotEmpty()) {
            item { SectionTitle("等待对方同意 · ${list.outgoing.size}") }
            items(list.outgoing, key = { "out-${it.id}" }) { b ->
                Card(
                    shape = RoundedCornerShape(14.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                ) {
                    Row(
                        Modifier.fillMaxWidth().padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Avatar(name = b.name.ifBlank { "?" }, avatar = b.avatar, size = 36.dp)
                        Spacer(Modifier.width(10.dp))
                        Text(b.name.ifBlank { "对方" }, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        Text(
                            "还没回复",
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        TextButton(
                            enabled = vm.busyBuddyId != b.id,
                            onClick = { vm.cancelInvite(b.id) },
                        ) { Text("撤回", fontSize = 14.sp) }
                    }
                }
            }
        }

        /* ---------- 提示 ---------- */
        item {
            Text(
                "搭子只能看到你允许看的内容（在设置 → 隐私里控制）。",
                fontSize = 13.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp, start = 2.dp),
            )
        }
    }

    /* ---------- 弹窗：解除确认 ---------- */
    confirmRemove?.let { b ->
        AlertDialog(
            onDismissRequest = { confirmRemove = null },
            title = { Text("解除搭子") },
            text = { Text("解除后你们看不到对方的打卡情况了。聊天记录也会一起清掉。") },
            confirmButton = {
                TextButton(onClick = {
                    vm.removeBuddy(b.id)
                    confirmRemove = null
                    detailOf = null
                }) { Text("解除", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmRemove = null }) { Text("取消") } },
        )
    }

    /* ---------- 弹窗：搭子详情 ---------- */
    detailOf?.let { b ->
        BuddyDetailDialog(
            vm = vm,
            buddy = b,
            onDismiss = { detailOf = null; vm.closeBuddyDetail() },
            onOpenChat = { detailOf = null; onOpenChat(b) },
            onRemove = { confirmRemove = b },
        )
    }
}

/* ---------------- 小组件 ---------------- */

@Composable
private fun SectionTitle(text: String) {
    Text(
        text,
        fontSize = 13.sp,
        fontWeight = FontWeight.Medium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(start = 2.dp, top = 8.dp),
    )
}



/** 搭子详情弹窗（受隐私设置约束：statusHidden/hoursHidden） */
@Composable
private fun BuddyDetailDialog(
    vm: AppVm,
    buddy: Buddy,
    onDismiss: () -> Unit,
    onOpenChat: () -> Unit,
    onRemove: () -> Unit,
) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version
    LaunchedEffect(buddy.userId) { vm.openBuddyDetail(buddy.userId) }
    val detail = vm.buddyDetail

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Avatar(name = buddy.name.ifBlank { "?" }, avatar = buddy.avatar, size = 28.dp)
                Spacer(Modifier.width(8.dp))
                Text(buddy.name.ifBlank { "搭子" }, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            }
        },
        text = {
            Column {
                if (vm.buddyDetailLoading || detail == null) {
                    Text("加载中…", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else {
                    val statusHidden = detail.optBoolean("statusHidden", false)
                    val hoursHidden = detail.optBoolean("hoursHidden", false)
                    val studied = detail.isNull("studying").not() && detail.optJSONObject("studying") != null

                    Text(
                        if (statusHidden) "对方关闭了学习状态展示"
                        else if (studied) "正在学习 · " + detail.optJSONObject("studying")?.optInt("minutes", 0) + " 分钟"
                        else "现在没有在学习",
                        fontSize = 13.sp,
                        color = if (studied && !statusHidden) MaterialTheme.colorScheme.primary
                        else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(10.dp))

                    if (!statusHidden) {
                        Row(Modifier.fillMaxWidth()) {
                            DetailStat(Modifier.weight(1f), "${detail.optInt("todayDone")}/${detail.optInt("todayTotal")}", "今日完成")
                            DetailStat(
                                Modifier.weight(1f),
                                if (hoursHidden) "—" else "${detail.optDouble("todayHours", 0.0)} h",
                                "今日时长",
                            )
                            DetailStat(Modifier.weight(1f), "${detail.optInt("streak")}", "连续天数")
                        }
                    } else {
                        Text("学习数据已隐藏", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }

                    if (!detail.optString("code").isBlank()) {
                        Spacer(Modifier.height(8.dp))
                        Text(
                            "搭子码 " + detail.optString("code"),
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    if (detail.optString("lastTask").isNotBlank()) {
                        Spacer(Modifier.height(6.dp))
                        Text(
                            "最近完成：" + detail.optString("lastTask"),
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onOpenChat) { Text("去聊天") }
        },
        dismissButton = {
            Row {
                TextButton(onClick = onRemove) {
                    Text("解除", color = MaterialTheme.colorScheme.error)
                }
                TextButton(onClick = onDismiss) { Text("关闭") }
            }
        },
    )
}

@Composable
private fun DetailStat(modifier: Modifier, value: String, label: String) {
    Column(modifier, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(value, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        Text(label, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
