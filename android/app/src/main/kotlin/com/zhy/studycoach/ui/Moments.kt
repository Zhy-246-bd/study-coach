package com.zhy.studycoach.ui

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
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
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray

/** 一条学习日常（7 天后自动过期） */
data class MomentItem(
    val id: String,
    val text: String,
    val image: String,
    val createdAt: String,
    val hoursLeft: Double,
    val views: Int,
)

fun parseMoments(arr: JSONArray?): List<MomentItem> {
    if (arr == null) return emptyList()
    return (0 until arr.length()).mapNotNull { i ->
        val o = arr.optJSONObject(i) ?: return@mapNotNull null
        MomentItem(
            id = o.optString("id"),
            text = o.optString("text"),
            image = o.optString("image"),
            createdAt = o.optString("createdAt").ifBlank { o.optString("created_at") },
            hoursLeft = o.optDouble("hoursLeft", 0.0),
            views = o.optInt("views", 0),
        )
    }
}

/** 显示 base64 data URL 图片（日常用） */
@Composable
fun MomentImage(dataUrl: String, modifier: Modifier = Modifier) {
    val bitmap = remember(dataUrl) { decodeDataUrl(dataUrl) }
    if (bitmap != null) {
        Image(
            bitmap = bitmap.asImageBitmap(),
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = modifier.clip(RoundedCornerShape(10.dp)),
        )
    }
}

/** 我的日常：列表 + 发日常 + 删除 */
@Composable
fun MyMomentsCard(vm: AppVm) {
    LaunchedEffect(Unit) { vm.loadMyMoments() }
    var composing by remember { mutableStateOf(false) }
    val list = parseMoments(vm.myMoments)

    Card(shape = RoundedCornerShape(14.dp)) {
        Column(Modifier.fillMaxWidth().padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("学习日常", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                TextButton(onClick = { composing = true }) { Text("＋ 发日常") }
            }
            if (list.isEmpty()) {
                Text(
                    if (vm.momentsLoading) "加载中…" else "发一条日常，搭子能看到；7 天后自动过期",
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            } else {
                list.forEach { m ->
                    Row(
                        Modifier.fillMaxWidth().padding(vertical = 6.dp),
                        verticalAlignment = Alignment.Top,
                    ) {
                        Column(Modifier.weight(1f)) {
                            if (m.image.isNotBlank()) {
                                MomentImage(m.image, Modifier.fillMaxWidth().height(150.dp))
                            }
                            if (m.text.isNotBlank()) {
                                Text(
                                    m.text,
                                    fontSize = 14.sp,
                                    modifier = Modifier.padding(top = if (m.image.isNotBlank()) 6.dp else 0.dp),
                                )
                            }
                            val meta = buildList {
                                formatTime(m.createdAt)?.let { add(it) }
                                if (m.hoursLeft > 0) add("还剩 ${"%.0f".format(m.hoursLeft)} 小时")
                                if (m.views > 0) add("${m.views} 人看过")
                            }.joinToString(" · ")
                            if (meta.isNotBlank()) {
                                Text(
                                    meta,
                                    fontSize = 11.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.padding(top = 2.dp),
                                )
                            }
                        }
                        TextButton(onClick = { vm.deleteMoment(m.id) }) {
                            Text("删除", fontSize = 12.sp, color = MaterialTheme.colorScheme.error)
                        }
                    }
                }
            }
            vm.momentsError?.let {
                Text(it, fontSize = 12.sp, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 4.dp))
            }
        }
    }

    if (composing) {
        MomentComposeDialog(
            busy = vm.momentsLoading,
            onDismiss = { composing = false },
            onPost = { text, image ->
                vm.postMoment(text, image)
                composing = false
            },
        )
    }
}

/** 搭子主页里的「TA 的日常」 */
@Composable
fun BuddyMomentsBlock(vm: AppVm) {
    val list = parseMoments(vm.buddyMoments)
    Column(Modifier.fillMaxWidth()) {
        Text("TA 的日常", fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
        if (vm.buddyDetailLoading && vm.buddyMoments == null) {
            Text(
                "加载中…",
                fontSize = 13.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp),
            )
        } else if (list.isEmpty()) {
            Text(
                "TA 还没发过日常",
                fontSize = 13.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp),
            )
        } else {
            list.forEach { m ->
                Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
                    if (m.image.isNotBlank()) {
                        MomentImage(m.image, Modifier.fillMaxWidth().height(140.dp))
                    }
                    if (m.text.isNotBlank()) {
                        Text(
                            m.text,
                            fontSize = 14.sp,
                            modifier = Modifier.padding(top = if (m.image.isNotBlank()) 6.dp else 0.dp),
                        )
                    }
                    val meta = formatTime(m.createdAt).orEmpty()
                    if (meta.isNotBlank()) {
                        Text(
                            meta,
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 2.dp),
                        )
                    }
                }
            }
        }
    }
}

/** 发日常弹窗：文字 + 可选图片 */
@Composable
private fun MomentComposeDialog(
    busy: Boolean,
    onDismiss: () -> Unit,
    onPost: (String, String) -> Unit,
) {
    var text by remember { mutableStateOf("") }
    var image by remember { mutableStateOf("") }
    var picking by remember { mutableStateOf(false) }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val picker = rememberLauncherForActivityResult(
        ActivityResultContracts.PickVisualMedia(),
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        picking = true
        scope.launch {
            image = withContext(Dispatchers.IO) { toAvatarDataUrl(context, uri) } ?: ""
            picking = false
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("发个日常") },
        text = {
            Column {
                OutlinedTextField(
                    value = text,
                    onValueChange = { text = it.take(200) },
                    label = { Text("说点什么（最多 200 字）") },
                    minLines = 3,
                    modifier = Modifier.fillMaxWidth(),
                )
                if (image.isNotBlank()) {
                    Spacer(Modifier.height(8.dp))
                    MomentImage(image, Modifier.fillMaxWidth().height(140.dp))
                    TextButton(onClick = { image = "" }) { Text("移除图片") }
                }
                Spacer(Modifier.height(8.dp))
                OutlinedButton(
                    enabled = !picking,
                    onClick = {
                        picker.launch(
                            PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly),
                        )
                    },
                ) { Text(if (picking) "处理中…" else if (image.isBlank()) "加一张图" else "换一张图") }
            }
        },
        confirmButton = {
            TextButton(
                enabled = !busy && !picking && (text.trim().isNotEmpty() || image.isNotBlank()),
                onClick = { onPost(text.trim(), image) },
            ) { Text(if (busy) "发送中…" else "发布") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } },
    )
}
