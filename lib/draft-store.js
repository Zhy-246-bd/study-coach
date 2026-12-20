// 计划草稿：AI 只跑一次，用户确认时复用同一份结果。
//
// 修的问题（验收方指出）：
//   表单先 POST preview、再 POST 保存，每次都会 generatePlan → 调 AI；
//   用户点"确认"时又走一遍 preview + save，累计 3 次以上，
//   而且保存下来的和用户看到的**不是同一份计划**（AI 有随机性）。
//
// 现在：
//   1. POST /api/plan（preview）→ 服务端生成一次，存成草稿，返回 draft_id
//   2. 用户选择后 POST /api/plan/confirm {draftId, choice}
//   3. 服务端按 draftId 取出**同一份** plan，只做确定性重排（不调 AI）
//
// 草稿用签名防止被篡改：客户端只拿到 draft_id，内容存在服务端内存。
// 短期有效（30 分钟），用完即删，防止重复确认导致重复落库。

import crypto from 'node:crypto';

/** 草稿有效期（毫秒） */
const TTL = 30 * 60 * 1000;
/** 最多保留多少份草稿（防止内存无限增长） */
const MAX_DRAFTS = 200;

/**
 * 草稿存内存。
 *
 * 为什么不落库：
 *   - 草稿是临时状态，用户取消后不该留痕迹
 *   - serverless 环境下多个实例内存不共享，但同一个请求链内是够用的；
 *     如果将来要多实例，把这份换成 Redis/Turso 表即可，接口不变
 */
const store = new Map();

function prune() {
  const now = Date.now();
  for (const [id, d] of store) {
    if (d.expiresAt < now) store.delete(id);
  }
  // 太多时删最旧的
  if (store.size > MAX_DRAFTS) {
    const sorted = [...store.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt);
    for (let i = 0; i < sorted.length - MAX_DRAFTS; i += 1) {
      store.delete(sorted[i][0]);
    }
  }
}

/**
 * 存一份草稿。
 *
 * @returns {{draftId: string, expiresAt: number}}
 */
export function saveDraft(userId, { plan, conflict, budget, goal, history }) {
  prune();

  const draftId = crypto.randomBytes(18).toString('base64url');
  store.set(draftId, {
    draftId,
    userId,
    plan,
    conflict,
    budget,
    goal,
    history,
    createdAt: Date.now(),
    expiresAt: Date.now() + TTL,
    // 用过一次就作废，防止重复确认重复落库
    consumed: false,
  });

  return { draftId, expiresAt: Date.now() + TTL };
}

/**
 * 取草稿并**立即**标记为已消费（原子操作）。
 *
 * 为什么合在一起：
 *   并发两个 confirm 请求时，如果"取"和"标记消费"分两步，
 *   两个请求可能都通过检查、都落库，造成重复写入。
 *   Node 是单线程，这个函数内部没有任何 await，
 *   所以从"检查 consumed"到"set consumed=true"中间不会被打断——
 *   第二个请求一定看到 consumed=true 而被拒绝。
 *
 * @returns {{ok: true, draft} | {ok: false, reason}}
 */
export function takeDraft(draftId, userId) {
  const d = store.get(draftId);

  if (!d) return { ok: false, reason: '草稿不存在（可能已过期，请重新生成）' };
  if (d.userId !== userId) return { ok: false, reason: '这份草稿不属于你' };
  if (d.expiresAt < Date.now()) {
    store.delete(draftId);
    return { ok: false, reason: '草稿已过期（30 分钟内没确认），请重新生成' };
  }
  if (d.consumed) return { ok: false, reason: '这份草稿已经用过了，请重新生成' };

  // ★ 关键：同步标记，不能有任何 await 在这之前
  d.consumed = true;
  d.consumedAt = Date.now();

  return { ok: true, draft: d };
}

/**
 * 把草稿"还回去"——用于确认过程中遇到需要用户重新决定的情况
 * （比如预算变了），此时不应消耗掉草稿。
 */
export function releaseDraft(draftId) {
  const d = store.get(draftId);
  if (d && d.expiresAt > Date.now()) d.consumed = false;
}

/** 删除草稿（真正落库后） */
export function consumeDraft(draftId) {
  store.delete(draftId);
}

/** 给测试用：当前草稿数 */
export function draftCount() {
  prune();
  return store.size;
}