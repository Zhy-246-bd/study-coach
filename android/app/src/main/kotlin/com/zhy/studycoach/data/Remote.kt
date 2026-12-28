package com.zhy.studycoach.data

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * 与云端服务通信。
 *
 * 只负责三件事：
 *  1. 登录（拿会话 cookie，存本地）
 *  2. 生成计划（唯一需要 AI 的步骤）
 *  3. 我的 / 搭子 / 卷卷 这些需要服务端数据的功能
 *
 * 打卡、统计、提醒全部不经过这里。
 * 失败一律抛 ApiException，界面显示中文提示。
 */
class Remote(private val context: Context) {

    class ApiException(message: String) : Exception(message)

    /** 保留旧名字，避免已有代码大改 */
    typealias AiException = ApiException

    companion object {
        const val DEFAULT_BASE = "https://tubular-jelly-6d64c4.netlify.app"
    }

    private val prefs = context.getSharedPreferences("remote", Context.MODE_PRIVATE)

    var baseUrl: String
        get() = prefs.getString("base", DEFAULT_BASE) ?: DEFAULT_BASE
        set(v) = prefs.edit().putString("base", v.trimEnd('/')).apply()

    private var cookie: String?
        get() = prefs.getString("cookie", null)
        set(v) = prefs.edit().putString("cookie", v).apply()

    val loggedIn: Boolean get() = !cookie.isNullOrBlank()

    /** 缓存自己的用户 id（判断聊天消息左右用） */
    var myUserId: String
        get() = prefs.getString("my_id", "") ?: ""
        set(v) = prefs.edit().putString("my_id", v).apply()

    fun logout() {
        cookie = null
        myUserId = ""
    }

    /* ---------------- 底层请求 ---------------- */

    /* ---------------- 上传课件，解析出大纲 ---------------- */

    /*
     * 上传 .pptx / .pdf 给服务端提取章节。
     *
     * 和网页版走同一个接口 /api/parse-file，字段名也叫 file，
     * 这样两边解析出来的结果完全一致。
     *
     * 限制与服务端对齐：单个文件、合计 40MB 以内。
     */
    suspend fun parseCourseware(
        bytes: ByteArray,
        fileName: String,
        mimeType: String,
    ): ParseResult = withContext(Dispatchers.IO) {
        if (bytes.isEmpty()) throw ApiException("文件是空的")
        if (bytes.size > 40 * 1024 * 1024) {
            throw ApiException("文件太大，上限 40MB")
        }

        val boundary = "----StudyCoach${System.currentTimeMillis()}"
        val conn = try {
            URL("$baseUrl/api/parse-file").openConnection() as HttpURLConnection
        } catch (e: Exception) {
            throw ApiException("连不上服务器，检查网络后重试")
        }

        try {
            conn.requestMethod = "POST"
            conn.doOutput = true
            conn.connectTimeout = 15000
            // 解析可能要调 AI 归纳，给足时间
            conn.readTimeout = 120000
            conn.setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
            cookie?.let { conn.setRequestProperty("Cookie", it) }

            conn.outputStream.use { out ->
                val w = out.bufferedWriter(Charsets.UTF_8)

                w.write("--$boundary\r\n")
                w.write(
                    "Content-Disposition: form-data; name=\"file\"; filename=\"${safeName(fileName)}\"\r\n",
                )
                w.write("Content-Type: $mimeType\r\n\r\n")
                w.flush()
                // 文件二进制单独写，不经过字符编码
                out.write(bytes)
                out.flush()

                w.write("\r\n--$boundary--\r\n")
                w.flush()
            }

            val code = conn.responseCode
            val text = readText(conn)

            if (code == 401) throw ApiException("登录已过期，请重新登录")
            if (code !in 200..299) {
                val msg = runCatching { JSONObject(text).str("error") }.getOrNull()
                throw ApiException(
                    when {
                        !msg.isNullOrBlank() -> msg
                        code == 413 -> "文件太大，服务器拒收"
                        else -> "解析失败（$code）"
                    },
                )
            }

            val o = runCatching { JSONObject(text) }
                .getOrElse { throw ApiException("服务器返回格式不对") }
            ParseResult.from(o)
        } finally {
            conn.disconnect()
        }
    }

