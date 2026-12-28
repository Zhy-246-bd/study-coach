package com.zhy.studycoach.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zhy.studycoach.data.AppSettings
import com.zhy.studycoach.data.Store

/**
 * 设置页（7 组）。
 *
 * 分组：账户 / 学习偏好 / 卷卷 / 外观 / 数据管理 / 关于
 * 每项改动都立刻落本地（settings 表）并同步云端 /api/settings。
 */
@Composable
fun SettingsScreen(
    vm: AppVm,
    section: String? = null,
    onSection: (String?) -> Unit = {},
) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version
    val s = vm.settings

    // 进入设置页先拉一次云端设置（离线时拉不到就用本地缓存）
    LaunchedEffect(Unit) { vm.pullSettings() }

    var nickname by remember { mutableStateOf(vm.nickname) }
    var quietDialog by remember { mutableStateOf(false) }
    var remindDialog by remember { mutableStateOf(false) }
    var focusDialog by remember { mutableStateOf(false) }
    var budgetDialog by remember { mutableStateOf(false) }
    var memoryDialog by remember { mutableStateOf(false) }
    var exportToast by remember { mutableStateOf<String?>(null) }

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        if (section == null) {
            // ===== 设置首页：每个功能一个入口 =====
            SettingsCard {
                SettingsRow("账户", tail = vm.nickname, onClick = { onSection("account") })
                Divider()
                SettingsRow("学习偏好", tail = "每天 ${s.dailyBudget} 小时", onClick = { onSection("study") })
                Divider()
                SettingsRow("卷卷", tail = if (s.petProactive) "主动提醒" else "提醒关", onClick = { onSection("pet") })
                Divider()
                SettingsRow("外观", tail = themeLabel(s.theme), onClick = { onSection("appearance") })
                Divider()
                SettingsRow("隐私", tail = "搭子可见范围", onClick = { onSection("privacy") })
                Divider()
                SettingsRow("数据管理", tail = "导出 / 同步", onClick = { onSection("data") })
                Divider()
                SettingsRow("关于", tail = "v${appVersionName()}", onClick = { onSection("about") })
            }
            Spacer(Modifier.height(8.dp))
            Text(
                "点进去可以修改具体选项",
                fontSize = 13.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 8.dp, vertical = 8.dp),
            )
        } else {
            // ===== 二级页：只显示这一组 =====
            when (section) {
                "account" -> {
                    SettingsCard {
                        Row(
                            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Avatar(name = vm.nickname, size = 44.dp)
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text("昵称", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                OutlinedTextField(
                                    value = nickname,
                                    onValueChange = { nickname = it.take(16) },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                                    textStyle = MaterialTheme.typography.bodyMedium,
                                )
                            }
                            Spacer(Modifier.width(8.dp))
                            TextButton(
                                onClick = { vm.setName(nickname.trim()) },
                                enabled = nickname.trim().isNotEmpty() && nickname.trim() != vm.nickname,
                            ) { Text("保存", fontSize = 14.sp) }
                        }
                        Divider()
                        SettingsRow("账户信息", tail = vm.profile?.let { it.phone.ifBlank { it.code } } ?: "查看") {}
                        Divider()
                        SettingsRow("退出登录", tint = MaterialTheme.colorScheme.error) { vm.logout() }
                    }
                }

                "study" -> {
                    SettingsCard {
                        SettingsRow("每日学习目标", tail = "${s.dailyBudget} 小时", onClick = { budgetDialog = true })
                        Divider()
                        SettingsRow("学习提醒", tail = s.remindTime, onClick = { remindDialog = true })
                        Divider()
                        SettingsRow("专注时长", tail = "${s.focusMinutes} 分钟", onClick = { focusDialog = true })
                        Divider()
                        SettingsRow("休息时长", tail = "${s.breakMinutes} 分钟", onClick = {
                            val next = when (s.breakMinutes) { 5 -> 10; 10 -> 15; else -> 5 }
                            vm.updateSettings { it.copy(breakMinutes = next) }
                        })
                        Divider()
                        SwitchRow("专注音乐", vm.musicAuto, "进专注页自动放音乐（可随时关）") {
                            vm.setAutoMusic(it)
                        }
                    }
                }

                "pet" -> {
                    SettingsCard {
                        SwitchRow("主动提醒", s.petProactive, "学得久了、该开始了会提醒你") {
                            vm.updateSettings { s -> s.copy(petProactive = it) }
                        }
                        Divider()
                        SettingsRow("免打扰时段", tail = "%02d:00 - %02d:00".format(s.petQuietStart, s.petQuietEnd), onClick = { quietDialog = true })
                        Divider()
                        SwitchRow("悬浮显示", s.petFloat, "在首页等页面显示；设置页和专注页会自动收起") {
                            vm.updateSettings { s -> s.copy(petFloat = it) }
                        }
                        Divider()
                        SwitchRow("AI 记忆", s.petMemory, "让我记住你的学习习惯") {
                            vm.updateSettings { s -> s.copy(petMemory = it) }
                        }
                        Divider()
                        SettingsRow("查看 AI 记忆", tail = "看看卷卷记住了什么") {
                            vm.loadMemories(); memoryDialog = true
                        }
                        Divider()
                        SettingsRow("清空 AI 记忆", tint = MaterialTheme.colorScheme.error) { vm.forgetAllMemory() }
                    }
                }

                "appearance" -> {
                    SettingsCard {
                        Row(
                            Modifier.fillMaxWidth().padding(16.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("主题", fontSize = 15.sp, modifier = Modifier.weight(1f))
                            SegmentedTheme(
                                current = s.theme,
                                onPick = { vm.updateSettings { s -> s.copy(theme = it) } },
                            )
                        }
                    }
                }


                "privacy" -> {
                    SettingsCard {
                        SwitchRow("搭子能看到我的学习状态", s.showStatus, "是否在学、今天做了几项") {
                            vm.updateSettings { s -> s.copy(showStatus = it) }
                        }
                        Divider()
                        SwitchRow("搭子能看到学习时长", s.showHours, "今天学了多久") {
                            vm.updateSettings { s -> s.copy(showHours = it) }
                        }
                        Divider()
                        SwitchRow("搭子能看到我刚完成的任务", s.showTask, "具体任务内容（默认关）") {
                            vm.updateSettings { s -> s.copy(showTask = it) }
                        }
                    }
                }

                "data" -> {
                    SettingsCard {
                        SettingsRow(
                            "同步状态",
                            tail = vm.lastSync?.let {
                                if (it.ok) {
                                    val some = it.plansAdded > 0 || it.plansUpdated > 0 || it.plansRemoved > 0
                                    if (some) "已同步" else "已是最新"
                                } else "同步失败"
                            } ?: "还没同步",
                        ) { vm.syncAll() }
                        Divider()
                        SettingsRow("学习记录导出", tail = if (vm.exportBusy) "导出中…" else "JSON") {
                            vm.exportData { path -> exportToast = "已导出到 $path" }
                        }
                    }
                    vm.exportResult?.let { r ->
                        Text(
                            r,
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
                        )
                    }
                }

                "about" -> {
                    SettingsCard {
                        SettingsRow("版本", tail = "v${appVersionName()}") {}
                        Divider()
                        SettingsRow("问题反馈", tail = "联系开发者") {}
                    }
                    Spacer(Modifier.height(8.dp))
                    Text(
                        "卷卷伴学 · 数据存在手机本地，同步到云端后可跨设备使用",
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 8.dp),
                    )
                }
            }
        }
        // 同步提示放在底部，避免切换深浅色时顶部“已保存”突然出现把选项按钮挤下去
        vm.settingsSyncMsg?.takeIf { it.isNotBlank() }?.let { m ->
            Text(
                m,
                fontSize = 13.sp,
                color = if (m.contains("失败")) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,
                modifier = Modifier.padding(top = 8.dp, bottom = 4.dp),
            )
        }
        Spacer(Modifier.height(24.dp))
    }

    /* ---------- 弹窗 ---------- */
    if (memoryDialog) {
        MemoryDialog(vm = vm, onDismiss = { memoryDialog = false })
    }
    if (quietDialog) {
        QuietDialog(
            start = s.petQuietStart,
            end = s.petQuietEnd,
            onDismiss = { quietDialog = false },
            onConfirm = { a, b ->
                vm.updateSettings { it.copy(petQuietStart = a, petQuietEnd = b) }
                quietDialog = false
            },
        )
    }
    if (remindDialog) {
        TimeDialog(
            title = "学习提醒时间",
            current = s.remindTime,
            onDismiss = { remindDialog = false },
            onConfirm = { t ->
                vm.updateSettings { it.copy(remindTime = t) }
                remindDialog = false
            },
        )
    }
    if (focusDialog) {
        NumberDialog(
            title = "专注时长", unit = "分钟", current = s.focusMinutes,
            min = 5, max = 180, step = 5,
            onDismiss = { focusDialog = false },
            onConfirm = { v -> vm.updateSettings { it.copy(focusMinutes = v) }; focusDialog = false },
        )
    }
    if (budgetDialog) {
        NumberDialog(
            title = "每日学习目标", unit = "小时",
            current = s.dailyBudget.toInt().coerceAtLeast(1),
            min = 1, max = 16, step = 1,
            onDismiss = { budgetDialog = false },
            onConfirm = { v -> vm.updateSettings { it.copy(dailyBudget = v.toDouble()) }; budgetDialog = false },
        )
    }
}

