import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getSettings } from '@/lib/user-settings';
import { listMemories, memoryEnabled, getQuiet } from '@/lib/pet-memory';

export const dynamic = 'force-dynamic';

/**
 * 设置首页：每个功能一个入口，点进去看具体选项。
 * 原来的"一页平铺 6 个卡片"太乱，改成 索引 → 二级页 的结构。
 */
export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const [settings, memories, memOn, quiet] = await Promise.all([
    getSettings(user.id).catch(() => ({})),
    listMemories(user.id).catch(() => []),
    memoryEnabled(user.id).catch(() => true),
    getQuiet(user.id).catch(() => ({ start: 23, end: 7 })),
  ]);

  const budget = Number(settings.daily_budget ?? 3) || 3;
  const themeLabel = { system: '跟随系统', light: '浅色', dark: '深色' }[settings.theme] || '跟随系统';
  const paletteLabel = { warm: '暖纸', green: '墨绿' }[settings.palette] || '暖纸';
  const fmt = (n) => `${String(n).padStart(2, '0')}:00`;

  const rows = [
    {
      href: '/me/settings/appearance',
      title: '外观',
      value: `${themeLabel} · ${paletteLabel}`,
    },
    {
      href: '/me/settings/study',
      title: '学习偏好',
      value: `每天 ${budget} 小时`,
    },
    {
      href: '/me/settings/pet',
      title: '卷卷',
      value: `${settings.pet_proactive === false ? '提醒关' : '主动提醒'} · ${fmt(quiet.start)}–${fmt(quiet.end)}`,
    },
    {
      href: '/me/settings/privacy',
      title: '隐私',
      value: '搭子可见范围',
    },
    {
      href: '/me/settings/data',
      title: '数据管理',
      value: '学习报告 / 导出',
    },
    {
      href: '/me/settings/about',
      title: '关于',
      value: '学习教练',
    },
  ];

  return (
    <div className="wrap">
      <header className="page-head">
        <div>
          <Link className="back" href="/me">← 我的</Link>
          <h1 className="page-title" style={{ marginTop: 8 }}>设置</h1>
        </div>
      </header>

      <div className="card group">
        {rows.map((r) => (
          <Link key={r.href} className="setting-row" href={r.href}>
            <span>{r.title}</span>
            <span className="row-tail">
              {r.value}
              <span className="chev">›</span>
            </span>
          </Link>
        ))}
      </div>

      <p className="setting-note" style={{ marginTop: 12 }}>
        点进去可以修改具体选项。
      </p>
    </div>
  );
}
