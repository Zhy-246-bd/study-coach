package com.zhy.studycoach.ui

/**
 * 卷卷对话里的一条内容。
 *
 * 用 sealed interface 而不是若干个平行列表，
 * 好处是界面渲染只需要一个 when，不会漏分支。
 */
sealed interface PetTurn {

    /** 我说的话 */
    data class Mine(val text: String) : PetTurn

    /** 卷卷回的话 */
    data class Reply(val text: String) : PetTurn

    /** 系统提示：改成功了 / 失败了 / 放弃了 */
    data class Note(val text: String, val ok: Boolean) : PetTurn

    /** 等用户确认：卡片里显示 summary */
    data class Confirm(val summary: String) : PetTurn
}