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
import androidx.compose.ui.Modifier
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zhy.studycoach.ui.theme.StudyCoachTheme

/**
 * 「我的」页下面的二级页面。
 * 用简单的状态机，不引入 Navigation 库 —— 层级只有一层，够用就好。
 */
private enum class MePage { Root, Pet, PetChat, Profile, Buddies, Chat, Qr, Scan, Stats, Settings }

@Composable
fun StudyCoachApp(vm: AppVm = viewModel()) {
    StudyCoachTheme {
        if (!vm.loggedIn) {
            LoginScreen(vm)
            return@StudyCoachTheme
        }

        // 底部导航当前选中项：0 今天 / 1 计划 / 2 统计 / 3 我的
        var tab by remember { mutableStateOf(0) }

        // 进入主界面后同步一次云端：补推离线期间的打卡、拉网页端新建的计划。
        // 用 loggedIn 做 key：刚登录完成的那一刻也要拉一次，
        // 否则新登录的用户本地是空的，云端已有的计划不会下来。
        LaunchedEffect(vm.loggedIn) {
            if (vm.loggedIn) {
                vm.refresh()
                vm.syncAll(silent = true)
            }
        }

        // 「我的」页内部的二级页面
        var mePage by remember { mutableStateOf(MePage.Root) }

        // 当前正在聊天的搭子
        var chatWith by remember { mutableStateOf<com.zhy.studycoach.data.Buddy?>(null) }

        // 正在看详情的计划；非 null 时「计划」标签显示详情页
        var detailPlan by remember { mutableStateOf<com.zhy.studycoach.data.PlanRecord?>(null) }

        // 计划详情页时，返回键回到计划列表
        BackHandler(enabled = tab == 1 && detailPlan != null) {
            detailPlan = null
        }

        // 二级页面时，返回键先回到「我的」主页
        BackHandler(enabled = mePage != MePage.Root) {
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

        Scaffold(
            bottomBar = {
                // 统计并到「计划」页里了，底部只留三个
                val labels = listOf("今天", "计划", "我的")
                val icons = listOf<@Composable () -> Unit>(
                    { Icon(Icons.Filled.Star, contentDescription = null) },
                    { Icon(Icons.Filled.List, contentDescription = null) },
                    { Icon(Icons.Filled.Person, contentDescription = null) },
                )

                NavigationBar {
                    labels.forEachIndexed { i, label ->
                        NavigationBarItem(
                            selected = tab == i,
                            onClick = {
                                tab = i
                                mePage = MePage.Root   // 切回底部 tab 时重置二级页
                            },
                            icon = { icons[i]() },
                            label = { Text(label) },
                        )
                    }
                }
            },
        ) { pad ->
            // imePadding：键盘弹出时整体上移，避免输入框/按钮被盖住
            Box(Modifier.padding(pad).imePadding()) {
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
                        if (dp != null && vm.plans.any { it.id == dp.id }) {
                            Column(Modifier.fillMaxSize()) {
                                SubPageScaffold("计划详情", onBack = { detailPlan = null }) {
                                    PlanDetailScreen(vm, dp)
                                }
                            }
                        } else {
                            PlansScreen(vm, onOpenDetail = { detailPlan = it })
                        }
                    }
                    else -> when (mePage) {
                        MePage.Root -> MeScreen(
                            vm = vm,
                            onOpenPet = { mePage = MePage.Pet },
                            onOpenQr = { mePage = MePage.Qr },
                            onOpenScan = { mePage = MePage.Scan },
                            onOpenBuddies = { mePage = MePage.Buddies },
                            onOpenProfile = { mePage = MePage.Profile },
                            onOpenStats = { mePage = MePage.Stats },
                            onOpenSettings = { mePage = MePage.Settings },
                        )
                        MePage.Pet -> SubPageScaffold("卷卷", onBack = { mePage = MePage.Root }) {
                            PetScreen(vm, onOpenChat = { mePage = MePage.PetChat })
                        }
                        MePage.PetChat -> SubPageScaffold("和卷卷说说", onBack = { mePage = MePage.Pet }) {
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
                            ChatScreen(vm, chatWith)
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
                        MePage.Settings -> SubPageScaffold("设置", onBack = { mePage = MePage.Root }) {
                            SettingsScreen(vm)
                        }
                    }
                }
            }
        }
    }
}