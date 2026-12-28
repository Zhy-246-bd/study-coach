package com.zhy.studycoach.ui

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import com.zhy.studycoach.data.QrRules
import java.util.concurrent.Executors

/**
 * 扫一扫加搭子。
 *
 * CameraX 取景 + ML Kit 本地识别（模型打包在 APK 里，不需要 Google Play 服务）。
 * 扫到合法的学习号就停掉相机、发邀请。
 *
 * 相机权限被拒、或没有摄像头时，自动退回到「手动输学习号」，功能不丢。
 */
@Composable
fun ScanScreen(
    vm: AppVm,
    onDone: () -> Unit = {},
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current

    var hasCamera by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
                PackageManager.PERMISSION_GRANTED,
        )
    }
    var denied by remember { mutableStateOf(false) }
    // 扫到的学习号
    var scanned by remember { mutableStateOf<String?>(null) }
    var manual by remember { mutableStateOf("") }
    var manualMode by remember { mutableStateOf(false) }
    // 是否正在发邀请
    var inviting by remember { mutableStateOf(false) }
    var resultMsg by remember { mutableStateOf<String?>(null) }
    var resultOk by remember { mutableStateOf(false) }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        hasCamera = granted
        denied = !granted
    }

    LaunchedEffect(Unit) {
        if (!hasCamera) permissionLauncher.launch(Manifest.permission.CAMERA)
    }

    // 发邀请
    fun send(code: String) {
        if (inviting) return
        inviting = true
        resultMsg = null
        vm.inviteBuddy(code) { ok ->
            inviting = false
            resultOk = ok
            resultMsg = if (ok) "已向学习号 $code 发出邀请，等对方同意" else (vm.buddiesError ?: "邀请失败")
        }
    }

    Column(Modifier.fillMaxSize()) {
        // ---------- 取景区 ----------
        Box(
            Modifier
                .fillMaxWidth()
                .weight(1f)
                .background(Color.Black),
            contentAlignment = Alignment.Center,
        ) {
            when {
                // 扫到了：显示结果
                scanned != null -> ResultPanel(
                    code = scanned!!,
                    inviting = inviting,
                    message = resultMsg,
                    ok = resultOk,
                    onResend = { send(scanned!!) },
                    onRescan = {
                        scanned = null
                        resultMsg = null
                    },
                    onDone = onDone,
                )

                manualMode -> ManualPanel(
                    value = manual,
                    onChange = { manual = it.filter { c -> c.isDigit() }.take(6) },
                    inviting = inviting,
                    message = resultMsg,
                    ok = resultOk,
                    onSend = { send(manual) },
                    onDone = onDone,
                )

                hasCamera && !denied -> CameraPreview(
                    onCode = { code ->
                        if (scanned == null) {
                            scanned = code
                        }
                    },
                )

                else -> NoCameraPanel(
                    denied = denied,
                    onRetry = { permissionLauncher.launch(Manifest.permission.CAMERA) },
                    onManual = { manualMode = true },
                )
            }
        }

        // ---------- 底部操作条 ----------
        if (scanned == null && !manualMode && hasCamera && !denied) {
            Column(
                Modifier.fillMaxWidth().padding(16.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    "把对方的二维码放进取景框",
                    style = MaterialTheme.typography.bodyMedium,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(8.dp))
                OutlinedButton(onClick = { manualMode = true }) { Text("输学习号") }
            }
        }
    }
}

/* ---------------- 相机预览 ---------------- */

@Composable
private fun CameraPreview(onCode: (String) -> Unit) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val previewView = remember {
        PreviewView(context).apply { scaleType = PreviewView.ScaleType.FILL_CENTER }
    }

    var error by remember { mutableStateOf<String?>(null) }
    var started by remember { mutableStateOf(false) }

    DisposableEffect(Unit) {
        val cameraProviderFuture = ProcessCameraProvider.getInstance(context)
        val executor = Executors.newSingleThreadExecutor()
        val scanner = BarcodeScanning.getClient(
            BarcodeScannerOptions.Builder()
                .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
                .build(),
        )
        // 同一个码短时间内只处理一次，避免连续触发
        val lastText = java.util.concurrent.atomic.AtomicReference("")
        val lastAt = java.util.concurrent.atomic.AtomicLong(0)

        var provider: ProcessCameraProvider? = null
        var analysis: ImageAnalysis? = null

        cameraProviderFuture.addListener({
            runCatching {
                provider = cameraProviderFuture.get()

                val preview = Preview.Builder().build().also {
                    it.surfaceProvider = previewView.surfaceProvider
                }

                analysis = ImageAnalysis.Builder()
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()
                    .also { a ->
                        a.setAnalyzer(executor) { imageProxy: ImageProxy ->
                            analyze(
                                imageProxy = imageProxy,
                                scanner = scanner,
                                lastText = lastText,
                                lastAt = lastAt,
                                onCode = onCode,
                            )
                        }
                    }

                provider?.unbindAll()
                provider?.bindToLifecycle(
                    lifecycleOwner,
                    CameraSelector.DEFAULT_BACK_CAMERA,
                    preview,
                    analysis,
                )
                started = true
            }.onFailure { e ->
                error = e.message ?: "相机打不开"
            }
        }, ContextCompat.getMainExecutor(context))

        onDispose {
            runCatching { provider?.unbindAll() }
            runCatching { scanner.close() }
            runCatching { executor.shutdown() }
        }
    }

    Box(Modifier.fillMaxSize()) {
        AndroidView(
            factory = { previewView },
            modifier = Modifier.fillMaxSize(),
        )

        // 取景框
        Box(
            Modifier
                .size(240.dp)
                .align(Alignment.Center)
                .border(2.dp, Color.White, RoundedCornerShape(16.dp)),
        )

        error?.let { msg ->
            Text(
                "相机出问题：$msg\n可以改用「输学习号」",
                color = Color.White,
                style = MaterialTheme.typography.bodySmall,
                textAlign = TextAlign.Center,
                modifier = Modifier.align(Alignment.BottomCenter).padding(16.dp),
            )
        }
    }
}