    /** 文件名里的引号和换行会破坏 multipart 头，先清掉 */
    private fun safeName(name: String): String =
        name.replace("\"", "_").replace("\r", "").replace("\n", "").ifBlank { "file" }

    private fun open(path: String, method: String, body: String?): HttpURLConnection {
        val conn = URL("$baseUrl$path").openConnection() as HttpURLConnection
        conn.requestMethod = method
        conn.connectTimeout = 15000
        conn.readTimeout = 90000
        conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
        cookie?.let { conn.setRequestProperty("Cookie", it) }
        if (body != null) {
            conn.doOutput = true
            conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
        }
        return conn
    }

    private fun readText(conn: HttpURLConnection): String {
        val stream = if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream
        return stream?.bufferedReader()?.use(BufferedReader::readText) ?: ""
    }

    /**
     * 发一个请求并返回 JSON。
     * 401 统一转成"登录过期"，其他错误优先用服务端给的 error 字段。
     */
    private fun request(
        path: String,
        method: String = "GET",
        body: String? = null,
        /** 401 时是否抛错；登录接口自己处理为 false */
        throwOn401: Boolean = true,
    ): JSONObject {
        val conn = try {
            open(path, method, body)
        } catch (e: Exception) {
            throw ApiException("连不上服务器，检查网络后重试")
        }

        val code = try {
            conn.responseCode
        } catch (e: Exception) {
            throw ApiException("连不上服务器，检查网络后重试")
        }

        val text = readText(conn)
        conn.disconnect()

        if (code == 401 && throwOn401) {
            throw ApiException("登录已过期，请重新登录")
        }
        if (code !in 200..299) {
            val msg = runCatching { JSONObject(text).str("error") }.getOrNull()
            throw ApiException(
                when {
                    !msg.isNullOrBlank() -> msg
                    code == 404 -> "服务器没有这个接口（$path）"
                    else -> "请求失败（$code）"
                },
            )
        }

        return runCatching { JSONObject(text) }
            .getOrElse { throw ApiException("服务器返回格式不对") }
    }

    /* ---------------- 登录 ---------------- */

    suspend fun login(phone: String, password: String) = withContext(Dispatchers.IO) {
        val body = JSONObject().apply {
            put("phone", phone)
            put("password", password)
        }.toString()

        val conn = try {
            open("/api/auth/login", "POST", body)
        } catch (e: Exception) {
            throw ApiException("连不上服务器，检查网络后重试")
        }

        val text = readText(conn)
        val code = conn.responseCode

        when (code) {
            200 -> {
                // getHeaderField 不区分大小写，比 headerFields 的 map 取法稳
                conn.getHeaderField("Set-Cookie")?.let { cookie = it.substringBefore(';') }
                conn.disconnect()
                // 顺手把自己的 id 记下来，后面聊天要用来分辨左右
                runCatching { fetchProfile().id }.getOrNull()?.let { if (it.isNotBlank()) myUserId = it }
                runCatching { JSONObject(text) }.getOrDefault(JSONObject())
            }
            400, 401 -> {
                conn.disconnect()
                throw ApiException(
                    runCatching { JSONObject(text).str("error") }
                        .getOrDefault("").ifBlank { "手机号或密码不对" },
                )
            }
            else -> {
                conn.disconnect()
                throw ApiException("服务器返回 $code")
            }
        }
    }

