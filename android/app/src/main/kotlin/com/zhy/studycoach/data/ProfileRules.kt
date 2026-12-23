package com.zhy.studycoach.data

/**
 * 昵称 / 头像的本地校验。
 *
 * 规则跟服务端 /api/me/profile 保持一致：
 *  - 昵称 1–16 个字（去首尾空格后算）
 *  - 头像必须是 data:image/(png|jpeg|webp);base64,... 且长度 < 400000
 *
 * 本地先挡一遍，能立刻给提示，不用等一次网络往返。
 */
object ProfileRules {

    const val NICK_MAX = 16
    const val AVATAR_MAX_CHARS = 400_000

    /** 头像允许的 MIME 前缀 */
    private val AVATAR_PREFIX = Regex("^data:image/(png|jpeg|webp);base64,")

    /**
     * 校验昵称。
     * @return null 表示没问题；否则返回中文错误提示
     */
    fun checkNickname(raw: String): String? {
        val v = raw.trim()
        return when {
            v.isEmpty() -> "昵称不能为空"
            v.length > NICK_MAX -> "昵称最多 $NICK_MAX 个字"
            else -> null
        }
    }

    /** 昵称是否可用（按钮是否可点） */
    fun nicknameOk(raw: String): Boolean = checkNickname(raw) == null

    /**
     * 校验头像 data URL。
     * @return null 表示没问题；否则返回中文错误提示
     */
    fun checkAvatar(dataUrl: String): String? = when {
        dataUrl.isBlank() -> "头像内容为空"
        !AVATAR_PREFIX.containsMatchIn(dataUrl) -> "头像格式不对，只支持 png / jpeg / webp"
        dataUrl.length > AVATAR_MAX_CHARS -> "头像太大了，换一张小点的"
        else -> null
    }

    fun avatarOk(dataUrl: String): Boolean = checkAvatar(dataUrl) == null
}

/**
 * 聊天消息的本地校验。
 * 服务端限制：去首尾空格后 1–200 字。
 */
object ChatRules {

    const val MAX = 200

    /** @return null 表示没问题；否则返回中文提示 */
    fun check(text: String): String? {
        val v = text.trim()
        return when {
            v.isEmpty() -> "说点什么吧"
            v.length > MAX -> "最多 $MAX 个字"
            else -> null
        }
    }

    /** 发送按钮是否可点 */
    fun canSend(text: String): Boolean = check(text) == null

    /** 超出上限时截断（输入框里限制用户继续输入） */
    fun clamp(text: String): String = if (text.length > MAX) text.take(MAX) else text
}