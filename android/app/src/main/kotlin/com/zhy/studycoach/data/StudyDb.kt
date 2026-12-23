package com.zhy.studycoach.data

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

/**
 * 本地数据库。全部数据存在手机里，关掉应用再打开还在。
 * 四张表：
 *  - plans     计划（整份计划的 JSON，和网页端结构一致）
 *  - checkins  打卡记录（哪份计划的哪天的第几项，是否完成）
 *  - reports   周报（每周一次的快照）
 *  - settings  设置（昵称、提醒开关等键值对）
 *
 * 建表：onCreate 用 SCHEMA 里的完整建表语句（含索引）。
 * 升级：onUpgrade 按 MIGRATIONS 逐级补做缺的那几步。
 *
 * 注意两者是分开的：
 *  - SCHEMA 是「从零建到最新版」
 *  - MIGRATIONS 是「从旧版升到新版」
 * 不能混用，否则会出现「新建库缺建表语句」或「升级时重建表丢数据」。
 */
class StudyDb(context: Context) : SQLiteOpenHelper(context, NAME, null, VERSION) {

    override fun onCreate(db: SQLiteDatabase) {
        // 全新安装：完整建表（含索引）
        SCHEMA.forEach { db.execSQL(it) }
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // 从旧版本逐级升到新版本，只补做缺的那几步
        MIGRATIONS.forEach { step ->
            if (step.fromVersion in oldVersion until newVersion) {
                db.execSQL(step.sql)
            }
        }
        // 3 → 4 除了建表还要建索引，单独补
        if (oldVersion < 4 && newVersion >= 4) {
            db.execSQL(POST_MIGRATION_4)
        }
        // 4 → 5 建专注会话表，索引单独补（SQLite 一次只能一条 DDL）
        if (oldVersion < 5 && newVersion >= 5) {
            db.execSQL(POST_MIGRATION_5)
        }
    }

    /**
     * 数据库每一版的变化。
     * fromVersion = 这一条 SQL 是「从第几版升到下一版」用的。
     */
    internal data class Migration(val fromVersion: Int, val sql: String)