    /** 注册新账号（成功后自动登录） */
    suspend fun register(phone: String, password: String) = withContext(Dispatchers.IO) {
        val body = JSONObject().apply {
            put("phone", phone)
            put("password", password)
        }.toString()

        val conn = try {
            open("/api/auth/register", "POST", body)
        } catch (e: Exception) {
            throw ApiException("连不上服务器，检查网络后重试")
        }

        val text = readText(conn)
        val code = conn.responseCode

        when (code) {
            200 -> {
                conn.getHeaderField("Set-Cookie")?.let { cookie = it.substringBefore(';') }
                conn.disconnect()
                runCatching { fetchProfile().id }.getOrNull()?.let { if (it.isNotBlank()) myUserId = it }
                runCatching { JSONObject(text) }.getOrDefault(JSONObject())
            }
            400, 409 -> {
                conn.disconnect()
                throw ApiException(
                    runCatching { JSONObject(text).str("error") }
                        .getOrDefault("").ifBlank { "注册失败" },
                )
            }
            else -> {
                conn.disconnect()
                throw ApiException("服务器返回 $code")
            }
        }
    }
    /* ---------------- 计划 ---------------- */

    /** 让 AI 生成计划；云端也会存一份，但本应用以本地数据库为准 */
    suspend fun generate(goal: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        request("/api/plan", "POST", goal.toString())
    }

    /* ---------------- 我的 ---------------- */

    /** 个人资料（含学习号 code） */
    suspend fun fetchProfile(): Profile = withContext(Dispatchers.IO) {
        val o = request("/api/me/profile")
        Profile.from(o.optJSONObject("profile"))
    }

    /** 云端保存的计划列表，只取标题和天数用于展示 */
    suspend fun fetchPlanTitles(): List<Pair<String, Int>> = withContext(Dispatchers.IO) {
        val o = request("/api/plans")
        val arr = o.optJSONArray("plans") ?: JSONArray()
        (0 until arr.length()).map { i ->
            val p = arr.optJSONObject(i) ?: JSONObject()
            p.str("title") to p.optInt("total_days")
        }
    }

    /**
     * 改昵称 / 头像。
     * 服务端限制：昵称 1–16 字；头像是 data:image/(png|jpeg|webp);base64,... 且 < 400KB。
     * @return 更新后的资料
     */
    suspend fun updateProfile(nickname: String? = null, avatar: String? = null): Profile =
        withContext(Dispatchers.IO) {
            val body = JSONObject().apply {
                nickname?.let { put("nickname", it) }
                avatar?.let { put("avatar", it) }
            }.toString()
            val o = request("/api/me/profile", "PATCH", body)
            Profile.from(o.optJSONObject("profile"))
        }

    /* ---------------- 搭子 ---------------- */

    suspend fun fetchBuddies(): BuddyList = withContext(Dispatchers.IO) {
        val o = request("/api/buddies")
        BuddyList().from(o)
    }

    /** 撤回自己发出的邀请 */
    suspend fun cancelInvite(id: String) = withContext(Dispatchers.IO) {
        request("/api/buddies/$id/cancel", "POST", "{}")
    }

    /** 按搭子码查人（只给公开信息） */
    suspend fun lookupBuddyCode(code: String): JSONObject = withContext(Dispatchers.IO) {
        request("/api/buddies/codes?code=" + java.net.URLEncoder.encode(code, "UTF-8"))
    }

    /** 我的搭子码 */
    suspend fun myBuddyCode(): String = withContext(Dispatchers.IO) {
        request("/api/buddies/codes").str("myCode")
    }

    /** 搭子详情（受隐私设置约束） */
    suspend fun buddyDetail(userId: String): JSONObject = withContext(Dispatchers.IO) {
        request("/api/buddies/$userId/detail")
    }

    /* ---------------- 共同自习 ---------------- */

    /** 发起共同自习邀请 */
    suspend fun inviteCoStudy(userId: String): JSONObject = withContext(Dispatchers.IO) {
        request("/api/buddies/$userId/costudy", "POST", JSONObject().put("action", "invite").toString())
    }

    /** 回应共同自习邀请 */
    suspend fun respondCoStudy(userId: String, inviteId: String, accept: Boolean): JSONObject =
        withContext(Dispatchers.IO) {
            request(
                "/api/buddies/$userId/costudy",
                "POST",
                JSONObject()
                    .put("action", if (accept) "accept" else "decline")
                    .put("inviteId", inviteId)
                    .toString(),
            )
        }

