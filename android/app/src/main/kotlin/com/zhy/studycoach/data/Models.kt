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

/** 一个搭子会话（GET /api/buddies 里的 buddies[i]） */
data class Buddy(
    val id: String = "",
    /** 对方的用户 id，点进聊天要用它 */
    val userId: String = "",
    val name: String = "",
    /** 宠物/学习状态：happy / normal / waiting / sleepy ... */
    val state: String = "",
    val stateCn: String = "",
    val streak: Int = 0,
    val done: Int = 0,
    val total: Int = 0,
    val percent: Int = 0,

    /** 头像（base64 data URL 或空） */
    val avatar: String = "",
    /** 搭子码（6 位） */
    val code: String = "",
    /** 正在学习：分钟数（已处理 stale）；null = 没在学 */
    val studyingMinutes: Int = -1,
    /** 学习状态是不是暂停中 */
    val studyingPaused: Boolean = false,
    /** 今日学习时长（小时） */
    val todayHours: Double = 0.0,
    /** 对方关了「学习状态」 */
    val statusHidden: Boolean = false,
    /** 对方关了「学习时长」 */
    val hoursHidden: Boolean = false,

    // 会话相关的字段（部分接口会给）
    val lastText: String = "",
    val lastAt: String = "",
    val lastFromMe: Boolean = false,
    val unread: Int = 0,
) {
    val initial: String
        get() = name.trim().take(1).uppercase().ifBlank { "?" }

    /** 是否正在学习（含暂停中） */
    val studying: Boolean get() = studyingMinutes >= 0

    /** 列表里第二行显示什么 */
    val preview: String
        get() = when {
            studyingMinutes > 0 -> "正在学 · ${studyingMinutes} 分钟" + if (studyingPaused) "（暂停）" else ""
            studyingMinutes == 0 -> "刚开始学" + if (studyingPaused) "（暂停）" else ""
            lastText.isNotBlank() -> (if (lastFromMe) "我：" else "") + lastText
            total > 0 -> "今天 $done/$total · 连续 $streak 天"
            else -> stateCn.ifBlank { "还没开始学" }
        }

    companion object {
        fun from(o: JSONObject): Buddy = Buddy(
            id = o.str("id"),
            userId = o.str("userId"),
            name = o.str("name"),
            state = o.str("state"),
            stateCn = o.str("stateCn"),
            streak = o.optInt("streak"),
            done = o.optInt("done"),
            total = o.optInt("total"),
            percent = o.optInt("percent"),
            avatar = o.str("avatar"),
            code = o.str("code"),
            studyingMinutes = if (o.isNull("studying")) -1 else o.optJSONObject("studying")?.optInt("minutes", 0) ?: -1,
            studyingPaused = o.optJSONObject("studying")?.optBoolean("paused") ?: false,
            todayHours = o.optDouble("hours", o.optDouble("todayHours", 0.0)),
            statusHidden = o.optBoolean("statusHidden"),
            hoursHidden = o.optBoolean("hoursHidden"),
            lastText = o.str("lastText"),
            lastAt = o.str("lastAt"),
            lastFromMe = o.optBoolean("lastFromMe"),
            unread = o.optInt("unread"),
        )
    }
}

/** 搭子页的完整数据（GET /api/buddies） */
data class BuddyList(
    val buddies: List<Buddy> = emptyList(),
    /** 别人想加我，等我同意 */
    val incoming: List<Buddy> = emptyList(),
    /** 我发出去的邀请，还没被处理 */
    val outgoing: List<Buddy> = emptyList(),
    /** 我的搭子码（6 位） */
    val code: String = "",
    /** 正在学习的搭子数 */
    val studyingCount: Int = 0,
    /** 全部未读消息数 */
    val unreadTotal: Int = 0,
) {
    val isEmpty: Boolean get() = buddies.isEmpty()

    fun from(o: JSONObject): BuddyList = BuddyList(
        buddies = o.optJSONArray("buddies")?.let { arr ->
            (0 until arr.length()).mapNotNull { i -> arr.optJSONObject(i)?.let { Buddy.from(it) } }
        } ?: emptyList(),
        incoming = o.optJSONArray("incoming")?.let { arr ->
            (0 until arr.length()).mapNotNull { i -> arr.optJSONObject(i)?.let { Buddy.from(it) } }
        } ?: emptyList(),
        outgoing = o.optJSONArray("outgoing")?.let { arr ->
            (0 until arr.length()).mapNotNull { i -> arr.optJSONObject(i)?.let { Buddy.from(it) } }
        } ?: emptyList(),
        code = o.str("code"),
        studyingCount = o.optInt("studyingCount"),
        unreadTotal = o.optInt("unreadTotal"),
    )
}

/** 一条聊天消息 */
data class Message(
    val id: String = "",
    /** 发送者 user id；和自己的 id 比较来判断是我发的 */
    val from: String = "",
    val text: String = "",
    val at: String = "",
    /** 消息类型：text / poke / like / study */
    val kind: String = "text",
) {
    fun isMine(myUserId: String): Boolean = from == myUserId

    companion object {
        fun from(o: JSONObject): Message = Message(
            id = o.str("id"),
            // 服务端 buddy_messages 用的是 from_id
            from = o.str("from_id")
                .ifBlank { o.str("from") }
                .ifBlank { o.str("user_id") },
            text = o.str("text").ifBlank { o.str("body") },
            at = o.str("created_at").ifBlank { o.str("at") },
            kind = o.str("kind").ifBlank { "text" },
        )
    }
}

/** 聊天页数据（GET /api/buddies/{id}/messages） */
data class ChatPage(
    val messages: List<Message> = emptyList(),
    /** 我的 user id，用来判断消息左右 */
    val myUserId: String = "",
)

/** 卷卷的状态（GET /api/pet） */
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