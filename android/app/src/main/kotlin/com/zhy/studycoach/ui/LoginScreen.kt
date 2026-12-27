package com.zhy.studycoach.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp

/**
 * 登录页。
 *
 * 注意两个坑（之前踩过）：
 *  1. 键盘弹出来会盖住登录按钮，所以整页要能滚动，并加 imePadding 让内容顶上去
 *  2. 键盘上的"完成"要能直接提交，不然用户找不到按钮
 */
@Composable
fun LoginScreen(vm: AppVm) {
    var phone by remember { mutableStateOf("") }
    // 按实际背景亮度选文字色（和 Surface 的背景一致，不依赖系统主题开关）
    val bgColor = MaterialTheme.colorScheme.background
    val darkBg = (bgColor.red * 0.299f + bgColor.green * 0.587f + bgColor.blue * 0.114f) < 0.5f
    val ink = if (darkBg) androidx.compose.ui.graphics.Color(0xFFF2F5F1) else androidx.compose.ui.graphics.Color(0xFF1F251F)
    val inkSoft = if (darkBg) androidx.compose.ui.graphics.Color(0xFFB8C2B9) else androidx.compose.ui.graphics.Color(0xFF4A544B)
    val onPrimary = androidx.compose.ui.graphics.Color(0xFFFFFFFF)

    var password by remember { mutableStateOf("") }

    val canSubmit = !vm.loading && phone.length == 11 && password.isNotBlank()

    fun submit() {
        if (canSubmit) vm.login(phone, password)
    }

    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
      Column(
        Modifier
            .fillMaxSize()
            // 键盘弹出时把内容顶上去，保证登录按钮不被盖住
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(28.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
      ) {
        Text("学习教练", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold, color = ink)
        Text(
            "登录一次用来调用 AI 生成计划。计划和打卡都保存在手机本地。",
            style = MaterialTheme.typography.bodySmall,
            color = inkSoft,
            modifier = Modifier.padding(top = 8.dp, bottom = 24.dp),
        )

        OutlinedTextField(
            value = phone,
            onValueChange = { phone = it.filter { c -> c.isDigit() }.take(11) },
            label = { Text("手机号", color = inkSoft) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(
                keyboardType = KeyboardType.Phone,
                imeAction = ImeAction.Next,
            ),
            modifier = Modifier.fillMaxWidth(),
        )

        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            label = { Text("密码", color = inkSoft) },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(
                keyboardType = KeyboardType.Password,
                // 键盘右下角直接是"完成"，按了等于点登录
                imeAction = ImeAction.Done,
            ),
            keyboardActions = androidx.compose.foundation.text.KeyboardActions(
                onDone = { submit() },
            ),
            modifier = Modifier.fillMaxWidth().padding(top = 10.dp),
        )

        if (vm.error != null) {
            Card(Modifier.padding(top = 12.dp)) {
                Text(
                    vm.error!!,
                    color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                )
            }
        }

        Button(
            onClick = { submit() },
            enabled = canSubmit,
            modifier = Modifier.fillMaxWidth().padding(top = 16.dp),
        ) {
            Text(if (vm.loading) "登录中…" else "登录", color = onPrimary)
        }

        if (vm.loading) CircularProgressIndicator(Modifier.padding(top = 12.dp))
    }
    }
}