import Link from 'next/link';
import { listPlans } from '@/lib/repo';
import PlanForm from './plan-form';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const plans = await listPlans();

  return (
    <div className="wrap">
      <header className="head">
        <div>
          <h1>学习教练</h1>
          <p className="sub">
            输入一个目标，生成一份每天都能执行的计划。日期、天数、时长上限、禁用日全部由代码算，不靠模型自觉。
          </p>
        </div>
        <span className="badge">AI 出骨架 · 代码出细节</span>
      </header>

      <div className="cols">
        <aside className="card">
          <PlanForm />
        </aside>

        <main>
          <div className="card">
            <h2 className="h2">最近的计划</h2>
            {plans.length === 0 ? (
              <p className="muted">还没有。左边生成第一个，生成后可以逐日打卡。</p>
            ) : (
              <ul className="recent">
                {plans.map((p) => (
                  <li key={p.id}>
                    <Link href={`/plan/${p.id}`}>{p.title}</Link>
                    <span>{p.start_date} · {p.total_days} 天</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card" style={{ marginTop: '16px' }}>
            <h2 className="h2">生成链路</h2>
            <ol className="steps">
              <li>AI 只给阶段比例（2–4 个阶段）</li>
              <li>代码把比例换算成天数（最大余数法）</li>
              <li>AI 给每个阶段一个周节奏模板</li>
              <li>代码排到具体日期：禁用日跳过，装不下的顺延</li>
            </ol>
          </div>
        </main>
      </div>
    </div>
  );
}
