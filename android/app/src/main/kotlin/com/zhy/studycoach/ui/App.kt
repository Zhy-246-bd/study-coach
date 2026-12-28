package com.zhy.studycoach.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.List
import androidx.compose.material.icons.filled.Person
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Snackbar
import androidx.compose.material3.Surface
import androidx.compose.material3.TextButton
import androidx.compose.ui.Alignment
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.sp
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zhy.studycoach.R
import com.zhy.studycoach.ui.theme.StudyCoachTheme

/**
 * 「我的」页下面的二级页面。
 * 用简单的状态机，不引入 Navigation 库 —— 层级只有一层，够用就好。
 */
private enum class MePage { Root, PetChat, Profile, Buddies, Chat, BuddyProfile, Qr, Scan, Stats, Settings }

@Composable
fun StudyCoachApp(vm: AppVm = viewModel()) {
    // 外观设置：只分浅色 / 深色，不再跟随系统
    val darkTheme = vm.settings.theme == "dark"

    StudyCoachTheme(darkTheme = darkTheme) {
        if (!vm.loggedIn) {
            LoginScreen(vm)
            return@StudyCoachTheme
        }

        // 底部导航当前选中项：0 今天 / 1 计划 / 2 搭子 / 3 我的
        var tab by remember { mutableStateOf(0) }
        // 「我的」页的滚动位置：进入设置等二级页再返回时保留
        val meScroll = androidx.compose.foundation.rememberScrollState()

        // 进入主界面后同步一次云端：补推离线期间的打卡、拉网页端新建的计划。
        // 用 loggedIn 做 key：刚登录完成的那一刻也要拉一次，
        // 否则新登录的用户本地是空的，云端已有的计划不会下来。
        LaunchedEffect(vm.loggedIn) {
            if (vm.loggedIn) {
                vm.refresh()
                vm.syncAll(silent = true)
                // 先把计划同步排在前面，档案/建议/搭子等预加载等它结束再做；
                // 否则登录后会同时发六七个接口，计划列表反而被拖慢。
                var waited = 0
                while (vm.syncing && waited < 8_000) {
                    kotlinx.coroutines.delay(120)
                    waited += 120
                }
                vm.loadProfile(force = true)
                vm.loadProfileStats()
                vm.loadAdvice()
                vm.pullSettings()
                // 提前把搭子页数据装好，点进「搭子」时不用再等一轮网络
                vm.loadBuddies()
                vm.loadCoStudy()
            }
        }

        // 「我的」页内部的二级页面
        var mePage by remember { mutableStateOf(MePage.Root) }
        // 设置页内部的二级分组（null = 设置首页）
        var settingsSection by remember { mutableStateOf<String?>(null) }

        // 当前正在聊天的搭子
        var chatWith by remember { mutableStateOf<com.zhy.studycoach.data.Buddy?>(null) }
        // 当前正在看的搭子主页
        var profileWith by remember { mutableStateOf<com.zhy.studycoach.data.Buddy?>(null) }

        // 正在看详情的计划；非 null 时「计划」标签显示详情页
        var detailPlan by remember { mutableStateOf<com.zhy.studycoach.data.PlanRecord?>(null) }

        // 计划详情页时，返回键回到计划列表
        BackHandler(enabled = tab == 1 && detailPlan != null) {
            detailPlan = null
        }

        // 设置二级页时，返回键先回设置首页
        BackHandler(enabled = mePage == MePage.Settings && settingsSection != null) {
            settingsSection = null
        }

        // 二级页面时，返回键先回到「我的」主页
        BackHandler(enabled = mePage != MePage.Root && settingsSection == null) {
            mePage = MePage.Root
        }

        // 专注页全屏显示时，隐藏底部导航，返回键退出专注
        var focusOpen by remember { mutableStateOf(false) }

        BackHandler(enabled = focusOpen) {
            focusOpen = false
        }

        // App 启动时恢复上次没结束的会话（异常退出后回来还能接着计时）
        LaunchedEffect(Unit) {
            vm.restoreFocus()
            if (vm.focus != null) focusOpen = true
        }

        if (focusOpen) {
            // 专注页：全屏、沉浸，不显示底部导航
            FocusScreen(vm = vm, onExit = { focusOpen = false })
            return@StudyCoachTheme
        }

        // 卷卷刚说的话（打卡完成 / 主动提醒）：自动弹出气泡，几秒后收起
        LaunchedEffect(vm.petPoke, vm.petLine) {
            val line = vm.petLine
            if (line != null) {
                vm.petOpen = true
                vm.petExpanded = false
                kotlinx.coroutines.delay(9000)
                if (vm.petLine == line) {
                    vm.clearPetLine()
                    vm.petOpen = false
                }
            }
        }

        // 卷卷和确认弹窗都浮在 Scaffold 之上
        Box(Modifier.fillMaxSize()) {
            Scaffold(
            bottomBar = {
                // 底部四栏：今天 / 计划 / 搭子 / 我的
                // （搭子原来藏在「我的」二级页里，现在提到一级入口）
                val labels = listOf("今天", "计划", "搭子", "我的")
                // 用自己画的矢量图标（Material icons-core 里没有「搭子」）
                val icons = listOf<@Composable () -> Unit>(
                    { Icon(painterResource(R.drawable.ic_today), contentDescription = null) },
                    { Icon(painterResource(R.drawable.ic_plans), contentDescription = null) },
                    { Icon(painterResource(R.drawable.ic_buddies), contentDescription = null) },
                    { Icon(painterResource(R.drawable.ic_me), contentDescription = null) },
                )

                NavigationBar(
                    containerColor = MaterialTheme.colorScheme.surface,
                    tonalElevation = 0.dp,
                ) {
                    labels.forEachIndexed { i, label ->
                        NavigationBarItem(
                            selected = tab == i,
                            onClick = {
                                tab = i
                                mePage = MePage.Root   // 切回底部 tab 时重置二级页
                            },
                            icon = { icons[i]() },
                            label = { Text(label, fontSize = 12.sp) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = MaterialTheme.colorScheme.primary,
                                selectedTextColor = MaterialTheme.colorScheme.primary,
                                indicatorColor = MaterialTheme.colorScheme.primaryContainer,
                                unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant,
                            ),
                        )
                    }
                }
            },
        ) { pad ->
            // 键盘已由系统 adjustResize 收缩窗口；这里不再重复 imePadding，
            // 否则输入框会被顶到屏幕中间，下方空出一大块。
            Box(Modifier.padding(pad)) {
                when (tab) {
                    0 -> TodayScreen(
                        vm = vm,
                        onStartFocus = { task, planTitle ->
                            vm.focusTask = task
                            vm.focusTaskPlanTitle = planTitle
                            focusOpen = true
                        },
                        onOpenFocusFree = {
                            vm.focusTask = null
                            vm.focusTaskPlanTitle = ""
                            focusOpen = true
                        },
                    )
                    1 -> {
                        val dp = detailPlan
                        // 用 vm.plans 里的最新对象：改任务/改标题/同步后旧对象不会变
                        val fresh = dp?.let { d -> vm.plans.firstOrNull { it.id == d.id } }
                        if (fresh != null) {
                            Column(Modifier.fillMaxSize()) {
                                SubPageScaffold("计划详情", onBack = { detailPlan = null }) {
                                    PlanDetailScreen(vm, fresh)
                                }
                            }
                        } else {
                            PlansScreen(vm, onOpenDetail = { detailPlan = it })
                        }
                    }
                    2 -> {
                        // 搭子：一级入口
                        when (mePage) {
                            MePage.Chat -> SubPageScaffold(
                                chatWith?.name?.ifBlank { "聊天" } ?: "聊天",
                                onBack = { mePage = MePage.Buddies },
                            ) {
                                ChatScreen(vm, chatWith, onOpenProfile = {
                                    profileWith = chatWith
                                    mePage = MePage.BuddyProfile
                                })
                            }
                            MePage.BuddyProfile -> SubPageScaffold(
                                profileWith?.name?.ifBlank { "主页" } ?: "主页",
                                onBack = { mePage = if (chatWith != null) MePage.Chat else MePage.Buddies },
                            ) {
                                BuddyProfileScreen(
                                    vm = vm,
                                    buddy = profileWith,
                                    onOpenChat = { mePage = MePage.Chat },
                                )
                            }
                            else -> BuddiesScreen(
                                vm = vm,
                                onOpenChat = { buddy ->
                                    chatWith = buddy
                                    tab = 2
                                    mePage = MePage.Chat
                                },
                            )
                        }
                    }
                    else -> when (mePage) {
                        MePage.Root -> MeScreen(
                            vm = vm,
                            onOpenPet = { mePage = MePage.PetChat },
                            onOpenQr = { mePage = MePage.Qr },
                            onOpenScan = { mePage = MePage.Scan },
                            onOpenBuddies = { mePage = MePage.Buddies },
                            onOpenProfile = { mePage = MePage.Profile },
                            onOpenStats = { mePage = MePage.Stats },
                            onOpenSettings = { mePage = MePage.Settings },
                            scrollState = meScroll,
                        )
                        MePage.PetChat -> SubPageScaffold("和卷卷说说", onBack = { mePage = MePage.Root }) {
                            PetChatScreen(vm)
                        }
                        MePage.Profile -> SubPageScaffold("编辑资料", onBack = { mePage = MePage.Root }) {
                            ProfileEditScreen(vm)
                        }
                        MePage.Buddies -> SubPageScaffold("学习搭子", onBack = { mePage = MePage.Root }) {
                            BuddiesScreen(
                                vm = vm,
                                onOpenChat = { buddy ->
                                    chatWith = buddy
                                    mePage = MePage.Chat
                                },
                            )
                        }
                        MePage.Chat -> SubPageScaffold(
                            chatWith?.name?.ifBlank { "聊天" } ?: "聊天",
                            onBack = { mePage = MePage.Buddies },
                        ) {
                            ChatScreen(vm, chatWith, onOpenProfile = {
                                profileWith = chatWith
                                mePage = MePage.BuddyProfile
                            })
                        }
                        MePage.BuddyProfile -> SubPageScaffold(
                            profileWith?.name?.ifBlank { "主页" } ?: "主页",
                            onBack = { mePage = if (chatWith != null) MePage.Chat else MePage.Buddies },
                        ) {
                            BuddyProfileScreen(
                                vm = vm,
                                buddy = profileWith,
                                onOpenChat = { mePage = MePage.Chat },
                            )
                        }
                        MePage.Qr -> SubPageScaffold("我的二维码", onBack = { mePage = MePage.Root }) {
                            MyQrScreen(vm, onOpenScan = { mePage = MePage.Scan })
                        }
                        MePage.Scan -> SubPageScaffold("扫一扫", onBack = { mePage = MePage.Root }) {
                            ScanScreen(vm, onDone = { mePage = MePage.Buddies })
                        }
                        MePage.Stats -> SubPageScaffold("学习数据", onBack = { mePage = MePage.Root }) {
                            StatsScreen(vm)
                        }
                        MePage.Settings -> SubPageScaffold(
                            title = when (settingsSection) {
                                "account" -> "账户"
                                "study" -> "学习偏好"
                                "pet" -> "卷卷"
                                "appearance" -> "外观"
                                "privacy" -> "隐私"
                                "data" -> "数据管理"
                                "about" -> "关于"
                                else -> "设置"
                            },
                            onBack = {
                                if (settingsSection != null) settingsSection = null
                                else mePage = MePage.Root
                            },
                        ) {
                            SettingsScreen(
                                vm = vm,
                                section = settingsSection,
                                onSection = { settingsSection = it },
                            )
                        }
                    }
                }
            }
/* ---------- 卷卷：站在右下角的猫头鹰 ---------- */
            //
            // 只在主界面显示：
            //   - 专注页已经全屏返回了，不会走到这
            //   - 用户主动隐藏后不显示
            //   - 位置避开底部导航；在「今天」页再往上抬，
            //     让最后一个任务行的打卡框和专注按钮不被压住
            if (!vm.petFabHidden && mePage == MePage.Root) {
                val adviceLine = vm.advice?.let { it.title.ifBlank { it.body } }.orEmpty()

                Box(
                    Modifier
                        .align(Alignment.BottomEnd)
                        .padding(
                            end = 10.dp,
                            bottom = if (tab == 0) 108.dp else 86.dp,
                        ),
                ) {
                    Column(
                        horizontalAlignment = Alignment.End,
                        verticalArrangement = Arrangement.Bottom,
                    ) {
                        if (vm.petOpen) {
                            PetBubble(
                                line = vm.petLine ?: vm.advice?.body ?: "有什么要问的，直接说。",
                                advice = if (vm.petLine != null) null else vm.advice,
                                expanded = vm.petExpanded,
                                onExpand = { vm.petExpanded = true },
                                onAction = { type, a ->
                                    val act = a.actions.firstOrNull()
                                    if (type == "open_plan") {
                                        act?.planId?.let { pid ->
                                            vm.plans.firstOrNull { it.id == pid }?.let {
                                                tab = 1
                                                detailPlan = it
                                            }
                                        }
                                        vm.petOpen = false
                                    } else if (act?.type == "focus_task" && act.index != null && act.planId != null) {
                                        val plan = vm.plans.firstOrNull { it.id == act.planId }
                                        val day = act.date ?: com.zhy.studycoach.data.Store.today()
                                        vm.focusTask = plan?.let {
                                            vm.store.tasksOn(it, day).firstOrNull { t -> t.index == act.index }
                                        }
                                        vm.focusTaskPlanTitle = plan?.title ?: ""
                                        focusOpen = true
                                        vm.petOpen = false
                                    } else if (act != null && act.planId != null) {
                                        vm.previewChange(act.type, act.planId)
                                        vm.petOpen = false
                                    }
                                },
                                onOpenChat = {
                                    tab = 3
                                    mePage = MePage.PetChat
                                    vm.petOpen = false
                                },
                                onDismiss = { vm.petOpen = false; vm.clearPetLine() },
                                modifier = Modifier.padding(bottom = 6.dp),
                            )
                        } else if (adviceLine.isNotBlank() && tab == 0) {
                            // 收起态：一行小气泡，放在猫头鹰上方。
                            // 列表底部已经留了 96dp 空白，不会压住说明文字。
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = MaterialTheme.colorScheme.surface,
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                                shadowElevation = 2.dp,
                                modifier = Modifier
                                    .widthIn(max = 204.dp)
                                    .padding(bottom = 6.dp)
                                    .clickable { vm.petOpen = true; vm.petExpanded = false },
                            ) {
                                Text(
                                    adviceLine,
                                    fontSize = 13.sp,
                                    lineHeight = 16.sp,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                                )
                            }
                        }

                        PetOwl(
                            visible = true,
                            hasAdvice = vm.advice != null,
                            expanded = vm.petOpen,
                            onClick = {
                                vm.petOpen = !vm.petOpen
                                if (!vm.petOpen) { vm.petExpanded = false; vm.clearPetLine() }
                            },
                        )
                    }
                }
            }
        }

        /* ---------- 调整确认弹窗 ---------- */
        //
        // 涉及改计划的操作都在这里过一遍：
        // 摊开改了什么、影响哪几天、时长怎么变，
        // 用户点「就这么改」才真的落库。
        vm.pendingChange?.let { pc ->
            PlanChangeDialog(
                preview = pc,
                busy = vm.changeBusy,
                onConfirm = { vm.applyChange() },
                onCancel = { vm.cancelChange() },
            )
        }

        /* ---------- 调整结果提示 ---------- */
        vm.changeMessage?.let { msg ->
            // 6 秒后自动收起，避免一直挡着
            LaunchedEffect(msg) {
                kotlinx.coroutines.delay(6000)
                vm.clearChangeMessage()
            }
            Box(Modifier.align(Alignment.BottomCenter).padding(16.dp)) {
                Snackbar(
                    modifier = Modifier.padding(top = 28.dp),
                    action = if (vm.undoable != null) {
                        { TextButton(onClick = { vm.undoChange() }) { Text("撤销") } }
                    } else null,
                ) { Text(msg) }
                // 右上角小叉：立即关掉提示
                Text(
                    "✕",
                    fontSize = 15.sp,
                    color = MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(end = 2.dp)
                        .clickable { vm.clearChangeMessage() }
                        .padding(6.dp),
                )
            }
        }
        /* ---------- 通用提示（搭子/同步等操作结果） ---------- */
        vm.toastMsg?.let { msg ->
            LaunchedEffect(msg) {
                kotlinx.coroutines.delay(2800)
                if (vm.toastMsg == msg) vm.toastMsg = null
            }
            Snackbar(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(16.dp)
                    .padding(bottom = if (vm.changeMessage != null) 72.dp else 0.dp),
            ) { Text(msg) }
        }
        }
    }
}
