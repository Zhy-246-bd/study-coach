// 专注自习会话。
//
// 这一版加的能力：
//   - 关联具体任务（task 模式），时长可以记到那条任务上
//   - 暂停 / 继续：暂停期间不算学习时间
//   - 番茄钟：到点提醒，但不会自动结束（用户手动结束）
//   - 服务端算净时长，不信客户端传来的数字
//   - 切后台 / 锁屏 / 异常退出：靠 last_ping 判断，超过阈值就当作已结束
//
// 时间口径的核心：净学习时长 = (now - started_at) - paused_ms。
// 所有"学了多久"都用这个公式，前后端一致。

import { all, run } from './db.js';
import { normalizePlanTasks } from './repo.js';
import { randomUUID } from 'node:crypto';
import { todayISO } from './today.js';

/** 超过这么久没心跳，视为会话已中断（不算学习时间） */
export const STALE_HOURS = 3;
/** 单次会话最长可信时长（小时）：超过就截断，防止忘记结束产生的虚假时长 */
export const MAX_SESSION_HOURS = 8;
/** 小于这个分钟数的会话不计入历史（点了开始立刻结束） */
export const MIN_VALID_MINUTES = 1;

function nowISO() {
  return new Date().toISOString();
}

function rowToSession(row) {
  if (!row) return null;
  return {
    id: row.id,
    startedAt: row.started_at,
    lastPing: row.last_ping,
    taskId: row.task_id || null,
    taskIndex: row.task_index === null || row.task_index === undefined
      ? null
      : Number(row.task_index),
    taskDate: row.task_date || null,
    pausedMs: Number(row.paused_ms) || 0,
    // 是否正处于暂停：只看 paused_at。
    // 之前写成 paused_ms > 0 && paused_at，而刚暂停时 paused_ms 还是 0，
    // 于是永远为 false，前端就拿不到暂停状态。
    paused: Boolean(row.paused_at),
    pausedAt: row.paused_at || null,
    mode: row.mode || 'free',
    pomodoroMin: row.pomodoro_min === null ? null : Number(row.pomodoro_min),
  };
}

/**
 * 当前的进行中会话。
 *
 * 过期的（超过 STALE_HOURS 没心跳）会被自动收尾，避免"永远在自习中"。
 */
export async function currentSession(userId) {
  const rows = await all(
    `SELECT * FROM study_sessions
     WHERE user_id = ? AND ended_at IS NULL
     ORDER BY started_at DESC LIMIT 1`,
    [userId],
  );

  if (rows.length === 0) return null;
  const row = rows[0];

  const lastPing = new Date(row.last_ping).getTime();
  const stale = Date.now() - lastPing > STALE_HOURS * 3600 * 1000;

  if (stale) {
    // 收尾：用最后一次心跳当结束时间，这样不会把挂机时间算成学习
    await run(
      'UPDATE study_sessions SET ended_at = ?, net_seconds = ? WHERE id = ?',
      [row.last_ping, Math.max(0, Math.round((lastPing - new Date(row.started_at).getTime()) / 1000) - Math.round((Number(row.paused_ms) || 0) / 1000)), row.id],
    );
    return null;
  }

  return rowToSession(row);
}

/**
 * 开始自习。
 *
 * @param {string} userId
 * @param {object} opts
 * @param {string} [opts.taskId]       关联的计划 id
 * @param {number} [opts.taskIndex]    关联的任务序号
 * @param {string} [opts.mode]         free | task | pomodoro
 * @param {number} [opts.pomodoroMin]  番茄钟分钟数
 */