/** 处理一帧：识别二维码 → 解析 → 回调 */
private fun analyze(
    imageProxy: ImageProxy,
    scanner: com.google.mlkit.vision.barcode.BarcodeScanner,
    lastText: java.util.concurrent.atomic.AtomicReference<String>,
    lastAt: java.util.concurrent.atomic.AtomicLong,
    onCode: (String) -> Unit,
) {
    val mediaImage = imageProxy.image
    if (mediaImage == null) {
        imageProxy.close()
        return
    }

    val image = InputImage.fromMediaImage(
        mediaImage,
        imageProxy.imageInfo.rotationDegrees,
    )

    scanner.process(image)
        .addOnSuccessListener { barcodes ->
            val raw = barcodes.firstOrNull()?.rawValue
            val code = QrRules.parse(raw)
            if (code != null) {
                val now = System.currentTimeMillis()
                // 2 秒内同一个码只报一次
                if (lastText.get() != code || now - lastAt.get() > 2000) {
                    lastText.set(code)
                    lastAt.set(now)
                    onCode(code)
                }
            }
        }
        .addOnCompleteListener { imageProxy.close() }
}

/* ---------------- 各种面板 ---------------- */

/** 扫到码之后：确认发邀请 */
@Composable
private fun ResultPanel(
    code: String,
    inviting: Boolean,
    message: String?,
    ok: Boolean,
    onResend: () -> Unit,
    onRescan: () -> Unit,
    onDone: () -> Unit,
) {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text("扫到了", color = Color.White, style = MaterialTheme.typography.bodyMedium)
        Spacer(Modifier.height(8.dp))
        Text(
            "学习号 $code",
            color = Color.White,
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold,
        )

        Spacer(Modifier.height(20.dp))

        when {
            inviting -> {
                CircularProgressIndicator(Modifier.size(24.dp), color = Color.White, strokeWidth = 2.dp)
                Spacer(Modifier.height(8.dp))
                Text("正在发邀请…", color = Color.White, style = MaterialTheme.typography.bodySmall)
            }

            message != null -> {
                Text(
                    message,
                    color = if (ok) Color(0xFF7CE38B) else Color(0xFFFF8A80),
                    style = MaterialTheme.typography.bodyMedium,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(14.dp))
                Row2(
                    left = { OutlinedButton(onClick = onRescan) { Text("再扫一个") } },
                    right = {
                        if (ok) {
                            Button(onClick = onDone) { Text("完成") }
                        } else {
                            Button(onClick = onResend) { Text("重试") }
                        }
                    },
                )
            }

            else -> {
                Row2(
                    left = { OutlinedButton(onClick = onRescan) { Text("重扫") } },
                    right = { Button(onClick = onResend) { Text("加为搭子") } },
                )
            }
        }
    }
}

/** 手动输学习号 */
@Composable
private fun ManualPanel(
    value: String,
    onChange: (String) -> Unit,
    inviting: Boolean,
    message: String?,
    ok: Boolean,
    onSend: () -> Unit,
    onDone: () -> Unit,
) {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(
            "输入对方的 6 位学习号",
            color = Color.White,
            style = MaterialTheme.typography.bodyMedium,
        )
        Spacer(Modifier.height(12.dp))

        OutlinedTextField(
            value = value,
            onValueChange = onChange,
            singleLine = true,
            placeholder = { Text("如 990073") },
            label = { Text("学习号") },
            keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                keyboardType = KeyboardType.Number,
                imeAction = ImeAction.Done,
            ),
            modifier = Modifier.fillMaxWidth(),
        )

        Spacer(Modifier.height(14.dp))

        Button(
            enabled = value.length == 6 && !inviting,
            onClick = onSend,
            modifier = Modifier.fillMaxWidth(),
        ) { Text(if (inviting) "发送中…" else "发送邀请") }

        if (message != null) {
            Spacer(Modifier.height(10.dp))
            Text(
                message,
                color = if (ok) Color(0xFF7CE38B) else Color(0xFFFF8A80),
                style = MaterialTheme.typography.bodySmall,
                textAlign = TextAlign.Center,
            )
            if (ok) {
                Spacer(Modifier.height(8.dp))
                TextButton(onClick = onDone) { Text("完成", color = Color.White) }
            }
        }
    }
}

/** 没有相机权限 / 没有相机 */
@Composable
private fun NoCameraPanel(
    denied: Boolean,
    onRetry: () -> Unit,
    onManual: () -> Unit,
) {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(
            if (denied) "没给相机权限" else "这台设备用不了相机",
            color = Color.White,
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.Medium,
        )
        Spacer(Modifier.height(8.dp))
        Text(
            if (denied) "给相机权限才能扫码。也可以直接输学习号。" else "可以直接输对方的 6 位学习号。",
            color = Color.White.copy(alpha = 0.75f),
            style = MaterialTheme.typography.bodySmall,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(18.dp))
        if (denied) {
            Button(onClick = onRetry) { Text("给权限") }
            Spacer(Modifier.height(8.dp))
        }
        OutlinedButton(onClick = onManual) { Text("输学习号") }
    }
}

/** 两个按钮并排的小工具 */
@Composable
private fun Row2(left: @Composable () -> Unit, right: @Composable () -> Unit) {
    androidx.compose.foundation.layout.Row(
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        left()
        right()
    }
}