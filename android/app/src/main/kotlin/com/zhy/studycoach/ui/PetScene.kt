package com.zhy.studycoach.ui

import android.util.Log
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import io.github.sceneview.compose.ModelSource
import io.github.sceneview.compose.SceneViewer
import io.github.sceneview.compose.SceneViewerError

/**
 * 卷卷的 3D 形象。
 *
 * SceneView v4 的 SceneViewer 吃 assets 里的 glb。
 * 这里加了详细的日志和错误兜底，加载失败时页面上会直接写原因，不是一片黑。
 */
@Composable
fun PetScene(
    sleepy: Boolean,
    poke: Int,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    var error by remember { mutableStateOf<String?>(null) }

    val assetPath = if (sleepy) "models/owl-sleep.glb" else "models/owl.glb"
    val source = remember(sleepy) { ModelSource.Asset(assetPath) }

    // 确认 assets 文件存在
    LaunchedEffect(assetPath) {
        val size = runCatching {
            context.assets.open(assetPath).use { it.available() }
        }.getOrNull()
        Log.i("PetScene", "assets[$assetPath] 大小=${size ?: "打不开"}")
        if (size == null) error = "assets 里找不到 $assetPath"
    }

    Box(modifier) {
        SceneViewer(
            model = source,
            modifier = Modifier.fillMaxSize(),
            onFrame = { frameTimeNanos ->
                if (!loggedFrame) {
                    loggedFrame = true
                    Log.i("PetScene", "首帧渲染完成 t=$frameTimeNanos")
                }
            },
            onError = { e: SceneViewerError ->
                Log.e("PetScene", "加载失败: ${e.message}", e.cause)
                error = e.message ?: "模型加载失败"
            },
        )

        error?.let { msg ->
            Text(
                "3D 形象加载失败：$msg",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier.align(Alignment.BottomCenter).padding(8.dp),
            )
        }
    }
}

private var loggedFrame = false