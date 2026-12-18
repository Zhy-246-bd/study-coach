package com.zhy.studycoach.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.zhy.studycoach.data.ProfileRules
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

/**
 * 编辑资料：改昵称、换头像。
 *
 * 头像走系统相册（Photo Picker，Android 13+ 不需要读存储权限），
 * 选完在后台压缩成不超过 400KB 的 jpeg，再转成 data URL 提交。
 */
@Composable
fun ProfileEditScreen(vm: AppVm) {
    LaunchedEffect(Unit) { vm.loadProfile() }

    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val current = vm.profile
    // 昵称初值：优先云端昵称，其次本地的（登录后 /api/me/profile 会补上）
    var nick by remember { mutableStateOf("") }
    // 只同步一次，避免覆盖用户正在输入的内容
    var synced by remember { mutableStateOf(false) }

    LaunchedEffect(current) {
        if (synced) return@LaunchedEffect
        val cloud = current?.nickname.orEmpty()
        val fallback = current?.username.orEmpty()
        val v = cloud.ifBlank { fallback.ifBlank { vm.nickname } }
        if (v.isNotBlank()) {
            nick = v
            synced = true
        }
    }
    // 新选的头像 data URL；null 表示没改
    var newAvatar by remember { mutableStateOf<String?>(null) }
    var picking by remember { mutableStateOf(false) }
    var savedOnce by remember { mutableStateOf(false) }

    val nickError = ProfileRules.checkNickname(nick)
    // 有没有改动：昵称变了，或者选了新头像
    val original = current?.nickname.orEmpty().ifBlank {
        current?.username.orEmpty().ifBlank { vm.nickname }
    }
    val changed = nick.trim() != original || newAvatar != null

    val picker = rememberLauncherForActivityResult(
        ActivityResultContracts.PickVisualMedia(),
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        picking = true
        scope.launch {
            newAvatar = withContext(Dispatchers.IO) { toAvatarDataUrl(context, uri) }
            picking = false
        }
    }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        // ---------- 头像 ----------
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box {
                Avatar(
                    name = nick.ifBlank { current?.displayName ?: "同学" },
                    avatar = newAvatar ?: current?.avatar ?: "",
                    size = 88.dp,
                )
                if (picking) {
                    CircularProgressIndicator(
                        Modifier.size(24.dp).align(Alignment.Center),
                        strokeWidth = 2.dp,
                    )
                }
            }

            Spacer(Modifier.width(18.dp))

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    enabled = !picking,
                    onClick = {
                        picker.launch(
                            PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly),
                        )
                    },
                ) { Text(if (picking) "处理中…" else "从相册选") }

                if (newAvatar != null) {
                    Text(
                        "已选好新头像，点下面的保存才生效",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
            }
        }

        // ---------- 昵称 ----------
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp)) {
                OutlinedTextField(
                    value = nick,
                    onValueChange = { v -> if (v.length <= ProfileRules.NICK_MAX + 4) nick = v },
                    label = { Text("昵称") },
                    singleLine = true,
                    isError = nickError != null && nick.isNotEmpty(),
                    supportingText = {
                        Text(
                            when {
                                nickError != null && nick.isNotEmpty() -> nickError
                                else -> "${nick.trim().length}/${ProfileRules.NICK_MAX} 字"
                            },
                        )
                    },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        // ---------- 只读信息 ----------
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                ReadonlyRow("用户名", current?.username?.ifBlank { "—" } ?: "—")
                ReadonlyRow("学习号", current?.code?.ifBlank { "—" } ?: "—")
                ReadonlyRow("手机号", maskPhone(current?.phone ?: ""))
                Text(
                    "学习号是给同学加你用的，手机号不会给别人看到。",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }

        // ---------- 错误 / 成功 ----------
        vm.profileSaveError?.let { msg ->
            Text(
                msg,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
            )
        }
        if (savedOnce) {
            Text(
                "已保存",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.primary,
            )
        }

        // ---------- 保存 ----------
        Button(
            enabled = !vm.profileSaving && !picking && changed && nickError == null,
            onClick = {
                vm.saveProfile(
                    nickname = nick.trim(),
                    avatar = newAvatar,
                ) {
                    savedOnce = true
                    newAvatar = null
                }
            },
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text(if (vm.profileSaving) "保存中…" else "保存")
        }

        Text(
            "头像限制在 400KB 以内，App 会自动压缩。",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun ReadonlyRow(label: String, value: String) {
    Row(Modifier.fillMaxWidth()) {
        Text(
            label,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.width(72.dp),
        )
        Text(value, style = MaterialTheme.typography.bodyMedium)
    }
}

/** 手机号中间打码：188****1087 */
internal fun maskPhone(phone: String): String = when {
    phone.length != 11 -> phone.ifBlank { "—" }
    else -> phone.substring(0, 3) + "****" + phone.substring(7)
}

/**
 * 把相册里的图压成 data URL。
 *
 * 服务端要求：data:image/(png|jpeg|webp);base64,... 且总长度 < 400000。
 * 做法：先缩到最长边 512，再逐步降低 JPEG 质量，直到够小。
 */
internal fun toAvatarDataUrl(context: Context, uri: Uri): String? = runCatching {
    // 1. 先只读尺寸
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    context.contentResolver.openInputStream(uri)?.use {
        BitmapFactory.decodeStream(it, null, bounds)
    }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@runCatching null

    // 2. 采样解码，长边控制在 512 左右
    var sample = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / sample > 512 * 2) sample *= 2

    val opts = BitmapFactory.Options().apply { inSampleSize = sample }
    val raw = context.contentResolver.openInputStream(uri)?.use {
        BitmapFactory.decodeStream(it, null, opts)
    } ?: return@runCatching null

    // 3. 精确缩放到最长边 512
    val longSide = maxOf(raw.width, raw.height)
    val scaled = if (longSide > 512) {
        val ratio = 512f / longSide
        Bitmap.createScaledBitmap(
            raw,
            (raw.width * ratio).toInt().coerceAtLeast(1),
            (raw.height * ratio).toInt().coerceAtLeast(1),
            true,
        )
    } else {
        raw
    }

    // 4. 逐级降质量直到够小
    var quality = 88
    var bytes: ByteArray
    while (true) {
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, quality, out)
        bytes = out.toByteArray()
        val encodedLen = (bytes.size * 4) / 3 + 40
        if (encodedLen < ProfileRules.AVATAR_MAX_CHARS || quality <= 25) break
        quality -= 12
    }

    if (scaled !== raw) raw.recycle()
    scaled.recycle()

    val base64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
    "data:image/jpeg;base64,$base64"
}.getOrNull()