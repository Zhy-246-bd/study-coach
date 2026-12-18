package com.zhy.studycoach.ui

import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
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
import com.zhy.studycoach.data.ParseResult
import kotlinx.coroutines.launch

/**
 * 上传课件（.pptx / .pdf），自动提取大纲填进输入框。
 *
 * 网页版是拖文件进来；手机上拖拽不自然，所以这里用系统文件选择器。
 * 解析在服务端做，和网页版走同一个接口，结果一致。
 */
@Composable
fun CoursewarePicker(
    vm: AppVm,
    /** 解析出大纲后回调，外面拿去填到 syllabus 里 */
    onOutline: (String) -> Unit,
    /** 已经手填了大纲的情况，提示会被覆盖 */
    hasOutline: Boolean,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()

    var busy by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf<ParseResult?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var confirmOverwrite by remember { mutableStateOf<String?>(null) }

    // 挑一个文件：只要 pptx / pdf
    val picker = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument(),
    ) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult

        scope.launch {
            busy = true
            error = null
            result = null
            try {
                val resolver = ctx.contentResolver

                // 文件名：OpenableColumns.DISPLAY_NAME 最可靠
                var name = "课件"
                resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                    ?.use { c ->
                        if (c.moveToFirst()) {
                            val i = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                            if (i >= 0) c.getString(i)?.let { name = it }
                        }
                    }

                val mime = resolver.getType(uri)
                    ?: if (name.endsWith(".pdf", true)) "application/pdf" else {
                        "application/vnd.openxmlformats-officedocument.presentationml.presentation"
                    }

                val bytes = resolver.openInputStream(uri)?.use { it.readBytes() }
                    ?: throw IllegalStateException("读不到这个文件")

                val r = vm.remote.parseCourseware(bytes, name, mime)
                result = r

                if (r.outline.isNotEmpty()) {
                    if (hasOutline) {
                        // 已经有手填内容，先问一句再覆盖
                        confirmOverwrite = r.outlineText
                    } else {
                        onOutline(r.outlineText)
                    }
                } else {
                    error = "没读出章节结构。扫描版课件可以先转成文字，或直接把目录粘进下面的输入框。"
                }
            } catch (e: Exception) {
                error = e.message ?: "解析失败"
            } finally {
                busy = false
            }
        }
    }

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().padding(14.dp)) {
            Text(
                "从课件提取大纲",
                style = MaterialTheme.typography.bodyLarge,
                fontWeight = FontWeight.Medium,
            )
            Text(
                "选一个 .pptx 或 .pdf，自动读出章节填到下面。上限 40MB。",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp),
            )

            Spacer(Modifier.size(10.dp))

            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedButton(
                    enabled = !busy,
                    onClick = {
                        picker.launch(
                            arrayOf(
                                "application/pdf",
                                "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                            ),
                        )
                    },
                ) {
                    Text(if (busy) "解析中…" else "选择课件")
                }

                if (busy) {
                    Spacer(Modifier.width(10.dp))
                    CircularProgressIndicator(Modifier.size(14.dp), strokeWidth = 1.5.dp)
                }
            }

            // 解析结果
            result?.let { r ->
                if (r.outline.isNotEmpty()) {
                    Text(
                        "已提取 ${r.outline.size} 条章节",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.primary,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.padding(top = 10.dp),
                    )
                    r.files.forEach { f ->
                        Text(
                            "· ${f.name}：${f.methodText}",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }

            // 覆盖确认
            confirmOverwrite?.let { text ->
                Text(
                    "下面的输入框里已经有内容了，要用课件里的大纲覆盖吗？",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.padding(top = 10.dp),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(onClick = {
                        onOutline(text)
                        confirmOverwrite = null
                    }) { Text("覆盖") }
                    TextButton(onClick = { confirmOverwrite = null }) { Text("保留原来的") }
                }
            }

            error?.let { msg ->
                Text(
                    msg,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }
        }
    }
}