    /** 结束共同自习 */
    suspend fun endCoStudy(userId: String, inviteId: String): JSONObject = withContext(Dispatchers.IO) {
        request(
            "/api/buddies/$userId/costudy",
            "POST",
            JSONObject().put("action", "end").put("inviteId", inviteId).toString(),
        )
    }

    /** 取消自己发出的、对方还没回应的共同自习邀请 */
    suspend fun cancelCoStudy(userId: String, inviteId: String): JSONObject = withContext(Dispatchers.IO) {
        request(
            "/api/buddies/$userId/costudy",
            "POST",
            JSONObject().put("action", "cancel").put("inviteId", inviteId).toString(),
        )
    }

    /** 当前共同自习状态 */
    suspend fun activeCoStudy(): JSONObject = withContext(Dispatchers.IO) {
        request("/api/buddies/me/costudy")
    }

    private fun parseBuddyArray(arr: JSONArray?): List<Buddy> {
        if (arr == null) return emptyList()
        return (0 until arr.length()).mapNotNull { i ->
            arr.optJSONObject(i)?.let { Buddy.from(it) }
        }
    }

    /**
     * 按手机号或 6 位学习号邀请对方。
     * @return 服务端给的提示语
     */
    suspend fun inviteBuddy(phone: String): String = withContext(Dispatchers.IO) {
        val body = JSONObject().apply { put("phone", phone) }.toString()
        val o = request("/api/buddies", "POST", body)
        o.str("message").ifBlank { "邀请已发出" }
    }

    /**
     * 处理别人发来的邀请。
     * @param id 邀请记录 id
     * @param action "accept" 或 "reject"
     */
    suspend fun decideBuddy(id: String, action: String) = withContext(Dispatchers.IO) {
        val body = JSONObject().apply { put("action", action) }.toString()
        // 服务端是 POST（不是 PATCH）
        request("/api/buddies/$id", "POST", body)
    }

    /** 解除搭子关系 */
    suspend fun removeBuddy(id: String) = withContext(Dispatchers.IO) {
        request("/api/buddies/$id", "DELETE")
    }

    /* ---------------- 聊天 ---------------- */

    suspend fun fetchMessages(buddyUserId: String): ChatPage = withContext(Dispatchers.IO) {
        val o = request("/api/buddies/$buddyUserId/messages")
        val arr = o.optJSONArray("messages") ?: JSONArray()
        val list = (0 until arr.length()).mapNotNull { i ->
            arr.optJSONObject(i)?.let { Message.from(it) }
        }
        ChatPage(messages = list, myUserId = o.str("me").ifBlank { myUserId })
    }

    suspend fun sendMessage(buddyUserId: String, text: String): ChatPage = withContext(Dispatchers.IO) {
        val body = JSONObject().apply { put("text", text) }.toString()
        val o = request("/api/buddies/$buddyUserId/messages", "POST", body)
        val arr = o.optJSONArray("messages") ?: JSONArray()
        val list = (0 until arr.length()).mapNotNull { i ->
            arr.optJSONObject(i)?.let { Message.from(it) }
        }
        ChatPage(messages = list, myUserId = o.str("me").ifBlank { myUserId })
    }

    /** 拍一拍：作为系统提示写进聊天 */
    suspend fun nudgeBuddy(buddyUserId: String, kind: String = "poke"): ChatPage = withContext(Dispatchers.IO) {
        val body = JSONObject().apply { put("kind", kind) }.toString()
        val o = request("/api/buddies/$buddyUserId/nudge", "POST", body)
        val arr = o.optJSONArray("messages") ?: JSONArray()
        val list = (0 until arr.length()).mapNotNull { i ->
            arr.optJSONObject(i)?.let { Message.from(it) }
        }
        ChatPage(messages = list, myUserId = o.str("me").ifBlank { myUserId })
    }

