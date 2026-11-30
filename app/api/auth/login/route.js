import { findUserByAccount } from '@/lib/repo';
import { verifyPassword, createSession } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json();
    const raw = typeof body.call === 'string' ? body.call : body.account || body.username || body.phone || '';
    const account = String(raw).trim();
    const password = body.password;

    if (!account || typeof password !== 'string') throw new Error('请输入手机号和密码');

    const user = await findUserByAccount(account);

    // 用户不存在时也走一遍校验，避免通过响应时间判断账号是否存在
    const ok = user
      ? verifyPassword(password, user.password_hash)
      : verifyPassword(password, 'scrypt:00:00');

    if (!ok || !user) {
      return Response.json({ error: '手机号或密码不对' }, { status: 401 });
    }

    await createSession(user.id);
    return Response.json({ user: { id: user.id, username: user.username } });
  } catch (err) {
    return Response.json({ error: err?.message || '登录失败' }, { status: 400 });
  }
}