export async function startSession(userId, opts = {}) {
  const existing = await currentSession(userId);
  if (existing) return existing;

  const id = randomUUID();
  const mode = ['free', 'task', 'pomodoro'].includes(opts.mode) ? opts.mode : 'free';

  // ---- 任务归属校验 ----
  //
  // 之前这里直接把前端传来的 taskId/taskIndex 写库，前端随便传个 id
  // 就能对着"别人的计划"记时长。这里做完整校验：
  //   1. planId 必须是字符串
  //   2. 这份计划必须属于当前用户
  //   3. 日期必须真实存在于计划里
  //   4. taskIndex 必须是那天的有效序号
  // 任一不满足 → 直接抛错，不静默降级成自由自习
  // （静默降级更危险：用户以为在记任务时长，其实记成了自由自习）
  let taskId = null;
  let taskIndex = null;
  let taskDate = null;

  const hasTask = opts.taskId !== undefined && opts.taskId !== null && opts.taskId !== '';
  if (hasTask) {
    await assertTaskBelongsToUser(userId, opts.taskId, opts.taskDate, opts.taskIndex);
    taskId = String(opts.taskId);
    taskIndex = Number(opts.taskIndex);
    taskDate = opts.taskDate ? String(opts.taskDate).slice(0, 10) : todayISO();
  }

  const pomodoroMin = mode === 'pomodoro' && Number.isFinite(Number(opts.pomodoroMin))
    ? Math.min(180, Math.max(1, Math.round(Number(opts.pomodoroMin))))
    : null;

  await run(
    `INSERT INTO study_sessions
       (id, user_id, started_at, last_ping, tasks_done, task_id, task_index, task_date, paused_ms, mode, pomodoro_min)
     VALUES (?, ?, ?, ?, 0, ?, ?, ?, 0, ?, ?)`,
    [id, userId, nowISO(), nowISO(), taskId, taskIndex, taskDate, mode, pomodoroMin],
  );

  return currentSession(userId);
}

/**
 * 校验一个任务确实存在、且属于这个用户。
 *
 * 抛出的错误会原样显示给用户，所以文案要具体。
 */
async function assertTaskBelongsToUser(userId, planId, date, index) {
  if (typeof planId !== 'string' || !planId.trim()) {
    throw Object.assign(new Error('任务所属计划无效'), { status: 400 });
  }

  const rows = await all(
    'SELECT id, plan FROM goals WHERE id = ? AND user_id = ?',
    [planId, userId],
  );
  if (rows.length === 0) {
    // 不区分"不存在"和"不是你的"，避免探测别人有没有这份计划
    throw Object.assign(new Error('计划不存在'), { status: 404 });
  }

  let plan;
  try {
    plan = normalizePlanTasks(JSON.parse(rows[0].plan));
  } catch {
    throw Object.assign(new Error('计划数据损坏'), { status: 500 });
  }

  const d = date ? String(date).slice(0, 10) : null;
  if (!d) {
    throw Object.assign(new Error('任务缺少日期'), { status: 400 });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    throw Object.assign(new Error('日期格式应为 YYYY-MM-DD'), { status: 400 });
  }

  const day = (plan?.days || []).find((x) => x.date === d);
  if (!day) {
    throw Object.assign(new Error(`计划里没有 ${d}`), { status: 404 });
  }

  const idx = Number(index);
  if (!Number.isInteger(idx) || idx < 0) {
    throw Object.assign(new Error('任务序号无效'), { status: 400 });
  }

  const tasks = day.tasks || [];
  if (idx >= tasks.length) {
    throw Object.assign(
      new Error(`${d} 只有 ${tasks.length} 个任务，没有第 ${idx} 个`),
      { status: 404 },
    );
  }

  return tasks[idx];
}

/** 心跳：证明用户还在（切后台再回来会补一次） */
export async function pingSession(userId) {
  const s = await currentSession(userId);
  if (!s) return null;
  await run('UPDATE study_sessions SET last_ping = ? WHERE id = ?', [nowISO(), s.id]);
  return currentSession(userId);
}

/**
 * 暂停 / 继续。
 *
 * 暂停期间的时间记录到 paused_ms，不算学习时长。
 */
export async function pauseSession(userId) {
  const s = await currentSession(userId);
  if (!s) return null;

  // 已经在暂停就不重复记
  const rows = await all('SELECT paused_at FROM study_sessions WHERE id = ?', [s.id]);
  if (rows[0]?.paused_at) return currentSession(userId);

  await run(
    'UPDATE study_sessions SET paused_at = ?, last_ping = ? WHERE id = ?',
    [nowISO(), nowISO(), s.id],
  );
  return currentSession(userId);
}