    /** 共同自习状态：coStudy / pending / outgoing */
    suspend fun fetchCoStudyHome(): JSONObject = withContext(Dispatchers.IO) {
        request("/api/buddies/me/costudy")
    }
    /* ---------------- 卷卷 ---------------- */

    /** 每日学多久的建议（服务端根据真实打卡数据算，可能调 AI） */
    suspend fun fetchLoadSuggestion(planId: String): LoadSuggestion? = withContext(Dispatchers.IO) {
        runCatching {
            val o = request("/api/plans/$planId/suggest-load")
            LoadSuggestion.from(o)
        }.getOrNull()
    }

    /** 执行「按建议调整」：把每天任务量设成目标倍数 */
    suspend fun applyLoad(planId: String, load: Double) = withContext(Dispatchers.IO) {
        val body = JSONObject().apply { put("load", load) }.toString()
        request("/api/plans/$planId/apply", "POST", body)
    }

    /** 给某天添加一项任务 */
    suspend fun addPlanTask(planId: String, date: String, content: String, hours: Double) = withContext(Dispatchers.IO) {
        val body = JSONObject().apply {
            put("action", "add")
            put("date", date)
            put("content", content)
            put("hours", hours)
        }.toString()
        request("/api/plans/$planId/tasks", "POST", body)
    }

    /** 修改某天某项任务的文字/时长 */
    suspend fun updatePlanTask(
        planId: String,
        date: String,
        taskIndex: Int,
        content: String,
        hours: Double,
    ) = withContext(Dispatchers.IO) {
        val body = JSONObject().apply {
            put("action", "update")
            put("date", date)
            put("taskIndex", taskIndex)
            put("content", content)
            put("hours", hours)
        }.toString()
        request("/api/plans/$planId/tasks", "POST", body)
    }

    /** 删除某天某项任务 */
    suspend fun deletePlanTask(planId: String, date: String, taskIndex: Int) = withContext(Dispatchers.IO) {
        val body = JSONObject().apply {
            put("action", "delete")
            put("date", date)
            put("taskIndex", taskIndex)
        }.toString()
        request("/api/plans/$planId/tasks", "POST", body)
    }

    /** 修改计划标题 */
    suspend fun updatePlanTitle(planId: String, title: String) = withContext(Dispatchers.IO) {
        val body = JSONObject().apply { put("title", title) }.toString()
        request("/api/plans/$planId/meta", "POST", body)
    }

    /* ---------------- 云端同步 ---------------- */

    /**
     * 删除计划。服务端的 /api/plans 用 DELETE 收一个 id 数组。
     */
    suspend fun deletePlans(ids: List<String>) = withContext(Dispatchers.IO) {
        if (ids.isEmpty()) return@withContext
        val body = JSONObject().apply {
            put("ids", org.json.JSONArray(ids))
        }.toString()
        request("/api/plans", "DELETE", body)
    }

    /** 归档 / 取消归档：同步到云端，否则换设备或重新登录会丢 */
    suspend fun archivePlan(planId: String, archived: Boolean) = withContext(Dispatchers.IO) {
        val body = JSONObject().apply { put("archived", archived) }.toString()
        request("/api/plans/$planId/archive", "POST", body)
    }

    /** 退出登录：通知服务端清 session，并清掉本地 cookie */
    suspend fun logoutRemote() = withContext(Dispatchers.IO) {
        runCatching { request("/api/auth/logout", "POST", "{}", throwOn401 = false) }
        logout()
    }

