import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getSettings } from '@/lib/user-settings';
import { listMemories, memoryEnabled, getQuiet } from '@/lib/pet-memory';
import SettingsClient from './settings-client';
import PrivacyToggle from './privacy-toggle';
import StudyPrefs from './study-prefs';
import PetSettings from './pet-settings';
import SettingSwitch from './setting-switch';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const [settings, memories, memOn, quiet] = await Promise.all([
    getSettings(user.id).catch(() => ({})),
    listMemories(user.id).catch(() => []),
    memoryEnabled(user.id).catch(() => true),
    getQuiet(user.id).catch(() => ({ start: 23, end: 7 })),
  ]);

  const label = { preference: '偏好', weak: '薄弱', pattern: '习惯', goal: '目标' };
  const memoryState = {
    enabled: memOn,
    quiet,
    memories: memories.map((m) => ({
      id: m.id,
      kind: m.kind,
      label: label[m.kind] || m.kind,
      text: m.text,
      weight: m.weight,
    })),
  };

  return (
    <div className="wrap">
      <header className="page-head">
        <div>
          <Link className="back" href="/me">← 我的</Link>
          <h1 className="page-title" style={{ marginTop: 8 }}>设置</h1>
        </div>
      </header>

      <div className="card">
        <p className="setting-label">外观</p>
        <SettingsClient />
        <p className="setting-note">跟随系统时，会随手机的深色模式自动切换。</p>
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <StudyPrefs initial={settings} />
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <PetSettings initial={settings} memory={memoryState} />
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <p className="setting-label">隐私</p>
        <PrivacyToggle initial={settings.show_task} />
        <PrivacyRow
          label="搭子能看到我的学习状态"
          desc="是否在学、今天做了几项"
          field="show_status"
          initial={settings.show_status !== false}
        />
        <PrivacyRow
          label="搭子能看到学习时长"
          desc="今天学了多久"
          field="show_hours"
          initial={settings.show_hours !== false}
        />
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <p className="setting-label">数据管理</p>
        <p className="setting-note">
          学习记录导出：把计划、打卡、自习记录、设置和记忆导出成 JSON。
        </p>
        <a className="btn-ghost" href="/api/me/export" download>导出学习记录（JSON）</a>
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <p className="setting-label">关于</p>
        <p className="setting-note">学习教练 · 数据存在账号里，同步到云端后可跨设备使用。</p>
      </div>
    </div>
  );
}

/** 服务端组件里的小开关行（受控走 SettingSwitch） */
function PrivacyRow({ label, desc, field, initial }) {
  return (
    <label className="privacy-row">
      <span>
        <span className="privacy-title">{label}</span>
        <span className="privacy-desc">{desc}</span>
      </span>
      <SettingSwitch field={field} initial={initial} />
    </label>
  );
}
