import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getSettings } from '@/lib/user-settings';
import { listMemories, memoryEnabled, getQuiet } from '@/lib/pet-memory';
import SettingsClient from '../settings-client';
import PrivacyToggle from '../privacy-toggle';
import StudyPrefs from '../study-prefs';
import PetSettings from '../pet-settings';
import SettingSwitch from '../setting-switch';

export const dynamic = 'force-dynamic';

/** 设置分组：每个分组一个二级页面 */
const SECTIONS = {
  appearance: { title: '外观', desc: '主题与配色' },
  study: { title: '学习偏好', desc: '学习目标、提醒、专注与休息时长' },
  pet: { title: '卷卷', desc: '主动提醒、免打扰、悬浮显示与 AI 记忆' },
  privacy: { title: '隐私', desc: '搭子能看到你哪些内容' },
  data: { title: '数据管理', desc: '学习报告与数据导出' },
  about: { title: '关于', desc: '版本与说明' },
};

export default async function SettingsSectionPage({ params }) {
  const { section } = await params;
  if (!SECTIONS[section]) redirect('/me/settings');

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

  const meta = SECTIONS[section];

  return (
    <div className="wrap">
      <header className="page-head">
        <div>
          <Link className="back" href="/me/settings">← 设置</Link>
          <h1 className="page-title" style={{ marginTop: 8 }}>{meta.title}</h1>
          <p className="page-sub">{meta.desc}</p>
        </div>
      </header>

      <div className="card">
        {section === 'appearance' && (
          <>
            <SettingsClient />
            <p className="setting-note">跟随系统时，会随手机的深色模式自动切换。</p>
          </>
        )}

        {section === 'study' && <StudyPrefs initial={settings} />}

        {section === 'pet' && <PetSettings initial={settings} memory={memoryState} />}

        {section === 'privacy' && (
          <>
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
          </>
        )}

        {section === 'data' && (
          <>
            <p className="setting-note">
              学习报告：把学习时长、日历热力图、最近 14 天柱状图、各计划完成度和卷卷记忆汇总成一页，可打印成 PDF。
            </p>
            <a className="btn-ghost" href="/api/me/report" target="_blank" rel="noreferrer">查看学习报告（HTML）</a>
            <p className="setting-note" style={{ marginTop: 16 }}>
              原始数据导出（JSON）：给程序用的完整学习记录，包含计划、打卡、自习记录、设置和记忆。
            </p>
            <a className="btn-ghost" href="/api/me/export" download>导出原始数据（JSON）</a>
          </>
        )}

        {section === 'about' && (
          <>
            <p className="setting-note">学习教练 · 数据存在账号里，同步到云端后可跨设备使用。</p>
          </>
        )}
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