    /**
     * 云端所有计划的元数据（不含每天的任务）。
     * 用来判断本地有哪些要新增、哪些要更新、哪些该删。
     */
    suspend fun cloudPlanList(): List<CloudPlanMeta> = withContext(Dispatchers.IO) {
        // detail=1 让服务端一次把完整计划 + 打卡打包返回，登录同步只发一个请求；
        // 老服务端没有 checkins 字段时 hasDetail=false，Syncer 会自动退回逐份拉详情。
        val o = request("/api/plans?detail=1")
        val arr = o.optJSONArray("plans") ?: return@withContext emptyList()
        buildList {
            for (i in 0 until arr.length()) {
                val p = arr.optJSONObject(i) ?: continue
                val id = p.str("id")
                if (id.isBlank()) continue
                val hasDetail = p.has("checkins") && p.has("plan")
                val checkins = if (!hasDetail) emptyList() else buildList {
                    val cArr = p.optJSONArray("checkins") ?: return@buildList
                    for (j in 0 until cArr.length()) {
                        val c = cArr.optJSONObject(j) ?: continue
                        val date = c.str("date")
                        if (date.isBlank()) continue
                        add(
                            CloudCheckin(
                                date = date,
                                taskIndex = c.optInt("index", -1),
                                status = c.str("status"),
                            ),
                        )
                    }
                }
                add(
                    CloudPlanMeta(
                        id = id,
                        title = p.str("title"),
                        startDate = p.str("start_date"),
                        totalDays = p.optInt("total_days"),
                        createdAt = p.str("created_at"),
                        archived = !p.isNull("archived_at") && p.optString("archived_at").isNotBlank(),
                        planJson = if (hasDetail) p.optString("plan") else "",
                        checkins = checkins,
                        hasDetail = hasDetail,
                    ),
                )
            }
        }
    }

    /**
     * 一份计划的完整内容 + 打卡记录。
     * 失败就抛异常，由调用方决定是跳过还是报告。
     */
    suspend fun cloudPlanDetail(planId: String): CloudPlanDetail = withContext(Dispatchers.IO) {
        val o = request("/api/plans/$planId")
        val plan = o.optJSONObject("plan")
            ?: throw ApiException("这份计划的内容是空的")

        val checkins = buildList {
            val arr = o.optJSONArray("checkins") ?: return@buildList
            for (i in 0 until arr.length()) {
                val c = arr.optJSONObject(i) ?: continue
                val date = c.str("date")
                if (date.isBlank()) continue
                add(
                    CloudCheckin(
                        date = date,
                        taskIndex = c.optInt("index", -1),
                        status = c.str("status"),
                    ),
                )
            }
        }

        CloudPlanDetail(
            id = o.str("id").ifBlank { planId },
            title = o.str("title"),
            planJson = plan.toString(),
            checkins = checkins,
        )
    }

    /**
     * 把一条打卡推到云端。
     * 失败抛异常，调用方负责留在队列里下次重试。
     */
    suspend fun pushCheckin(
        planId: String,
        date: String,
        taskIndex: Int,
        status: String,
        hours: Double?,
    ) = withContext(Dispatchers.IO) {
        val body = JSONObject().apply {
            put("date", date)
            put("taskIndex", taskIndex)
            put("status", status)
            if (hours != null) put("actualHours", hours)
        }.toString()
        request("/api/plans/$planId/checkin", "POST", body)
    }

    suspend fun fetchPet(): PetState = withContext(Dispatchers.IO) {
        PetState.from(request("/api/pet"))
    }

    /**
     * 打完卡，让卷卷针对刚做完的这一项说一句。
     *
     * 服务端会先判里程碑（第一项、全做完、连续天数），不走模型；
     * 其他情况才调 AI，最多等 5 秒，超时用模板。
     * 网络不通时返回 null，调用方自己决定要不要说话——打卡本身不能因此失败。
     */
    suspend fun reactToCheckin(planId: String, taskIndex: Int, done: Boolean): String? =
        withContext(Dispatchers.IO) {
            runCatching {
                val body = JSONObject().apply {
                    put("planId", planId)
                    put("taskIndex", taskIndex)
                    put("status", if (done) "done" else "none")
                }.toString()
                request("/api/pet/react", "POST", body).str("line")
            }.getOrNull()?.takeIf { it.isNotBlank() }
        }

