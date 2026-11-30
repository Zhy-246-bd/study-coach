import { getCurrentUser } from '@/lib/auth';
import { getUserProfile, updateUserProfile } from '@/lib/repo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });
  return Response.json({ profile: await getUserProfile(user.id) });
}

export async function PATCH(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const body = await request.json();
    const nickname = typeof body?.nickname === 'string' ? body.nickname.trim() : undefined;
    const avatar = typeof body?.avatar === 'string' ? body.avatar : undefined;

    if (nickname !== undefined && (nickname.length < 1 || nickname.length > 16)) {
      throw new Error('昵称 1–16 个字');
    }
    if (avatar !== undefined && !/^data:image\/(png|jpeg|webp);base64,/.test(avatar)) {
      throw new Error('头像格式不对');
    }
    if (avatar && avatar.length > 400_000) {
      throw new Error('头像太大了，换一张小点的');
    }

    const profile = await updateUserProfile(user.id, { nickname, avatar });
    return Response.json({ ok: true, profile });
  } catch (err) {
    return Response.json({ error: err?.message || '保存失败' }, { status: 400 });
  }
}
