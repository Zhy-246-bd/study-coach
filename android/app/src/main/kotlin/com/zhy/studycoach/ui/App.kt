package com.zhy.studycoach.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.List
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zhy.studycoach.ui.theme.StudyCoachTheme

private data class Tab(val label: String, val icon: @Composable () -> Unit)

@Composable
fun StudyCoachApp(vm: AppVm = viewModel()) {
    StudyCoachTheme {
        if (!vm.loggedIn) {
            LoginScreen(vm)
            return@StudyCoachTheme
        }

        var tab by remember { mutableStateOf(0) }

        val tabs = listOf(
            Tab("今天") { Icon(Icons.Filled.Star, contentDescription = null) },
            Tab("计划") { Icon(Icons.Filled.List, contentDescription = null) },
            Tab("统计") { Icon(Icons.Filled.DateRange, contentDescription = null) },
            Tab("设置") { Icon(Icons.Filled.Settings, contentDescription = null) },
        )

        Scaffold(
            bottomBar = {
                NavigationBar {
                    tabs.forEachIndexed { i, t ->
                        NavigationBarItem(
                            selected = tab == i,
                            onClick = { tab = i },
                            icon = t.icon,
                            label = { Text(t.label) },
                        )
                    }
                }
            },
        ) { pad ->
            Box(Modifier.padding(pad)) {
                when (tab) {
                    0 -> TodayScreen(vm)
                    1 -> PlansScreen(vm)
                    2 -> StatsScreen(vm)
                    else -> SettingsScreen(vm)
                }
            }
        }
    }
}