    /**
     * 跟卷卷说一句话，它解析成动作（改每天时长 / 删除 / 新建…）。
     * 返回原始 JSON，字段见服务端 pet/chat。
     *
     * @param draft 上一轮收集到一半的"新建计划草稿"；服务端会接着往里补
     * @param syllabus 刚刚上传课件解析出来的大纲；会原文写进草稿
     */
    suspend fun petChat(
        message: String,
        history: List<Pair<String, String>>,
        draft: JSONObject? = null,
        syllabus: String? = null,
    ): JSONObject =
        withContext(Dispatchers.IO) {
            val arr = JSONArray()
            history.takeLast(10).forEach { (role, text) ->
                arr.put(
                    JSONObject().apply {
                        put("role", role)
                        // 服务端读的是 text，不是 content
                        put("text", text)
                    },
                )
            }
            val body = JSONObject().apply {
                put("message", message)
                put("history", arr)
                if (draft != null && draft.length() > 0) put("draft", draft)
                if (!syllabus.isNullOrBlank()) put("syllabus", syllabus)
            }.toString()
            request("/api/pet/chat", "POST", body)
        }

    /** 执行卷卷解析出来的动作 */
    suspend fun petAct(action: JSONObject, planId: String? = null): JSONObject =
        withContext(Dispatchers.IO) {
            val body = JSONObject().apply {
                put("action", action)
                if (planId != null) put("planId", planId)
            }.toString()
            request("/api/pet/act", "POST", body)
        }
    /* ---------------- 卷卷：感知 / 建议 / 计划调整 ---------------- */

    /**
     * 今日建议 + 真实状态快照。
     *
     * @param proactive true = 主动推送（服务端会看冷却和免打扰）
     */
    suspend fun petAdvice(proactive: Boolean = false): JSONObject =
        withContext(Dispatchers.IO) {
            request(if (proactive) "/api/pet/advice?proactive=1" else "/api/pet/advice")
        }

    /** 预览一次计划调整（不落库） */
    suspend fun petPlanPreview(type: String, planId: String, extra: JSONObject? = null): PlanChangePreview =
        withContext(Dispatchers.IO) {
            val body = JSONObject().apply {
                put("mode", "preview")
                put("type", type)
                put("planId", planId)
                extra?.keys()?.forEach { k -> put(k, extra.get(k)) }
            }.toString()

            val o = request("/api/pet/plan", "POST", body)
            if (o.has("error")) throw ApiException(o.str("error"))

            val diff = o.optJSONObject("diff") ?: JSONObject()
            val samples = JSONArray()
            diff.optJSONArray("sample")?.let { arr ->
                for (i in 0 until arr.length()) {
                    val s = arr.optJSONObject(i) ?: continue
                    samples.put(
                        ChangeSample(
                            date = s.str("date"),
                            beforeCount = s.optInt("beforeCount"),
                            afterCount = s.optInt("afterCount"),
                            beforeHours = s.optDouble("beforeHours", 0.0),
                            afterHours = s.optDouble("afterHours", 0.0),
                        ),
                    )
                }
            }

            PlanChangePreview(
                type = o.str("type"),
                planId = o.str("planId"),
                title = o.str("title"),
                summary = o.str("summary"),
                changedDays = diff.optInt("changedDays"),
                frozenDays = diff.optInt("frozenDays"),
                hoursBefore = diff.optDouble("hoursBefore", 0.0),
                hoursAfter = diff.optDouble("hoursAfter", 0.0),
                samples = (0 until samples.length()).map { samples.getJSONObject(it) }.map {
                    ChangeSample(
                        date = it.getString("date"),
                        beforeCount = it.getInt("beforeCount"),
                        afterCount = it.getInt("afterCount"),
                        beforeHours = it.getDouble("beforeHours"),
                        afterHours = it.getDouble("afterHours"),
                    )
                },
                planJson = o.optJSONObject("preview")?.toString() ?: "{}",
            )
        }

