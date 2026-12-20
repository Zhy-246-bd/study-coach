// 测试账号管理：注册、使用、**保证清理**。
//
// 验收方指出：前几轮的测试脚本注册了 1990000000x 账号却没删，
// 导致数据库用户数从 2 变成 5。这个模块负责保证不再发生。
//
// 用法：
//   const acct = await makeAccount('19900000099');
//   try { ... } finally { await acct.cleanup(); }

const BASE = process.env.TEST_BASE || 'http://127.0.0.1:3000';

/**
 * 创建一个临时测试账号，返回带 cleanup 的句柄。
 */
export async function makeAccount(phone, password = 'test123456') {
  let cookie = '';

  async function call(path, { method = 'GET', body } = {}) {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'manual',
    });
    for (const c of res.headers.getSetCookie?.() || []) {
      if (c.startsWith('sc_session=')) cookie = c.split(';')[0];
    }
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text.slice(0, 200) };
    }
    return { status: res.status, json };
  }

  // 登录或注册
  let r = await call('/api/auth/login', { method: 'POST', body: { phone, password } });
  if (r.status !== 200) {
    await call('/api/auth/register', { method: 'POST', body: { phone, password } });
    r = await call('/api/auth/login', { method: 'POST', body: { phone, password } });
    if (r.status !== 200) throw new Error(`临时账号 ${phone} 无法登录`);
  }

  const createdPlanIds = new Set();

  return {
    phone,
    call,

    /** 记下要清理的计划 */
    trackPlan(id) {
      if (id) createdPlanIds.add(id);
      return id;
    },

    /**
     * 清理：删除本账号创建的所有计划 + 注销账号本身。
     * 清理失败不抛错（不掩盖真正的测试失败），但会打印警告。
     */
    async cleanup() {
      const problems = [];

      // 1. 删计划
      try {
        const list = await call('/api/plans');
        const ids = (list.json?.plans || []).map((p) => p.id);
        const all = [...new Set([...ids, ...createdPlanIds])];
        if (all.length > 0) {
          const del = await call('/api/plans', { method: 'DELETE', body: { ids: all } });
          if (del.status !== 200) problems.push(`删计划 HTTP ${del.status}`);
        }
      } catch (e) {
        problems.push(`删计划异常 ${e.message}`);
      }

      // 2. 注销账号（有专门接口就用接口）
      try {
        const del = await call('/api/auth/account', { method: 'DELETE' });
        if (del.status !== 200) {
          problems.push(`注销账号 HTTP ${del.status}（接口可能不存在，需要手工清理）`);
        }
      } catch (e) {
        problems.push(`注销异常 ${e.message}`);
      }

      if (problems.length) {
        console.log(`  ⚠️ 清理 ${phone} 时有问题：${problems.join('；')}`);
      }
      return problems;
    },
  };
}

/** 检查服务是否在线 */
export async function isServiceUp() {
  try {
    const r = await fetch(`${BASE}/login`, { method: 'GET' });
    return r.ok;
  } catch {
    return false;
  }
}

export { BASE };