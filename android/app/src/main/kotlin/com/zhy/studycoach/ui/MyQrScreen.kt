package com.zhy.studycoach.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zhy.studycoach.data.QrRules

/**
 * 我的二维码。
 *
 * 内容就是 SC:{学习号}，对方用「扫一扫」扫这张图就能加你。
 * 学习号是从 /api/me/profile 拿的，拿不到就给提示并允许重试。
 */
@Composable
fun MyQrScreen(
    vm: AppVm,
    onOpenScan: () -> Unit = {},
) {
    LaunchedEffect(Unit) { vm.loadProfile() }

    val profile = vm.profile
    val code = profile?.code.orEmpty()
    val name = profile?.displayName ?: vm.nickname

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Card(Modifier.fillMaxWidth()) {
            Column(
                Modifier.fillMaxWidth().padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                when {
                    vm.profileLoading && code.isBlank() -> {
                        Spacer(Modifier.height(40.dp))
                        CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 2.dp)
                        Spacer(Modifier.height(12.dp))
                        Text("正在读取学习号…", style = MaterialTheme.typography.bodySmall)
                        Spacer(Modifier.height(40.dp))
                    }

                    code.isBlank() -> {
                        Spacer(Modifier.height(20.dp))
                        Text("学习号没取到", fontWeight = FontWeight.Medium)
                        Text(
                            vm.profileError ?: "检查一下网络，再点重试",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.error,
                            textAlign = TextAlign.Center,
                        )
                        Spacer(Modifier.height(10.dp))
                        Button(onClick = { vm.loadProfile(force = true) }) { Text("重试") }
                        Spacer(Modifier.height(20.dp))
                    }

                    else -> {
                        // 白底把二维码托出来，避免深色主题下扫不出来
                        Box(
                            Modifier
                                .clip(RoundedCornerShape(12.dp))
                                .background(androidx.compose.ui.graphics.Color.White)
                                .padding(12.dp),
                        ) {
                            QrImage(content = QrRules.encode(code), size = 210.dp)
                        }

                        Spacer(Modifier.height(16.dp))

                        Text(name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Medium)
                        Text(
                            "学习号 $code",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }

        Spacer(Modifier.height(16.dp))

        Button(onClick = onOpenScan, modifier = Modifier.fillMaxWidth()) {
            Text("扫一扫，加别人")
        }

        if (code.isNotBlank()) {
            Spacer(Modifier.height(16.dp))
            Text(
                "让对方用「扫一扫」扫这张图，或者直接把学习号 $code 念给他。",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        if (code.isNotBlank()) {
            Spacer(Modifier.height(6.dp))
            Text(
                "二维码只包含你的学习号，不含手机号和任何账号信息。",
                fontSize = 11.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}