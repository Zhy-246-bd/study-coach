package com.zhy.studycoach.data

import org.json.JSONObject

/**
 * 云端接口返回的数据模型。
 * 全部做成不可变 data class，方便直接放进 Compose 的 state。
 */

/** 个人资料（GET /api/me/profile） */
data class Profile(
    val id: String = "",
    val username: String = "",
    val phone: String = "",
    /** 学习号，6 位数字，如 990073 */
    val code: String = "",
    val nickname: String = "",
    /** 头像，可能是 base64 data URL 或普通 URL，可能为空 */
    val avatar: String = "",
) {
    /** 界面显示用的名字：优先昵称，其次用户名 */
    val displayName: String
        get() = nickname.ifBlank { username }.ifBlank { "同学" }

    /**
     * 名字首字，用作默认头像。
     * 注意不能直接用 displayName —— 那里会回退成"同学"，
     * 头像就会显示一个"同"字，看起来像真有名字一样。
     */
    val initial: String
        get() = (nickname.ifBlank { username }).trim().take(1).uppercase().ifBlank { "?" }

    companion object {
        fun from(o: JSONObject?): Profile {
            if (o == null) return Profile()
            return Profile(
                id = o.str("id"),
                username = o.str("username"),
                phone = o.str("phone"),
                code = o.str("code"),
                nickname = o.str("nickname"),
                avatar = o.str("avatar"),
            )
        }
    }
}

/**
 * 安全读取字符串。
 *
 * org.json 的 optString 在字段值为 JSON null 时会返回字符串 "null"，
 * 直接显示出来就是页面上一个 "null"。这里统一挡掉。
 */
fun JSONObject.str(key: String): String {
    if (isNull(key)) return ""
    val v = optString(key)
    return if (v == "null" || v == "undefined") "" else v
}

data class PetState(
    val ok: Boolean = false,
    val state: String = "normal",
    /** 状态中文，如"等你回来" */
    val cn: String = "",
    /** 今天要说的那句话 */
    val line: String = "",
    val avatar: String = "",
    val nickname: String = "",
    val streak: Int = 0,
    val done: Int = 0,
    val total: Int = 0,
    val left: Int = 0,
) {
    companion object {
        fun from(o: JSONObject): PetState = PetState(
            ok = o.optBoolean("ok"),
            state = o.str("state").ifBlank { "normal" },
            cn = o.str("cn"),
            line = o.str("line"),
            avatar = o.str("avatar"),
            nickname = o.str("nickname"),
            streak = o.optInt("streak"),
            done = o.optInt("done"),
            total = o.optInt("total"),
            left = o.optInt("left"),
        )
    }
}