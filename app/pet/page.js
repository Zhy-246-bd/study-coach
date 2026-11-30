import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { computePetState, getPetLine, templateLine, STATE_INFO } from '@/lib/pet';
import { todayISO } from '@/lib/today';
import PetScene from './pet-scene';

export const dynamic = 'force-dynamic';

const DAY_CN = ['日', '一', '二', '三', '四', '五', '六'];

export default async function PetPage({ searchParams }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const sp = await searchParams;
  const today = todayISO();
  const stats = await computePetState(user.id, today);

  // 预览模式：?preview=happy 之类，方便看各状态的样子（不调模型）
  const preview = typeof sp?.preview === 'string' && STATE_INFO[sp.preview] ? sp.preview : null;
  if (preview) {
    stats.state = preview;
    stats.info = STATE_INFO[preview];
  }

  const { line } = preview ? { line: templateLine(stats) } : await getPetLine(user.id, stats);
  const left = Math.max(0, stats.todayTotal - stats.todayDone);

  return (
    <div className="wrap">
      <header className="page-head">
        <div>
          <h1 className="page-title">卷卷</h1>
          <p className="page-sub">你的学习伴宠</p>
        </div>
        <span className={`pet-badge pet-${stats.state}`}>{stats.info.cn}</span>
      </header>

      <div className="card pet-card">
        <div className="pet-stage">
          <PetScene state={stats.state} />
          <div className={`zzz ${stats.state === 'sleepy' ? 'on' : ''}`}>
            <span>z</span>
            <span>z</span>
            <span>Z</span>
          </div>
        </div>

        <p className="pet-line">“{line}”</p>

        <Link className="link-btn chat-entry" href="/pet/chat">
          跟卷卷说一句
        </Link>

        <div className="pet-stats">
          <div>
            <b>{stats.streak}</b>
            <span>连续天数</span>
          </div>
          <div>
            <b>{stats.todayDone}/{stats.todayTotal}</b>
            <span>今日完成</span>
          </div>
          <div>
            <b>{stats.gap}</b>
            <span>距上次打卡</span>
          </div>
        </div>

        <div className="pet-week">
          {stats.week.map((d) => (
            <div key={d.date} className={`pw ${d.done ? 'on' : ''} ${d.isToday ? 'today' : ''}`}>
              <i />
              <span>{DAY_CN[new Date(`${d.date}T00:00:00Z`).getUTCDay()]}</span>
            </div>
          ))}
        </div>

        {left > 0 ? (
          <Link className="primary link-btn" href="/">
            还有 {left} 项没做，去打卡
          </Link>
        ) : stats.todayTotal > 0 ? (
          <div className="pet-done">今天的都做完了</div>
        ) : (
          <Link className="primary link-btn" href="/new">
            先建一个计划
          </Link>
        )}
      </div>

      <p className="pet-note">
        状态由你的打卡记录决定，卷卷不会要求你额外做什么。
      </p>
    </div>
  );
}

