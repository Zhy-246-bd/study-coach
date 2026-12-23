package com.zhy.studycoach.data

import org.json.JSONObject

/**
 * 课件解析结果，来自 /api/parse-file。
 *
 * 服务端会把 pptx/pdf 里的文字抠出来，
 * 能认出章节结构就直接用，认不出才让 AI 归纳。
 */
data class ParseResult(
    /** 提取到的知识点/章节标题，已经跨文件去重 */
    val outline: List<String> = emptyList(),
    /** 拼好的整段文字，直接塞进大纲输入框 */
    val outlineText: String = "",
    /** 每个文件的处理情况 */
    val files: List<FileInfo> = emptyList(),
) {
    data class FileInfo(
        val name: String,
        val ok: Boolean,
        val pages: Int,
        /** heading（按标题认出来的） / ai（AI 归纳的） / none / error */
        val method: String,
        val outline: List<String>,
        val error: String?,
    ) {
        /** 给用户看的一句话说明 */
        val methodText: String
            get() = when (method) {
                "heading" -> "读出 ${outline.size} 个章节"
                "ai" -> "AI 归纳出 ${outline.size} 个知识点"
                "none" -> "没读出结构"
                "error" -> error ?: "解析出错"
                else -> method
            }
    }

    val isEmpty: Boolean get() = outline.isEmpty()

    companion object {
        fun from(o: JSONObject): ParseResult {
            val arr = o.optJSONArray("outline")
            val outline = buildList {
                if (arr != null) {
                    for (i in 0 until arr.length()) {
                        val s = arr.optString(i).trim()
                        if (s.isNotEmpty()) add(s)
                    }
                }
            }

            val fArr = o.optJSONArray("files")
            val files = buildList {
                if (fArr != null) {
                    for (i in 0 until fArr.length()) {
                        val f = fArr.optJSONObject(i) ?: continue
                        val oArr = f.optJSONArray("outline")
                        val oList = buildList {
                            if (oArr != null) {
                                for (j in 0 until oArr.length()) {
                                    val s = oArr.optString(j).trim()
                                    if (s.isNotEmpty()) add(s)
                                }
                            }
                        }
                        add(
                            FileInfo(
                                name = f.str("name"),
                                ok = f.optBoolean("ok"),
                                pages = f.optInt("pages"),
                                method = f.str("method"),
                                outline = oList,
                                error = f.optString("error").takeIf { it.isNotBlank() },
                            ),
                        )
                    }
                }
            }

            return ParseResult(
                outline = outline,
                outlineText = o.str("outlineText").ifBlank { outline.joinToString("\n") },
                files = files,
            )
        }
    }
}