export async function resumeSession(userId) {
  const s = await currentSession(userId);
  if (!s) return null;

  const rows = await all(
    'SELECT paused_at, paused_ms FROM study_sessions WHERE id = ?',
    [s.id],
  );
  const pausedAt = rows[0]?.paused_at;
  if (!pausedAt) return currentSession(userId);

  // 把这次暂停的时长累加进去
  const delta = Math.max(0, Date.now() - new Date(pausedAt).getTime());
  const total = (Number(rows[0].paused_ms) || 0) + delta;

  await run(
    'UPDATE study_sessions SET paused_at = NULL, paused_ms = ?, last_ping = ? WHERE id = ?',
    [total, nowISO(), s.id],
  );
  return currentSession(userId);
}

/**
 * 结束自习。
 *
 * 净时长由服务端算：
 *   net = (now - started_at) - paused_ms
 * 再有两条保护：
 *   - 上限 MAX_SESSION_HOURS（忘记结束的挂机会被截断）
 *   - 小于 MIN_VALID_MINUTES 不计入历史
 *
 * @returns {{minutes, tasksDone, tooShort, netSeconds}}
 */
export async function endSession(userId) {
  const s = await currentSession(userId);
  if (!s) {
    return { minutes: 0, tasksDone: 0, tooShort: true, netSeconds: 0, none: true };
  }

  const rows = await all('SELECT * FROM study_sessions WHERE id = ?', [s.id]);
  const row = rows[0];

  const startedMs = new Date(row.started_at).getTime();
  let pausedMs = Number(row.paused_ms) || 0;

  // 如果结束时会话还处于暂停状态，把这段也补上
  if (row.paused_at) {
    pausedMs += Math.max(0, Date.now() - new Date(row.paused_at).getTime());
  }

  let netMs = Date.now() - startedMs - pausedMs;
  netMs = Math.max(0, Math.min(netMs, MAX_SESSION_HOURS * 3600 * 1000));

  const netSeconds = Math.round(netMs / 1000);
  const minutes = Math.round(netMs / 60000);
  // 精确到 0.1 小时，用于自动填入"实际用时"
  const netHours = Math.round((netMs / 3600000) * 10) / 10;

  const task = row.task_id
    ? {
        planId: row.task_id,
        index: row.task_index,
        // 用开始会话时记下的任务日期，而不是会话开始那天；
        // 跨天时这两个不是一回事
        date: row.task_date || String(row.started_at).slice(0, 10),
      }
    : null;

  if (minutes < MIN_VALID_MINUTES) {
    // 太短：不记历史，但仍然告诉用户结果（不要让他点了结束却毫无反馈）
    await run('DELETE FROM study_sessions WHERE id = ?', [s.id]);
    return { minutes, tasksDone: 0, tooShort: true, netSeconds, netHours, task };
  }

  // 期间完成了几项
  const doneRows = await all(
    `SELECT COUNT(*) AS n FROM checkins c JOIN goals g ON g.id = c.goal_id
     WHERE g.user_id = ? AND c.status = 'done' AND c.updated_at >= ?`,
    [userId, row.started_at],
  ).catch(() => [{ n: 0 }]);
  const tasksDone = Number(doneRows[0]?.n) || 0;

  await run(
    `UPDATE study_sessions
     SET ended_at = ?, last_ping = ?, paused_ms = ?, paused_at = NULL,
         net_seconds = ?, tasks_done = ?
     WHERE id = ?`,
    [nowISO(), nowISO(), pausedMs, netSeconds, tasksDone, s.id],
  );

  return { minutes, tasksDone, tooShort: false, netSeconds, netHours, task };
}

