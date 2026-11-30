import { createUser, findUserByAccount, countUsers, claimOrphanGoals } from '@/lib/repo';
import { hashPassword, createSession } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json();
    const phone = typeof body.phone === 'string' ? body.phone.replace(/\D/g, '') : '';
    const password = body.password;

    if (!/^1[3-9]\d{9}$/.test(phone)) throw new Error('请输入 11 位手机号');
    if (typeof password !== 'string' || password.length < 6) throw new Error('密码至少 6 位');

    const existing = await findUserByAccount(phone);
    if (existing) {
      return Response.json({ error: '这个手机号已经注册过了' }, { status: 409 });
    }

    const id = await createUser(phone, hashPassword(password), phone);

    // 第一个注册的账号接管升级前留下的数据
    const total = await countUsers();
    if (total === 1) await claimOrphanGoals(id);

    await createSession(id);
    return Response.json({ user: { id, username: phone } });
  } catch (err) {
    return Response.json({ error: err?.message || '注册失败' }, { status: 400 });
  }
}

