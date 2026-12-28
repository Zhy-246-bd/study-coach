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
import androidx.compose.ui.unit.sp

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
    // 登录页固定白底深字（不依赖系统主题，永远看得清）
    val bg = androidx.compose.ui.graphics.Color(0xFFFBFAF7)
    val ink = androidx.compose.ui.graphics.Color(0xFF1F251F)
    val inkSoft = androidx.compose.ui.graphics.Color(0xFF4A544B)
    val onPrimary = androidx.compose.ui.graphics.Color(0xFFFFFFFF)

    var password by remember { mutableStateOf("") }
    // 登录 / 注册 两种模式
    var registerMode by remember { mutableStateOf(false) }

    val canSubmit = !vm.loading && phone.length == 11 && password.isNotBlank() && (!registerMode || password.length >= 6)

    fun submit() {
        if (!canSubmit) return
        if (registerMode) vm.register(phone, password) else vm.login(phone, password)
    }

    Surface(Modifier.fillMaxSize(), color = bg) {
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
            if (registerMode) "注册一个账号，计划和打卡会同步到云端。" else "登录一次用来调用 AI 生成计划。计划和打卡都保存在手机本地。",
            style = MaterialTheme.typography.bodySmall,
            color = inkSoft,
            modifier = Modifier.padding(top = 8.dp, bottom = 24.dp),
        )

        OutlinedTextField(
            textStyle = androidx.compose.ui.text.TextStyle(color = ink),
            colors = androidx.compose.material3.OutlinedTextFieldDefaults.colors(
                focusedTextColor = ink,
                unfocusedTextColor = ink,
                cursorColor = ink,
                focusedBorderColor = inkSoft,
                unfocusedBorderColor = inkSoft,
                focusedLabelColor = inkSoft,
                unfocusedLabelColor = inkSoft,
            ),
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
            textStyle = androidx.compose.ui.text.TextStyle(color = ink),
            colors = androidx.compose.material3.OutlinedTextFieldDefaults.colors(
                focusedTextColor = ink,
                unfocusedTextColor = ink,
                cursorColor = ink,
                focusedBorderColor = inkSoft,
                unfocusedBorderColor = inkSoft,
                focusedLabelColor = inkSoft,
                unfocusedLabelColor = inkSoft,
            ),
            value = password,
            onValueChange = { password = it },
            label = { Text(if (registerMode) "密码（至少 6 位）" else "密码", color = inkSoft) },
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
            Card(
                Modifier.padding(top = 12.dp),
                colors = androidx.compose.material3.CardDefaults.cardColors(
                    containerColor = androidx.compose.ui.graphics.Color(0xFFFBE9E7),
                ),
            ) {
                Text(
                    vm.error!!,
                    color = androidx.compose.ui.graphics.Color(0xFFB3261E),
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                )
            }
        }

        Button(
            onClick = { submit() },
            enabled = canSubmit,
            modifier = Modifier.fillMaxWidth().padding(top = 16.dp),
            colors = androidx.compose.material3.ButtonDefaults.buttonColors(
                containerColor = androidx.compose.ui.graphics.Color(0xFF5A8F6E),
                contentColor = androidx.compose.ui.graphics.Color(0xFFFFFFFF),
                disabledContainerColor = androidx.compose.ui.graphics.Color(0xFFCBD5CC),
                disabledContentColor = androidx.compose.ui.graphics.Color(0xFF6B756C),
            ),
        ) {
            Text(if (vm.loading) (if (registerMode) "注册中…" else "登录中…") else (if (registerMode) "注册并登录" else "登录"), color = onPrimary)
        }

        if (vm.loading) CircularProgressIndicator(Modifier.padding(top = 12.dp), color = androidx.compose.ui.graphics.Color(0xFF5A8F6E))

        // 登录/注册 切换
        androidx.compose.material3.TextButton(
            onClick = {
                registerMode = !registerMode
                vm.error = null
            },
            modifier = Modifier.padding(top = 4.dp),
        ) {
            Text(
                if (registerMode) "已有账号？去登录" else "没有账号？去注册",
                color = inkSoft,
                fontSize = 13.sp,
            )
        }

        // 版本号：装没装上新包一眼可见
        val ctx = androidx.compose.ui.platform.LocalContext.current
        val ver = remember {
            runCatching {
                ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: "?"
            }.getOrDefault("?")
        }
        Text(
            "v$ver · 学习教练",
            color = inkSoft,
            fontSize = 11.sp,
            modifier = Modifier.padding(top = 16.dp),
        )
    }
    }
}