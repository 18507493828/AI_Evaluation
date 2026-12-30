import { HomeBoard } from '@/components/HomeBoard';
import { getSettings, loadDatabase } from '@/lib/repo';
import type { EvalDatabase } from '@/lib/types';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const [db, settings]: [EvalDatabase, Awaited<ReturnType<typeof getSettings>>] = await Promise.all([loadDatabase({ forBoards: true }), getSettings()]);
  const counts = {
    subjects: db.subjects.filter((s) => s.status === 'published' || !s.status).length,
    items: db.dataset_items.length,
    judgments: db.judgments.length,
  };

  return (
    <>
      <section className="dash-hero">
        <div className="dash-hero-bg" aria-hidden="true" />
        <div className="dash-badges">
          <span className="dash-badge dash-badge-blue">AI 测评 + 开发者测评</span>
          <span className="dash-badge">Agent · 大模型 · 开源工具</span>
        </div>
        <h1 className="dash-title">
          AI 产品<span className="dash-title-accent">排行榜</span>
        </h1>
        <div className="dash-actions">
          <Link href="/ranking" className="btn btn-primary btn-lg" prefetch={false}>查看完整榜单</Link>
          <Link href="/rate" className="btn btn-lg" prefetch={false}>参与评测</Link>
        </div>
        <div className="dash-stats">
          <div className="dash-stat"><div className="dash-stat-k">收录对象</div><div className="dash-stat-v">{counts.subjects}</div></div>
          <div className="dash-stat"><div className="dash-stat-k">题库题目</div><div className="dash-stat-v">{counts.items}</div></div>
          <div className="dash-stat"><div className="dash-stat-k">判分记录</div><div className="dash-stat-v">{counts.judgments}</div></div>
          <div className="dash-stat"><div className="dash-stat-k">测评赛道</div><div className="dash-stat-v">3</div></div>
        </div>
      </section>

      <HomeBoard db={db} settings={settings} />
    </>
  );
}
