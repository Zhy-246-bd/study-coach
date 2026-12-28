package com.zhy.studycoach.data

/**
 * 二维码内容约定与解析。
 *
 * 生成：`SC:{6 位学习号}`，例如 SC:990073。
 * 解析时允许容错：
 *  - 带 SC: 前缀 → 取后面 6 位
 *  - 直接是一串 6 位数字 → 直接用
 *  - 其他内容 → 返回 null（不是我们的码）
 */
object QrRules {

    const val PREFIX = "SC:"

    /** 生成二维码内容 */
    fun encode(userCode: String): String = PREFIX + userCode.trim()

    private val withPrefix = Regex("SC:(\\d{6})")
    private val onlyDigits = Regex("^\\d{6}$")
    private val anySixDigits = Regex("(\\d{6})")

    /**
     * 从扫码结果里取出学习号。
     * @return 6 位学习号；不是有效内容时返回 null
     */
    fun parse(raw: String?): String? {
        val text = raw?.trim().orEmpty()
        if (text.isEmpty()) return null

        // 1. 标准格式 SC:990073
        withPrefix.find(text)?.let { return it.groupValues[1] }

        // 2. 纯 6 位数字
        if (onlyDigits.matches(text)) return text

        // 3. 退一步：内容里任意一处 6 位数字（兼容别人贴的链接）
        anySixDigits.find(text)?.let { return it.groupValues[1] }

        return null
    }

    /** 解析并给出中文错误提示 */
    fun parseOrExplain(raw: String?): Pair<String?, String?> {
        val code = parse(raw)
        return if (code != null) {
            code to null
        } else {
            null to "这不是卷卷伴学的二维码"
        }
    }
}