    /** 确认执行：把预览结果提交上去 */
    suspend fun petPlanApply(type: String, planId: String, previewJson: String, summary: String): String =
        withContext(Dispatchers.IO) {
            val body = JSONObject().apply {
                put("mode", "apply")
                put("type", type)
                put("planId", planId)
                put("summary", summary)
                put("preview", JSONObject(previewJson))
            }.toString()

            val o = request("/api/pet/plan", "POST", body)
            if (o.has("error")) throw ApiException(o.str("error"))
            o.str("actionId")
        }

    /** 撤销一次调整 */
    suspend fun petPlanUndo(actionId: String? = null): Boolean =
        withContext(Dispatchers.IO) {
            val body = JSONObject().apply {
                put("mode", "undo")
                if (!actionId.isNullOrBlank()) put("actionId", actionId)
            }.toString()
            val o = request("/api/pet/plan", "POST", body)
            if (o.has("error")) throw ApiException(o.str("error"))
            o.optBoolean("restored", false)
        }

    /** 当前有没有可撤销的调整 */
    suspend fun petUndoable(): Undoable? =
        withContext(Dispatchers.IO) {
            val o = request("/api/pet/plan")
            val u = o.optJSONObject("undoable") ?: return@withContext null
            Undoable(u.str("id"), u.str("summary"))
        }

    /** 卷卷的记忆（用户可看、可清、可关） */
    suspend fun petMemory(): JSONObject = withContext(Dispatchers.IO) { request("/api/pet/memory") }

    /** 改记忆设置：开关 / 免打扰 / 删一条 / 全清 */
    suspend fun petMemoryUpdate(body: JSONObject): JSONObject =
        withContext(Dispatchers.IO) { request("/api/pet/memory", "POST", body.toString()) }

    /* ---------------- 专注会话同步（搭子页/Web 看"正在学"） ---------------- */

    /**
     * 把一次会话动作同步到服务端。
     *
     * action: start / ping / pause / resume / end
     * 服务端会自己算净时长；本地先算一份保证离线也能用。
     * 同步失败不影响本地计时（离线优先）。
     */
    suspend fun sessionSync(action: String, body: JSONObject = JSONObject()): JSONObject =
        withContext(Dispatchers.IO) {
            body.put("action", action)
            request("/api/study-session", "POST", body.toString())
        }

    /** 读当前会话（用于发现"服务端还在跑但本地已结束"的异常） */
    suspend fun fetchSession(): JSONObject = withContext(Dispatchers.IO) {
        request("/api/study-session")
    }

    /* ---------------- 设置（云端持久化） ---------------- */

    /** 读云端设置（含默认值） */
    suspend fun fetchSettings(): JSONObject = withContext(Dispatchers.IO) {
        request("/api/settings").optJSONObject("settings") ?: JSONObject()
    }

    /** 写云端设置，一次可改多个字段 */
    suspend fun updateSettings(patch: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        request("/api/settings", "POST", patch.toString()).optJSONObject("settings") ?: JSONObject()
    }

    /* ---------------- 个人中心统计 ---------------- */

    /** 真实统计：日历 / 累计时长 / 任务完成 / 连续天数 */
    suspend fun profileStats(): JSONObject = withContext(Dispatchers.IO) {
        request("/api/me/stats")
    }

    /** 数据导出（返回原始 JSON 文本，调用方自己落文件） */
    suspend fun exportDataRaw(): String = withContext(Dispatchers.IO) {
        val conn = try {
            open("/api/me/export", "GET", null)
        } catch (e: Exception) {
            throw ApiException("连不上服务器，检查网络后重试")
        }
        val code = try { conn.responseCode } catch (e: Exception) {
            throw ApiException("连不上服务器，检查网络后重试")
        }
        val body = readText(conn)
        conn.disconnect()
        if (code == 401) throw ApiException("登录已过期，请重新登录")
        if (code !in 200..299) {
            val msg = runCatching { JSONObject(body).str("error") }.getOrNull()
            throw ApiException(msg?.takeIf { it.isNotBlank() } ?: "导出失败（$code）")
        }
        body
    }
}
