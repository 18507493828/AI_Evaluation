import { notFound } from 'next/navigation';
import { RadarChart } from '@/components/RadarChart';
import { DimensionBars, SubjectLogo } from '@/components/Ui';
import { SubjectRatingPanel } from '@/components/SubjectRatingPanel';
import { SubjectFeedbackForm } from '@/components/SubjectFeedbackForm';
import { ToolRepoCard } from '@/components/ToolRepoMeta';
import { getCurrentUser } from '@/lib/auth';
import { loadDatabase } from '@/lib/repo';
import { DIMENSION_LABELS, DIMENSIONS_BY_TYPE, TYPE_LABELS, type Judgment } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function SubjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await loadDatabase();
  const user = await getCurrentUser();
  const subject = db.subjects.find((s) => s.id === id);
  if (!subject) notFound();

  const judgments = db.judgments.filter((j) => j.subject_id === id);
  const itemsById = new Map(db.dataset_items.map((i) => [i.id, i]));
  const runItemsById = new Map(db.run_items.map((r) => [r.id, r]));
  const ds = db.datasets.find((d) => d.subject_type === subject.type);
  const dimDefs = DIMENSIONS_BY_TYPE[subject.type];
  const dims = dimDefs.map((d) => d.key);
  const datasetItem = db.dataset_items.find((i) => i.dataset_id === (ds?.id || `ds-${subject.type}`)) || null;

  const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
  const ai = judgments.filter((j) => j.source_type === 'ai_auto');
  const human = judgments.filter((j) => j.source_type === 'human');
  const pub = judgments.filter((j) => j.source_type === 'public');
  const dimAvg = (list: Judgment[]) => {
    const out: Record<string, number> = {};
    for (const d of dims) {
      const vals = list.flatMap((j) => j.scores.filter((s) => s.dimension === d).map((s) => s.score));
      out[d] = Number(avg(vals).toFixed(1));
    }
    return out;
  };
  const aiDims = dimAvg(ai);
  const humanDims = dimAvg(human);
  const allDims = dimAvg(judgments);
  const aiHasDims = ai.some((j) => j.scores.length > 0);
  const humanHasDims = human.some((j) => j.scores.length > 0);
  const hasDims = aiHasDims || humanHasDims;
  const latencies = judgments.map((j) => runItemsById.get(j.run_item_id)?.latency_ms || 0).filter(Boolean);
  const costs = judgments.map((j) => Number(runItemsById.get(j.run_item_id)?.cost_cny || 0)).filter(Boolean);

  const ratingDims = dimDefs.map((d) => {
    const vals = judgments.flatMap((j) => j.scores.filter((s) => s.dimension === d.key).map((s) => s.score));
    return {
      key: d.key,
      label: DIMENSION_LABELS[d.key] || d.key,
      weight: d.weight,
      score: vals.length ? Number(avg(vals).toFixed(1)) : null,
    };
  });

  const feedbacks = (db.feedbacks || [])
    .filter((f) => f.subject_id === id)
    .slice()
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  const radarSeries: Array<{ label: string; color: string; values: Record<string, number> }> = [];
  if (aiHasDims) radarSeries.push({ label: 'AI 测评', color: 'var(--blue)', values: aiDims });
  if (humanHasDims) radarSeries.push({ label: '开发者测评', color: 'var(--teal)', values: humanDims });

  return (
    <>
      <div className="detail-head">
        <SubjectLogo subject={subject} size={56} />
        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <h1>{subject.name}</h1>
            <span className="pill pill-blue">{TYPE_LABELS[subject.type]}</span>
          </div>
          <p>{subject.vendor} · {subject.tagline}</p>
          <div style={{ marginTop: 8 }}>{subject.tags.map((t) => <span className="tag" key={t}>{t}</span>)}</div>
        </div>
        <div className="detail-actions">
          <SubjectRatingPanel
            subjectId={subject.id}
            subjectName={subject.name}
            loggedIn={!!user}
            datasetItemId={datasetItem?.id || null}
            dims={ratingDims}
          />
          <a className="btn" href={`/compare?track=${subject.type}&left=${subject.id}`}>加入对比</a>
          {subject.website && <a className="btn btn-primary" href={subject.website} target="_blank" rel="noreferrer">{subject.type === 'tool' ? '访问仓库' : '访问官网'}</a>}
        </div>
      </div>

      {subject.type === 'tool' && <ToolRepoCard subject={subject} judgments={judgments} />}

      <div className={`stat-grid ${costs.length ? '' : 'stat-grid-3'}`}>
        <div className="stat"><b>{subject.type === 'llm' && human.length ? avg(human.map((j) => j.total_score)).toFixed(1) : pub.length ? [...pub].sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0].total_score.toFixed(1) : ai.length ? avg(ai.map((j) => j.total_score)).toFixed(1) : '-'}</b><span>{subject.type === 'llm' && human.length ? '综合分' : pub.length ? '综合智能指数' : 'AI 测评分'}</span></div>
        <div className="stat"><b>{human.length ? avg(human.map((j) => j.total_score)).toFixed(1) : '-'}</b><span>开发者测评分</span></div>
        <div className="stat"><b>{latencies.length ? `${(avg(latencies) / 1000).toFixed(1)}s` : '-'}</b><span>平均响应耗时</span></div>
        {costs.length > 0 && <div className="stat"><b>¥{avg(costs).toFixed(4)}</b><span>平均单次成本</span></div>}
      </div>

      {hasDims && (
        <div className="grid-2" style={{ marginTop: 18 }}>
          <div className="card">
            <h3 className="card-title">维度雷达对比</h3>
            <RadarChart dimensions={dims} series={radarSeries} />
            <div style={{ display: 'flex', gap: 16, justifyContent: 'center', fontSize: 12, color: 'var(--muted)' }}>
              {aiHasDims && <span><b style={{ color: 'var(--blue)' }}>■</b> AI 测评</span>}
              {humanHasDims && <span><b style={{ color: 'var(--teal)' }}>■</b> 开发者测评</span>}
            </div>
          </div>
          <div className="card">
            <h3 className="card-title">维度得分明细</h3>
            {aiHasDims && (
              <>
                <h4 style={{ margin: '6px 0', color: 'var(--blue)', fontSize: 13 }}>AI 测评</h4>
                <DimensionBars dimensions={aiDims} color="var(--blue)" />
              </>
            )}
            {humanHasDims && (
              <>
                <h4 style={{ margin: '18px 0 6px', color: 'var(--teal)', fontSize: 13 }}>开发者测评</h4>
                <DimensionBars dimensions={humanDims} color="var(--teal)" />
              </>
            )}
          </div>
        </div>
      )}

      <div className="card" style={{ marginTop: 18 }}>
        <h3 className="card-title">优点与缺点</h3>
        <SubjectFeedbackForm subjectId={subject.id} loggedIn={!!user} />
        {feedbacks.length > 0 && (
          <div className="feedback-list">
            {feedbacks.map((f) => (
              <div className="feedback-item" key={f.id}>
                <div className="feedback-meta">
                  <b>{f.nickname}</b>
                  <span>{f.created_at.slice(0, 16)}</span>
                </div>
                {f.pros && (
                  <div className="feedback-row">
                    <span className="feedback-tag pros">优点</span>
                    <p>{f.pros}</p>
                  </div>
                )}
                {f.cons && (
                  <div className="feedback-row">
                    <span className="feedback-tag cons">缺点</span>
                    <p>{f.cons}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card" style={{ marginTop: 18 }}>
        <h3 className="card-title">评分记录</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>项目</th><th>评分方</th><th>分数</th><th>说明</th><th></th></tr>
            </thead>
            <tbody>
              {judgments.map((j) => {
                const item = itemsById.get(j.dataset_item_id);
                const ri = runItemsById.get(j.run_item_id);
                return (
                  <tr key={j.id}>
                    <td><b>{item?.title || '未命名题目'}</b><div style={{ fontSize: 11, color: 'var(--muted)' }}>{j.scores.map((s) => `${DIMENSION_LABELS[s.dimension] || s.dimension} ${s.score}`).join(' · ')}</div></td>
                    <td style={{ fontSize: 12 }}>{j.judge_name}</td>
                    <td><b style={{ fontSize: 16 }}>{j.total_score.toFixed(1)}</b></td>
                    <td style={{ fontSize: 12, color: 'var(--muted)', maxWidth: 360 }}>{j.rationale}</td>
                    <td>
                      {ri?.output_text ? (
                        <details>
                          <summary style={{ cursor: 'pointer', color: 'var(--blue)', fontWeight: 600 }}>查看输出</summary>
                          <div className="blind-output" style={{ marginTop: 8, minWidth: 260 }}>{ri.output_text}</div>
                        </details>
                      ) : (
                        <span style={{ color: 'var(--faint)', fontSize: 12 }}>—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
