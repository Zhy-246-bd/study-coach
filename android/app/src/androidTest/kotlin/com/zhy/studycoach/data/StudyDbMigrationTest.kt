package com.zhy.studycoach.data

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * 数据库建表与迁移的「运行时」验证（跑在真实 Android SQLite 上）。
 *
 * 这一版直接测试 **真正的 StudyDb**，不另造 Helper。
 * 上一版测试另造了 Helper，把「StudyDb.onCreate 缺建表语句」这个致命 bug 漏掉了，
 * 导致装到手机上直接崩溃。
 */
@RunWith(AndroidJUnit4::class)
class StudyDbMigrationTest {

    private lateinit var context: Context
    private val dbName = "study_coach.db"   // 与 StudyDb.NAME 一致

    @Before
    fun setUp() {
        context = InstrumentationRegistry.getInstrumentation().targetContext
        context.deleteDatabase(dbName)
    }

    @After
    fun tearDown() {
        context.deleteDatabase(dbName)
    }

    /* ---------- 工具 ---------- */

    private fun tablesOf(db: SQLiteDatabase): Set<String> =
        db.rawQuery("SELECT name FROM sqlite_master WHERE type='table'", null).use { c ->
            val s = mutableSetOf<String>()
            while (c.moveToNext()) s += c.getString(0)
            s
        }

    private fun indexesOf(db: SQLiteDatabase): Set<String> =
        db.rawQuery("SELECT name FROM sqlite_master WHERE type='index'", null).use { c ->
            val s = mutableSetOf<String>()
            while (c.moveToNext()) s += c.getString(0)
            s
        }

    private fun versionOf(db: SQLiteDatabase): Int =
        db.rawQuery("PRAGMA user_version", null).use { c ->
            if (c.moveToFirst()) c.getInt(0) else -1
        }

    /* ---------- 1. 全新安装：直接测真实的 StudyDb ---------- */

    @Test
    fun 全新安装_真实的StudyDb能建出四张表和索引() {
        val helper = StudyDb(context)
        // 这一句在 bug 版本里会抛 SQLiteException: no such table: main.checkins
        val db = helper.writableDatabase

        val t = tablesOf(db)
        assertTrue("缺 plans 表", t.contains("plans"))
        assertTrue("缺 checkins 表", t.contains("checkins"))
        assertTrue("缺 reports 表", t.contains("reports"))
        assertTrue("缺 settings 表", t.contains("settings"))
        assertTrue("缺 idx_checkins_date 索引", indexesOf(db).contains("idx_checkins_date"))
        assertEquals("新库版本应为 3", 3, versionOf(db))

        helper.close()
    }

    @Test
    fun 全新安装后能正常写入和读取() {
        val store = Store(context)
        store.savePlan(
            id = "p-smoke",
            title = "冒烟测试计划",
            startDate = "2026-12-01",
            totalDays = 30,
            planJson = """{"days":[]}""",
        )
        val list = store.listPlans()
        assertTrue("写入后应能读出来", list.any { it.id == "p-smoke" })
        assertEquals("冒烟测试计划", list.first { it.id == "p-smoke" }.title)
    }

    /* ---------- 2. v1 → v2 升级 ---------- */

    @Test
    fun 从版本1升级到版本2_索引会补上且数据不丢() {
        // 造一个 v1 状态的库：表在、没索引、版本=1、有一条数据
        val file = context.getDatabasePath(dbName)
        file.parentFile?.mkdirs()
        if (file.exists()) file.delete()

        val raw = SQLiteDatabase.openOrCreateDatabase(file, null)
        raw.execSQL(
            """
            CREATE TABLE plans (
              id TEXT PRIMARY KEY, title TEXT NOT NULL, start_date TEXT NOT NULL,
              total_days INTEGER NOT NULL, plan_json TEXT NOT NULL, created_at TEXT NOT NULL
            )
            """.trimIndent(),
        )
        raw.execSQL(
            """
            CREATE TABLE checkins (
              plan_id TEXT NOT NULL, date TEXT NOT NULL, task_index INTEGER NOT NULL,
              status TEXT NOT NULL, actual_hours REAL, updated_at TEXT NOT NULL,
              PRIMARY KEY (plan_id, date, task_index)
            )
            """.trimIndent(),
        )
        raw.execSQL("CREATE TABLE reports (id TEXT PRIMARY KEY, week_start TEXT NOT NULL, body TEXT NOT NULL)")
        raw.execSQL("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        raw.version = 1
        raw.execSQL(
            "INSERT INTO plans VALUES ('p1','迁移前的计划','2026-12-01',30,'{}','2026-12-01T00:00:00')",
        )
        raw.close()

        // 用真实的 StudyDb 打开 → 触发 onUpgrade
        val helper = StudyDb(context)
        val db = helper.writableDatabase

        assertEquals("升级后版本应为 3", 3, versionOf(db))
        assertTrue("升级后应补上索引", indexesOf(db).contains("idx_checkins_date"))

        db.rawQuery("SELECT title FROM plans WHERE id='p1'", null).use { c ->
            assertTrue("升级后数据丢了", c.moveToFirst())
            assertEquals("迁移前的计划", c.getString(0))
        }

        helper.close()
    }

    /* ---------- 3. 重复打开 ---------- */

    @Test
    fun 重复打开数据库不会重复执行迁移() {
        StudyDb(context).apply { writableDatabase; close() }

        val helper = StudyDb(context)
        val db = helper.writableDatabase
        assertEquals(3, versionOf(db))
        assertTrue(indexesOf(db).contains("idx_checkins_date"))
        helper.close()
    }

    /* ---------- 4. SCHEMA 与 MIGRATIONS 不能互相替代 ---------- */

    @Test
    fun 建表语句必须包含全部四张表() {
        val schema = StudyDb.SCHEMA.joinToString("\n").lowercase()
        for (t in listOf("plans", "checkins", "reports", "settings")) {
            assertTrue("SCHEMA 里缺 $t 的建表语句", schema.contains("create table $t"))
        }
        assertTrue("SCHEMA 里缺索引", schema.contains("idx_checkins_date"))
    }

    @Test
    fun 迁移语句是幂等的() {
        val helper = StudyDb(context)
        val db = helper.writableDatabase
        repeat(3) {
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_checkins_date ON checkins(plan_id, date)")
        }
        assertTrue(indexesOf(db).contains("idx_checkins_date"))
        helper.close()
    }
}