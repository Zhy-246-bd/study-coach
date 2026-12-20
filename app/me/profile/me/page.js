import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getUserProfile, ensureUserCode } from '@/lib/repo';
import { buddyStatuses } from '@/lib/buddy-status';
import { myMoments } from '@/lib/moments';
import Avatar from '@/app/components/avatar';

export const dynamic = 'force-dynamic';

/** 最近 7 天的小柱子，和自己主页共用 */
function WeekBars({ week }) {
  const list = week || [];
  if (!list.length || !list.some((d) => d.done > 0)) return null;
  const max = Math.max(1, ...list.map((d) => d.done));

  return (
    <div className="profile-week">
      {list.map((d) => {
        const h = d.done > 0 ? Math.max(10, Math.round((d.done / max) * 100)) : 3;
        return (
          <div className="pw-col" key={d.date}>
            <span className="pw-num">{d.done || ''}</span>
            <span className="pw-bar">
              <i className={d.done > 0 ? 'has' : 'none'} style={{ height: `${h}%` }} />
            </span>
            <span className="pw-day">{Number(d.date.slice(8))}</span>
          </div>
        );
      })}
    </div>
  );
}

/** 我的主页：和搭子主页同一套版式，多一个"编辑资料"和"发动态" */
export default async function MyProfilePage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const [me, code, statusMap, moments] = await Promise.all([
    getUserProfile(user.id),
    ensureUserCode(user.id),
    buddyStatuses([user.id]),
    myMoments(user.id, 1),
  ]);

  const st = statusMap.get(user.id);
  const name = me?.nickname || '我';

  return (
    <div className="wrap">
      <header className="page-head">
        <Link className="back" href="/me/buddies">← 搭子</Link>
      </header>

      <div className="card profile-card">
        <div className="profile-top">
          <Avatar name={name} src={me?.avatar || ''} size={64} />
          <div className="profile-id">
            <h1 className="profile-name">{name}</h1>
            {st?.streak > 0 ? (
              <span className={`buddy-streak ${st.streak >= 7 ? 'hot' : ''}`}>
                连续 {st.streak} 天
              </span>
            ) : (
              <span className="profile-nostreak">还没连起来</span>
            )}
          </div>
        </div>

        <p className="profile-code">号码 {code} · 念给同学就能加你</p>

        <div className="profile-today">
          {st?.todayTotal > 0 ? (
            <>
              <div className="pt-line">
                <span className="pt-main">
                  今天 <b>{st.todayDone}</b>/{st.todayTotal} 项
                </span>
                {st.todayHours > 0 && <span className="pt-hours">约 {st.todayHours} 小时</span>}
              </div>
              <div className="pt-bar">
                <i
                  style={{
                    width:
                      st.todayDone >= st.todayTotal
                        ? '100%'
                        : `${Math.max(
                            Math.round((st.todayDone / st.todayTotal) * 100),
                            st.todayDone > 0 ? 4 : 0,
                          )}%`,
                  }}
                />
              </div>
            </>
          ) : (
            <p className="pt-quiet">今天没有安排</p>
          )}
        </div>

        {st?.week?.some((d) => d.done > 0) ? (
          <div className="profile-week-block">
            <p className="pw-caption">最近 7 天</p>
            <WeekBars week={st.week} />
          </div>
        ) : (
          <p className="profile-none">最近 7 天还没动过</p>
        )}

        {st?.lastTask && <p className="profile-last">刚完成：{st.lastTask}</p>}

        <div className="profile-actions">
          <Link className="nudge-btn" href="/me/profile">
            编辑资料
          </Link>
          <Link className="nudge-btn solid" href="/me/buddies">
            {moments.length > 0 ? '我的动态' : '发个动态'}
          </Link>
        </div>
      </div>

      <p className="pet-note" style={{ marginTop: 14 }}>
        别人看到的是前面这部分；任务名称要不要给他们看，在「设置 → 隐私」里改。
      </p>
    </div>
  );
}