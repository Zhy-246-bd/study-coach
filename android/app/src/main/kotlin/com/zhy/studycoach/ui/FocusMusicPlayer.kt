package com.zhy.studycoach.ui

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import kotlin.math.PI
import kotlin.math.sin
import kotlin.random.Random

/**
 * 专注页环境音（白噪音/雨声/森林）。
 *
 * 不依赖音频文件，直接用 AudioTrack 合成：
 *   - rain   ：低通噪声 + 随机的轻脆"雨点"（低频抖动）
 *   - white  ：柔和的粉红噪声（听久不刺耳）
 *   - forest ：很轻的风声 + 偶尔的鸟鸣（正弦短促哔声）
 *
 * 合成在后台线程，开关/换音色都即时生效；退出时 release。
 */
class FocusMusicPlayer {

    enum class Kind(val key: String, val label: String) {
        RAIN("rain", "雨声"),
        WHITE("white", "白噪音"),
        FOREST("forest", "森林"),
    }

    companion object {
        val KINDS = Kind.values().toList()
        fun kindOf(key: String?): Kind =
            Kind.values().firstOrNull { it.key == key } ?: Kind.RAIN

        private const val SAMPLE_RATE = 22050
        private const val AMP = 0.16 // 整体很轻
    }

    private var track: AudioTrack? = null
    private var thread: Thread? = null
    @Volatile private var running = false
    @Volatile private var kind: Kind = Kind.RAIN

    val isPlaying: Boolean get() = running

    fun start(newKind: Kind = kind) {
        kind = newKind
        if (running) return
        running = true
        try {
            val minBuf = AudioTrack.getMinBufferSize(
                SAMPLE_RATE,
                AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
            )
            val bufSize = maxOf(minBuf * 2, SAMPLE_RATE / 2)
            val t = AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(SAMPLE_RATE)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build()
                )
                .setBufferSizeInBytes(bufSize)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
            track = t
            t.play()
            thread = Thread({ loop(t) }, "focus-music").apply {
                isDaemon = true
                start()
            }
        } catch (e: Exception) {
            running = false
            try { track?.release() } catch (_: Exception) {}
            track = null
        }
    }

    fun setKind(newKind: Kind) {
        kind = newKind
    }

    fun stop() {
        running = false
        try { track?.stop() } catch (_: Exception) {}
        try { track?.release() } catch (_: Exception) {}
        track = null
        thread?.interrupt()
        thread = null
    }

    fun toggle(): Boolean {
        if (running) stop() else start(kind)
        return running
    }

    /** 生成并播放音频块（后台线程循环） */
    private fun loop(t: AudioTrack) {
        val chunk = 2048
        val buf = ShortArray(chunk)
        var lp = 0f          // 低通滤波状态
        var wind = 0f
        var birdPhase = 0.0
        var birdLeft = 0
        var birdFreq = 0.0
        var nextBirdIn = SAMPLE_RATE * 4
        val rnd = Random(System.currentTimeMillis())

        while (running) {
            val k = kind
            for (i in 0 until chunk) {
                val white = rnd.nextFloat() * 2f - 1f
                val v: Float = when (k) {
                    Kind.RAIN -> {
                        // 低通后变成"沙沙"，叠加慢起伏模拟雨势
                        lp += (white - lp) * 0.04f
                        val rain = lp * 1.6f
                        // 雨点：偶尔一个短促的轻响
                        val drop = if (rnd.nextFloat() < 0.0006f) (rnd.nextFloat() - 0.5f) * 0.5f else 0f
                        rain + drop
                    }
                    Kind.WHITE -> {
                        // 一阶低通 = 粉红近似，柔和
                        lp += (white - lp) * 0.12f
                        lp * 1.1f
                    }
                    Kind.FOREST -> {
                        // 风声：缓慢调制的低通噪声
                        lp += (white - lp) * 0.02f
                        wind = lp * 0.9f
                        // 偶尔鸟鸣：正弦短哔
                        var bird = 0f
                        if (birdLeft <= 0) {
                            nextBirdIn -= 1
                            if (nextBirdIn <= 0) {
                                birdLeft = (SAMPLE_RATE * 0.12).toInt()
                                birdFreq = 1800.0 + rnd.nextDouble() * 800.0
                                nextBirdIn = SAMPLE_RATE * (6 + rnd.nextInt(8))
                            }
                        }
                        if (birdLeft > 0) {
                            bird = (sin(2 * PI * birdFreq * birdPhase).toFloat() *
                                minOf(1f, birdLeft / (SAMPLE_RATE * 0.05f)) * 0.22f)
                            birdPhase += 1.0 / SAMPLE_RATE
                            birdLeft -= 1
                        }
                        wind + bird
                    }
                }
                buf[i] = (v.coerceIn(-1f, 1f) * AMP * Short.MAX_VALUE).toInt().toShort()
            }
            try {
                t.write(buf, 0, chunk)
            } catch (_: Exception) {
                break
            }
        }
        try { t.stop(); t.release() } catch (_: Exception) {}
    }
}
