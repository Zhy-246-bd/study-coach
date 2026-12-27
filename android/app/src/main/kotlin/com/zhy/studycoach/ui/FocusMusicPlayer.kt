package com.zhy.studycoach.ui

import android.content.Context
import android.media.MediaPlayer
import com.zhy.studycoach.R

/**
 * 专注页背景音乐（4 首曲子，来自 res/raw，与 Web 端 public/sounds 一致）。
 *
 * 用 MediaPlayer 循环播放，换曲/开关/退出都即时生效；
 * 页面不可见（退到后台/锁屏）时由调用方暂停，回来再续。
 */
class FocusMusicPlayer {

    data class Track(val key: String, val label: String, val sub: String, val resId: Int)

    companion object {
        val TRACKS = listOf(
            Track("canon", "卡农", "白天", R.raw.music_canon),
            Track("kiss", "雨的印记", "轻快", R.raw.music_kiss),
            Track("whispers", "雨中低语", "下雨天", R.raw.music_whispers),
            Track("clair", "月光", "夜里", R.raw.music_clair),
        )

        fun trackOf(key: String?): Track =
            TRACKS.firstOrNull { it.key == key } ?: TRACKS[0]
    }

    private var player: MediaPlayer? = null
    private var appCtx: Context? = null
    private var currentKey: String? = null

    val isPlaying: Boolean get() = player?.isPlaying == true

    /** 当前曲目 key（未播放时为 null） */
    val playingKey: String? get() = if (player != null) currentKey else null

    /** 开始/切换播放某一首 */
    fun start(ctx: Context, key: String) {
        appCtx = ctx.applicationContext
        val t = trackOf(key)
        try {
            // 已经在播同一首：不重来
            if (player != null && currentKey == t.key) {
                if (player?.isPlaying == false) player?.start()
                return
            }
            stop()
            val mp = MediaPlayer.create(appCtx, t.resId) ?: return
            mp.isLooping = true
            mp.setVolume(0.55f, 0.55f)
            mp.start()
            player = mp
            currentKey = t.key
        } catch (_: Exception) {
            stop()
        }
    }

    fun pause() {
        try { if (player?.isPlaying == true) player?.pause() } catch (_: Exception) {}
    }

    fun resume() {
        try {
            val p = player
            if (p != null && !p.isPlaying) p.start()
        } catch (_: Exception) {}
    }

    fun stop() {
        try { player?.stop() } catch (_: Exception) {}
        try { player?.release() } catch (_: Exception) {}
        player = null
        currentKey = null
    }
}
