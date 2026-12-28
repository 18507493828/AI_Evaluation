import { Leaderboard } from '@/components/Leaderboard';
import { loadDatabase } from '@/lib/repo';
import type { EvalDatabase } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const db: EvalDatabase = await loadDatabase();
  const counts = {
    subjects: db.subjects.length,
    items: db.dataset_items.length,
    judgments: db.judgments.length,
  };

  return (
    <>
      <section className="hero">
        <div>
          <span className="hero-eyebrow">AI 产品评测</span>
          <h1>看清每款 AI 产品的真实表现</h1>
          <p>覆盖大模型、Agent 与知名开源工具；三类互不重复，每份成绩都附带评分理由与作答内容，方便你对照判断。</p>
        </div>
        <div className="hero-stats">
          <div className="hero-stat"><b>{counts.subjects}</b><span>收录产品</span></div>
          <div className="hero-stat"><b>{counts.items}</b><span>测评题目</span></div>
          <div className="hero-stat"><b>{counts.judgments}</b><span>测评记录</span></div>
          <div className="hero-stat"><b>3</b><span>测评赛道</span></div>
        </div>
      </section>

      <div id="board"><Leaderboard db={db} /></div>
    </>
  );
}