/** 主题枚举 → 中文标签（设置首页摘要用） */
private fun themeLabel(key: String): String = when (key) {
    "dark" -> "深色"
    else -> "浅色"
}

/* ---------------- 小组件 ---------------- */

@Composable
private fun SectionTitle(text: String) {
    Text(
        text,
        fontSize = 13.sp,
        fontWeight = FontWeight.Medium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(start = 4.dp, top = 14.dp, bottom = 6.dp),
    )
}

@Composable
private fun SettingsCard(content: @Composable ColumnScope.() -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
    ) {
        Column(content = content)
    }
}

@Composable
private fun Divider() {
    HorizontalDivider(
        modifier = Modifier.padding(horizontal = 16.dp),
        thickness = 1.dp,
        color = MaterialTheme.colorScheme.outlineVariant,
    )
}

@Composable
private fun SettingsRow(
    label: String,
    tail: String? = null,
    tint: androidx.compose.ui.graphics.Color? = null,
    onClick: () -> Unit,
) {
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            label,
            fontSize = 15.sp,
            color = tint ?: MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.weight(1f),
        )
        if (tail != null) {
            Text(
                tail,
                fontSize = 13.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(Modifier.width(4.dp))
        }
        Icon(
            Icons.AutoMirrored.Filled.KeyboardArrowRight,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(18.dp),
        )
    }
}