/** 搭子页要看"谁在学" */
export async function studyStates(userIds) {
  if (!userIds || userIds.length === 0) return new Map();
  const placeholders = userIds.map(() => '?').join(',');
  const rows = await all(
    `SELECT id, user_id, started_at, last_ping, paused_at, paused_ms, task_id
     FROM study_sessions
     WHERE ended_at IS NULL AND user_id IN (${placeholders})`,
    userIds,
  );

  const out = new Map();
  const now = Date.now();
  const staleMs = STALE_HOURS * 3600 * 1000;
  const staleIds = [];

  for (const r of rows) {
    const started = new Date(r.started_at).getTime();
    const lastPing = r.last_ping ? new Date(r.last_ping).getTime() : started;

    // 超过 STALE_HOURS 没心跳 → 当作已异常退出。
    // 之前这里直接拿 started_at 算分钟，没做超时清理也没处理暂停，
    // 导致一个崩溃遗留的会话能「连续自习 4670 分钟」。
    if (now - lastPing > staleMs) {
      staleIds.push(r.id);
      out.set(r.user_id, {
        minutes: 0,
        taskId: r.task_id || null,
        paused: false,
        startedAt: r.started_at,
        lastPing: r.last_ping || r.started_at,
        stale: true,
      });
      continue;
    }

    // 暂停中：时间不算学习开始到现在，而是暂停前的时长
    const pausedAt = r.paused_at ? new Date(r.paused_at).getTime() : null;
    const pausedMs = Number(r.paused_ms) || 0;
    let endMs = now;
    if (pausedAt) endMs = pausedAt;
    let mins = Math.floor((endMs - started - pausedMs) / 60000);
    mins = Math.max(0, Math.min(mins, MAX_SESSION_HOURS * 60));

    out.set(r.user_id, {
      minutes: mins,
      taskId: r.task_id || null,
      paused: !!pausedAt,
      startedAt: r.started_at,
      lastPing: r.last_ping || r.started_at,
      stale: false,
    });
  }

  // 顺手把过期的收尾（下次就不再返回它）
  if (staleIds.length > 0) {
    try {
      const marks = staleIds.map(() => '?').join(',');
      const staleRows = await all(`SELECT id, started_at, last_ping, paused_ms FROM study_sessions WHERE id IN (${marks})`, staleIds);
      for (const row of staleRows) {
        const endAt = row.last_ping || row.started_at;
        const net = Math.max(0, Math.round((new Date(endAt).getTime() - new Date(row.started_at).getTime()) / 1000) - Math.round((Number(row.paused_ms) || 0) / 1000));
        await run('UPDATE study_sessions SET ended_at = ?, net_seconds = ? WHERE id = ?', [endAt, net, row.id]);
      }
    } catch { /* 收尾失败不影响返回 */ }
  }

  return out;
}

/**
 * 今天累计学习分钟——走统一口径（已完成任务的真实用时 + 自由自习）。
 *
 * 以前这里只累加会话时长，和打卡数据两套算法对不上。
 */
export async function todayStudyMinutes(userId) {
  const today = new Date().toISOString().slice(0, 10);

  const checkins = await all(
    `SELECT c.date, c.status, c.actual_hours, c.real_hours
     FROM checkins c JOIN goals g ON g.id = c.goal_id
     WHERE g.user_id = ? AND c.date = ?`,
    [userId, today],
  ).catch(() => []);

  const sessions = await all(
    `SELECT started_at, ended_at, task_id, net_seconds FROM study_sessions
     WHERE user_id = ? AND ended_at IS NOT NULL AND date(started_at) = ?`,
    [userId, today],
  ).catch(() => []);

  let taskMin = 0;
  for (const c of checkins) {
    if (c.status !== 'done') continue;
    const real = Number(c.real_hours);
    const actual = Number(c.actual_hours);
    taskMin += (Number.isFinite(real) && real > 0 ? real : (Number.isFinite(actual) && actual > 0 ? actual : 0)) * 60;
  }

  // 只算自由自习（有 task_id 的已经在打卡里了，避免重复）
  let freeMin = 0;
  for (const s of sessions) {
    if (s.task_id) continue;
    const net = Number(s.net_seconds);
    if (Number.isFinite(net) && net > 0) {
      freeMin += net / 60;
    } else if (s.started_at && s.ended_at) {
      freeMin += Math.max(0, (new Date(s.ended_at) - new Date(s.started_at)) / 60000);
    }
  }

  return Math.round(taskMin + freeMin);
}