    companion object {
        private const val NAME = "study_coach.db"

        /** 当前数据结构版本，改动表结构就 +1，并在 MIGRATIONS 里加一条 */
        private const val VERSION = 7

        /** 全新安装时的完整建表语句 */
        internal val SCHEMA = listOf(
            """
            CREATE TABLE plans (
              id          TEXT PRIMARY KEY,
              title       TEXT NOT NULL,
              start_date  TEXT NOT NULL,
              total_days  INTEGER NOT NULL,
              plan_json   TEXT NOT NULL,
              created_at  TEXT NOT NULL,
              archived_at INTEGER
            )
            """.trimIndent(),
            """
            CREATE TABLE checkins (
              plan_id      TEXT NOT NULL,
              date         TEXT NOT NULL,
              task_index   INTEGER NOT NULL,
              status       TEXT NOT NULL,
              actual_hours REAL,
              updated_at   TEXT NOT NULL,
              PRIMARY KEY (plan_id, date, task_index)
            )
            """.trimIndent(),
            """
            CREATE TABLE reports (
              id         TEXT PRIMARY KEY,
              plan_id    TEXT NOT NULL,
              week_start TEXT NOT NULL,
              body       TEXT NOT NULL
            )
            """.trimIndent(),
            """
            CREATE TABLE settings (
              key   TEXT PRIMARY KEY,
              value TEXT NOT NULL
            )
            """.trimIndent(),
            "CREATE INDEX idx_checkins_date ON checkins(plan_id, date)",
            // 云端同步：没推上去的打卡先排在这里，联网后补推
            """
            CREATE TABLE pending_checkins (
              plan_id     TEXT NOT NULL,
              date        TEXT NOT NULL,
              task_index  INTEGER NOT NULL,
              status      TEXT NOT NULL,
              hours       REAL,
              seq         INTEGER NOT NULL,
              PRIMARY KEY (plan_id, date, task_index)
            )
            """.trimIndent(),
            "CREATE INDEX idx_pending_seq ON pending_checkins(seq)",
            // 专注自习会话：本地记，净时长按 net_ms 算（已扣暂停）
            """
            CREATE TABLE focus_sessions (
              id          TEXT PRIMARY KEY,
              started_at  INTEGER NOT NULL,
              ended_at    INTEGER,
              paused_ms   INTEGER NOT NULL DEFAULT 0,
              paused_at   INTEGER,
              net_ms      INTEGER,
              plan_id     TEXT,
              task_date   TEXT,
              task_index  INTEGER,
              mode        TEXT NOT NULL DEFAULT 'free',
              pomodoro_min INTEGER,
              tasks_done  INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent(),
            "CREATE INDEX idx_focus_started ON focus_sessions(started_at)",
        )

        /**
         * 每一版的增量变化。
         * 1 → 2：给打卡表加索引（v1 建表时没有这条索引）
         * 2 → 3：周报表补 plan_id 列（原先删计划时会因缺列崩溃）
         * 3 → 4：加待同步队列表，打卡先本地生效、联网后再补推云端
         */
        internal val MIGRATIONS = listOf(
            Migration(
                fromVersion = 1,
                sql = "CREATE INDEX IF NOT EXISTS idx_checkins_date ON checkins(plan_id, date)",
            ),
            Migration(
                fromVersion = 2,
                sql = "ALTER TABLE reports ADD COLUMN plan_id TEXT NOT NULL DEFAULT ''",
            ),
            Migration(
                fromVersion = 3,
                // execSQL 一次只能跑一条语句，所以要拆成两个 Migration；
                // 但 Migration 的 fromVersion 相同只会执行一次，
                // 所以这里把建索引并进建表这一步之后单独再写一条。
                sql = """
                    CREATE TABLE IF NOT EXISTS pending_checkins (
                      plan_id     TEXT NOT NULL,
                      date        TEXT NOT NULL,
                      task_index  INTEGER NOT NULL,
                      status      TEXT NOT NULL,
                      hours       REAL,
                      seq         INTEGER NOT NULL,
                      PRIMARY KEY (plan_id, date, task_index)
                    )
                """.trimIndent(),
            ),
            Migration(
                fromVersion = 4,
                // 4 → 5：专注会话表。
                // 只新增表，不动已有数据 —— 老用户升级后计划、打卡原样保留。
                sql = """
                    CREATE TABLE IF NOT EXISTS focus_sessions (
                      id          TEXT PRIMARY KEY,
                      started_at  INTEGER NOT NULL,
                      ended_at    INTEGER,
                      paused_ms   INTEGER NOT NULL DEFAULT 0,
                      paused_at   INTEGER,
                      net_ms      INTEGER,
                      plan_id     TEXT,
                      task_date   TEXT,
                      task_index  INTEGER,
                      mode        TEXT NOT NULL DEFAULT 'free',
                      pomodoro_min INTEGER,
                      tasks_done  INTEGER NOT NULL DEFAULT 0
                    )
                """.trimIndent(),
            ),
            Migration(
                fromVersion = 5,
                sql = "CREATE INDEX IF NOT EXISTS idx_focus_started ON focus_sessions(started_at)",
            ),
            Migration(
                fromVersion = 6,
                // 6 → 7：计划归档。只加一列，null = 未归档。
                // 老计划升级后 archived_at 为 null，行为完全不变。
                sql = "ALTER TABLE plans ADD COLUMN archived_at INTEGER",
            ),
        )

        /**
         * 3 → 4 需要建表 + 建索引两条语句。
         * MIGRATIONS 按 fromVersion 匹配，同一个版本号只会执行一条，
         * 所以索引单独放在这里，由 onUpgrade 在升到 4 之后补跑。
         */
        internal const val POST_MIGRATION_4 =
            "CREATE INDEX IF NOT EXISTS idx_pending_seq ON pending_checkins(seq)"

        /**
         * 4 → 5：专注会话表的索引。
         *
         * 迁移安全性说明：
         *   - 只 CREATE TABLE / CREATE INDEX，**不动任何已有表和数据**
         *   - 老用户升级后：plans / checkins / reports / settings 原样保留
         *   - 用 IF NOT EXISTS，重复执行也不会出错
         *   - 全新安装走 SCHEMA，和这里的结果一致
         */
        internal const val POST_MIGRATION_5 =
            "CREATE INDEX IF NOT EXISTS idx_focus_started ON focus_sessions(started_at)"
    }
}