@Composable
private fun SwitchRow(
    label: String,
    checked: Boolean,
    desc: String? = null,
    onChange: (Boolean) -> Unit,
) {
    // 整行可点（不只开关本身）
    Row(
        Modifier
            .fillMaxWidth()
            .toggleable(value = checked, role = Role.Switch, onValueChange = onChange)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(label, fontSize = 15.sp)
            if (desc != null) {
                // 说明文字加深一号：原来 onSurfaceVariant(灰) + 11sp 太淡太小
                Text(
                    desc,
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.68f),
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
        Switch(checked = checked, onCheckedChange = null)
    }
}

@Composable
private fun SegmentedTheme(current: String, onPick: (String) -> Unit) {
    val options = listOf("light" to "浅色", "dark" to "深色")
    Row(
        Modifier
            .clip(RoundedCornerShape(10.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .padding(3.dp),
    ) {
        options.forEach { (key, label) ->
            val on = current == key
            Box(
                Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .background(if (on) MaterialTheme.colorScheme.surface else androidx.compose.ui.graphics.Color.Transparent)
                    .clickable { onPick(key) }
                    .padding(horizontal = 10.dp, vertical = 6.dp),
            ) {
                Text(
                    label,
                    fontSize = 13.sp,
                    fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal,
                )
            }
        }
    }
}

/* ---------------- 弹窗 ---------------- */

@Composable
private fun TimeDialog(
    title: String,
    current: String,
    onDismiss: () -> Unit,
    onConfirm: (String) -> Unit,
) {
    var text by remember { mutableStateOf(current) }
    val valid = Regex("^([01]?\\d|2[0-3]):[0-5]\\d$").matches(text.trim())
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title, fontSize = 16.sp) },
        text = {
            Column {
                OutlinedTextField(
                    value = text,
                    onValueChange = { text = it.take(5) },
                    singleLine = true,
                    label = { Text("HH:MM") },
                    isError = !valid,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                )
                if (!valid) {
                    Text(
                        "格式是 08:30",
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.error,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                }
            }
        },
        confirmButton = {
            Button(onClick = {
                val t = text.trim()
                val hh = t.substringBefore(":").padStart(2, '0')
                onConfirm("$hh:${t.substringAfter(":")}")
            }, enabled = valid) { Text("保存") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } },
    )
}

@Composable
private fun QuietDialog(
    start: Int,
    end: Int,
    onDismiss: () -> Unit,
    onConfirm: (Int, Int) -> Unit,
) {
    var s by remember { mutableStateOf(start) }
    var e by remember { mutableStateOf(end) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("免打扰时段", fontSize = 16.sp) },
        text = {
            Column {
                Text(
                    "这段时间内卷卷不会主动提醒你",
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(12.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("从", fontSize = 14.sp, modifier = Modifier.width(28.dp))
                    Stepper((0..23), s) { s = it }
                    Text("到", fontSize = 14.sp, modifier = Modifier.padding(start = 12.dp, end = 8.dp))
                    Stepper((0..23), e) { e = it }
                }
                Spacer(Modifier.height(8.dp))
                Text(
                    if (s == e) "开始和结束一样 → 不生效"
                    else "跨零点的时段也支持（比如 23:00 → 07:00）",
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        confirmButton = {
            Button(onClick = { onConfirm(s, e) }, enabled = s != e) { Text("保存") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } },
    )
}

@Composable
private fun NumberDialog(
    title: String,
    current: Int,
    min: Int,
    max: Int,
    step: Int,
    unit: String = "",
    onDismiss: () -> Unit,
    onConfirm: (Int) -> Unit,
) {
    var v by remember { mutableStateOf(current) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title, fontSize = 16.sp) },
        text = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Stepper((min..max), v, step = step) { v = it }
                Spacer(Modifier.width(14.dp))
                Text("$v", fontSize = 24.sp, fontWeight = FontWeight.SemiBold)
                if (unit.isNotBlank()) {
                    Spacer(Modifier.width(3.dp))
                    Text(unit, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        },
        confirmButton = { Button(onClick = { onConfirm(v) }) { Text("保存") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } },
    )
}

/** 加减步进器 */
@Composable
private fun Stepper(range: IntRange, value: Int, step: Int = 1, onChange: (Int) -> Unit) {
    Row(
        Modifier
            .clip(RoundedCornerShape(8.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .padding(2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        TextButton(
            onClick = { onChange((value - step).coerceIn(range.first, range.last)) },
            contentPadding = PaddingValues(0.dp),
            modifier = Modifier.size(44.dp),
        ) { Text("-", fontSize = 20.sp) }
        Text(
            value.toString().padStart(2, '0'),
            fontSize = 17.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.width(42.dp),
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
        )
        TextButton(
            onClick = { onChange((value + step).coerceIn(range.first, range.last)) },
            contentPadding = PaddingValues(0.dp),
            modifier = Modifier.size(32.dp),
        ) { Text("+", fontSize = 16.sp) }
    }
}

/** 头像占位：首字色块（真头像用 Avatar 组件，这里带个 size 参数） */
@Composable
private fun Avatar(name: String, size: androidx.compose.ui.unit.Dp) {
    Box(
        Modifier
            .size(size)
            .clip(RoundedCornerShape(50))
            .background(MaterialTheme.colorScheme.primaryContainer),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            name.take(1).ifBlank { "学" },
            fontSize = (size.value / 2.4).sp,
            fontWeight = FontWeight.SemiBold,
            color = MaterialTheme.colorScheme.onPrimaryContainer,
        )
    }
}
/** 版本号：从 PackageManager 读，不依赖 BuildConfig（避免生成 Java 源文件） */
@Composable
private fun appVersionName(): String {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    return remember {
        runCatching {
            ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: "1.0"
        }.getOrDefault("1.0")
    }
}
/* ---------------- AI 记忆弹窗 ---------------- */

@Composable
private fun MemoryDialog(vm: AppVm, onDismiss: () -> Unit) {
    @Suppress("UNUSED_VARIABLE") val bump = vm.version
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("AI 记忆", fontSize = 16.sp) },
        text = {
            Column(Modifier.heightIn(max = 380.dp)) {
                if (vm.memoryLoading) {
                    Text("正在读…", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else if (vm.memories.isEmpty()) {
                    Text(
                        "卷卷还没有记住什么。多学几天，它会开始记录你的习惯。",
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        vm.memories.forEach { m ->
                            Row(
                                Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(Modifier.weight(1f)) {
                                    Text(
                                        "[" + m.label + "] " + m.text,
                                        fontSize = 13.sp,
                                        lineHeight = 18.sp,
                                    )
                                }
                                TextButton(
                                    onClick = { vm.forgetMemory(m.id) },
                                    contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp),
                                ) {
                                    Text("删除", fontSize = 14.sp, color = MaterialTheme.colorScheme.error)
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("关闭") } },
    )
}