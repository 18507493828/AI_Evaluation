import Link from 'next/link';
import { computeLeaderboard } from '@/lib/analytics';
import { getCurrentUser } from '@/lib/auth';
import { getSettings, loadDatabase } from '@/lib/repo';
import {
  DIMENSION_LABELS,
  DIMENSIONS_BY_TYPE,
  METRIC_OVERALL,
  SOURCE_LABELS,
  TYPE_LABELS,
  type EvalDatabase,
  type SubjectType,
} from '@/lib/types';
import { ReportsAnalysis } from '@/components/ReportsAnalysis';
import { SubjectLogo } from '@/components/Ui';

export const dynamic = 'force-dynamic';

export default async function ReportsPage() {
  const [db, settings, user]: [EvalDatabase, Awaited<ReturnType<typeof getSettings>>, Awaited<ReturnType<typeof getCurrentUser>>] = await Promise.all([loadDatabase(), getSettings(), getCurrentUser()]);
  const subjectsById = new Map(db.subjects.map((s) => [s.id, s]));
  const types: SubjectType[] = ['llm', 'agent', 'tool'];

  const sourceCounts = (['ai_auto', 'human', 'hybrid', 'public'] as const).map((src) => ({
    label: SOURCE_LABELS[src],
    count: db.judgments.filter((j) => j.source_type === src).length,
  }));
  const judgedSubjects = new Set(db.judgments.map((j) => j.subject_id));

  return (
    <>
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <h2>分析报告</h2>
        </div>
      </div>

      <ReportsAnalysis canAnalyze={user?.role === 'admin'} />

      <div className="stat-grid">
        <div className="stat"><b>{db.subjects.length}</b><span>收录对象</span></div>
        <div className="stat"><b>{judgedSubjects.size}</b><span>已有测评对象</span></div>
        <div className="stat"><b>{db.dataset_items.length}</b><span>题库题目</span></div>
        <div className="stat"><b>{db.judgments.length}</b><span>判分记录</span></div>
      </div>

      {types.map((type) => {
        const weights = settings.dimension_weights[type];
        const overall = computeLeaderboard(db, type, 'ai_auto', { metric: METRIC_OVERALL, weights });
        const week = computeLeaderboard(db, type, 'ai_auto', { period: '7d', metric: METRIC_OVERALL, weights });
        const top = overall.slice(0, 5);
        const gainers = week.filter((r) => r.rank_delta > 0).sort((a, b) => b.rank_delta - a.rank_delta).slice(0, 3);
        const losers = week.filter((r) => r.rank_delta < 0).sort((a, b) => a.rank_delta - b.rank_delta).slice(0, 3);

        // 各维度均值（仅统计有维度分的对象）
        const dimRows = overall.filter((r) => Object.keys(r.dimensions).length > 0);
        const dimAvg = DIMENSIONS_BY_TYPE[type]
          .map((d) => {
            const vals = dimRows.map((r) => r.dimensions[d.key]).filter((v): v is number => v !== undefined);
            return vals.length ? { key: d.key, avg: vals.reduce((a, b) => a + b, 0) / vals.length } : null;
          })
          .filter((x): x is { key: string; avg: number } => x !== null);

        return (
          <div className="card" key={type} style={{ marginTop: 16 }}>
            <div className="toolbar" style={{ marginBottom: 14 }}>
              <div>
                <h3 className="card-title" style={{ marginBottom: 2 }}>{TYPE_LABELS[type]}赛道</h3>
                <p className="card-desc" style={{ margin: 0 }}>共 {db.subjects.filter((s) => s.type === type).length} 个对象 · {db.judgments.filter((j) => subjectsById.get(j.subject_id)?.type === type).length} 条判分</p>
              </div>
              <Link className="btn" href={`/?type=${type}`} prefetch={false}>查看榜单</Link>
            </div>

            <div className="grid-2" style={{ alignItems: 'start' }}>
              <div>
                <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>综合榜 Top 5</h4>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>#</th><th>对象</th><th>综合分</th><th>样本</th></tr></thead>
                    <tbody>
                      {top.map((r, i) => {
                        const s = subjectsById.get(r.subject_id)!;
                        return (
                          <tr key={r.subject_id}>
                            <td><span className={`rank ${i === 0 ? 'r1' : i === 1 ? 'r2' : i === 2 ? 'r3' : ''}`}>{i + 1}</span></td>
                            <td>
                              <div className="subject-cell">
                                <Link href={`/subject/${s.id}`} prefetch={false}><SubjectLogo subject={s} size={26} /></Link>
                                <Link href={`/subject/${s.id}`} className="subject-name" prefetch={false}>{s.name}</Link>
                              </div>
                            </td>
                            <td><b>{r.total_score.toFixed(1)}</b></td>
                            <td style={{ color: 'var(--muted)' }}>{r.sample_count}</td>
                          </tr>
                        );
                      })}
                      {!top.length && <tr><td colSpan={4} style={{ textAlign: 'center', color: 'var(--muted)', padding: 20 }}>暂无数据</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>近 7 天名次升降</h4>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>对象</th><th>变化</th><th>本期名次</th></tr></thead>
                    <tbody>
                      {[...gainers.map((r) => ({ r, dir: 'up' as const })), ...losers.map((r) => ({ r, dir: 'down' as const }))].map(({ r, dir }) => {
                        const s = subjectsById.get(r.subject_id)!;
                        const rank = week.findIndex((w) => w.subject_id === r.subject_id) + 1;
                        return (
                          <tr key={r.subject_id}>
                            <td><Link href={`/subject/${s.id}`} className="subject-name" prefetch={false}>{s.name}</Link></td>
                            <td><b style={{ color: dir === 'up' ? '#16a34a' : '#dc2626' }}>{dir === 'up' ? `↑${r.rank_delta}` : `↓${-r.rank_delta}`}</b></td>
                            <td style={{ color: 'var(--muted)' }}>#{rank}</td>
                          </tr>
                        );
                      })}
                      {!gainers.length && !losers.length && <tr><td colSpan={3} style={{ textAlign: 'center', color: 'var(--muted)', padding: 20 }}>近 7 天暂无名次变化</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {dimAvg.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>维度均值（赛道内平均）</h4>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {dimAvg.map((d) => (
                    <span className="pill pill-gray" key={d.key}>
                      {DIMENSION_LABELS[d.key] || d.key} <b>{d.avg.toFixed(1)}</b>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })}

      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-title">判分来源构成</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>来源</th><th>判分记录</th><th>占比</th></tr></thead>
            <tbody>
              {sourceCounts.map((s) => (
                <tr key={s.label}>
                  <td><b>{s.label}</b></td>
                  <td>{s.count}</td>
                  <td>{db.judgments.length ? `${Math.round((s.count / db.judgments.length) * 100)}%` : '0%'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
