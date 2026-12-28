'use client';

import { useEffect, useMemo, useState } from 'react';
import { computeLeaderboard } from '@/lib/analytics';
import { DIMENSION_LABELS, DIMENSIONS_BY_TYPE, METRIC_CODING_INDEX, METRIC_PRICE_OUT, TYPE_LABELS, type AppSettings, type EvalDatabase, type SourceType, type SubjectType } from '@/lib/types';
import { RadarChart } from './RadarChart';

export function CompareBoard({ db, settings }: { db: EvalDatabase; settings?: AppSettings }) {
  const [leftId, setLeftId] = useState('');
  const [rightId, setRightId] = useState('');
  const [source, setSource] = useState<SourceType | 'all'>('all');
  const [track, setTrack] = useState<SubjectType>('llm');

  const trackSubjects = useMemo(() => db.subjects.filter((s) => s.type === track), [db.subjects, track]);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.get('track') as SubjectType;
    if (t === 'llm' || t === 'agent' || t === 'tool') setTrack(t);
    const initial = q.get('left') || trackSubjects[0]?.id || '';
    setLeftId(initial);
    const sameType = trackSubjects.find((s) => s.id !== initial);
    setRightId(q.get('right') || sameType?.id || trackSubjects.find((s) => s.id !== initial)?.id || '');
  }, [db.subjects, trackSubjects]);

  const left = trackSubjects.find((s) => s.id === leftId);
  const right = trackSubjects.find((s) => s.id === rightId);
  const sameType = left && right && left.type === right.type;

  const dims = left ? DIMENSIONS_BY_TYPE[left.type].map((d) => d.key) : [];
  const sourceOptions: Array<SourceType | 'all'> = ['all', 'ai_auto', 'human'];
  const viewLabels: Record<string, string> = { all: '综合', ai_auto: 'AI 测评', human: '开发者测评', hybrid: '人机协同', public: '综合' };
  const effectiveSource = sourceOptions.includes(source) ? source : 'all';
  const leftRow = useMemo(() => (left ? computeLeaderboard(db, left.type, effectiveSource, { weights: settings?.dimension_weights?.[left.type] }).find((r) => r.subject_id === left.id) : undefined), [db, left, effectiveSource, settings]);
  const rightRow = useMemo(() => (right ? computeLeaderboard(db, right.type, effectiveSource, { weights: settings?.dimension_weights?.[right.type] }).find((r) => r.subject_id === right.id) : undefined), [db, right, effectiveSource, settings]);

  // 大模型赛道单独获取编程指数与输出价格（扩展指标，weight=0 不参与维度权重）
  const leftCoding = useMemo(() => (left?.type === 'llm' ? computeLeaderboard(db, 'llm', effectiveSource, { metric: METRIC_CODING_INDEX }).find((r) => r.subject_id === left.id) : undefined), [db, left, effectiveSource]);
  const rightCoding = useMemo(() => (right?.type === 'llm' ? computeLeaderboard(db, 'llm', effectiveSource, { metric: METRIC_CODING_INDEX }).find((r) => r.subject_id === right.id) : undefined), [db, right, effectiveSource]);
  const leftPrice = useMemo(() => (left?.type === 'llm' ? computeLeaderboard(db, 'llm', effectiveSource, { metric: METRIC_PRICE_OUT }).find((r) => r.subject_id === left.id) : undefined), [db, left, effectiveSource]);
  const rightPrice = useMemo(() => (right?.type === 'llm' ? computeLeaderboard(db, 'llm', effectiveSource, { metric: METRIC_PRICE_OUT }).find((r) => r.subject_id === right.id) : undefined), [db, right, effectiveSource]);

  const hasDims = Boolean(Object.keys(leftRow?.dimensions || {}).length || Object.keys(rightRow?.dimensions || {}).length);

  return (
    <>
      <div className="card">
        <h2 className="card-title">选择两个对象进行对比</h2>
        <div className="form-row">
          <div className="field">
            <label>赛道</label>
            <select value={track} onChange={(e) => setTrack(e.target.value as SubjectType)}>
              <option value="llm">大模型</option>
              <option value="agent">Agent</option>
              <option value="tool">开源工具</option>
            </select>
          </div>
        </div>
        <div className="form-row">
          <div className="field">
            <label>对象 A</label>
            <select value={leftId} onChange={(e) => setLeftId(e.target.value)}>
              {trackSubjects.map((s) => <option key={s.id} value={s.id}>{s.name}（{s.vendor}）</option>)}
            </select>
          </div>
          <div className="field">
            <label>对象 B</label>
            <select value={rightId} onChange={(e) => setRightId(e.target.value)}>
              {trackSubjects.map((s) => <option key={s.id} value={s.id}>{s.name}（{s.vendor}）</option>)}
            </select>
          </div>
        </div>
        {sourceOptions.length > 1 && (
          <div className="pills">
            {sourceOptions.map((s) => (
              <button key={s} className={`tab ${effectiveSource === s ? 'active' : ''}`} style={{ padding: '5px 12px', fontSize: 12 }} onClick={() => setSource(s)}>
                {viewLabels[s]}
              </button>
            ))}
          </div>
        )}
      </div>

      {left && right && (
        <div className="grid-2" style={{ marginTop: 16 }}>
          <div className="card">
            <h3 className="card-title">维度雷达叠加</h3>
            <p className="card-desc"><a href={`/subject/${left.id}`} style={{ color: 'var(--blue)' }}><b>{left.name}</b></a> vs <a href={`/subject/${right.id}`} style={{ color: 'var(--teal)' }}><b>{right.name}</b></a></p>
            {sameType && hasDims ? (
              <RadarChart
                dimensions={dims}
                series={[
                  { label: left.name, color: 'var(--blue)', values: leftRow?.dimensions || {} },
                  { label: right.name, color: 'var(--teal)', values: rightRow?.dimensions || {} },
                ]}
              />
            ) : sameType && left?.type === 'llm' ? (
              <div className="notice notice-info">无细分维度评分</div>
            ) : sameType ? (
              <div className="notice notice-info">暂无细分维度评分</div>
            ) : (
              <div className="notice notice-info">不同赛道无法叠加维度对比</div>
            )}
          </div>
          <div className="card">
            <h3 className="card-title">核心指标对比</h3>
            <div className="table-wrap">
              <table>
                <thead><tr><th>指标</th><th><a href={`/subject/${left.id}`} className="subject-name">{left.name}</a></th><th><a href={`/subject/${right.id}`} className="subject-name">{right.name}</a></th></tr></thead>
                <tbody>
                  <tr><td>综合分</td><td><b>{leftRow?.total_score.toFixed(1) ?? '-'}</b></td><td><b>{rightRow?.total_score.toFixed(1) ?? '-'}</b></td></tr>
                  {left?.type === 'llm' && (
                    <>
                      <tr><td>编程指数</td><td><b>{leftCoding?.metric_score?.toFixed(1) ?? '-'}</b></td><td><b>{rightCoding?.metric_score?.toFixed(1) ?? '-'}</b></td></tr>
                      <tr><td>输出价格</td><td><b>{leftPrice?.metric_score ? `$${leftPrice.metric_score.toFixed(2)}` : '-'}</b></td><td><b>{rightPrice?.metric_score ? `$${rightPrice.metric_score.toFixed(2)}` : '-'}</b></td></tr>
                    </>
                  )}
                  {(leftRow?.avg_latency_ms || rightRow?.avg_latency_ms) ? (
                    <tr><td>平均延迟</td><td>{leftRow?.avg_latency_ms ? `${(leftRow.avg_latency_ms / 1000).toFixed(1)}s` : '-'}</td><td>{rightRow?.avg_latency_ms ? `${(rightRow.avg_latency_ms / 1000).toFixed(1)}s` : '-'}</td></tr>
                  ) : null}
                  {(leftRow?.avg_cost_cny || rightRow?.avg_cost_cny) ? (
                    <tr><td>单次成本</td><td>{leftRow?.avg_cost_cny ? `¥${leftRow.avg_cost_cny.toFixed(4)}` : '-'}</td><td>{rightRow?.avg_cost_cny ? `¥${rightRow.avg_cost_cny.toFixed(4)}` : '-'}</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            {sameType && hasDims && (
              <div style={{ marginTop: 16 }}>
                <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>逐维度差值（A − B）</h4>
                {dims.map((d) => {
                  const a = leftRow?.dimensions[d] ?? 0;
                  const b = rightRow?.dimensions[d] ?? 0;
                  const delta = Number((a - b).toFixed(1));
                  return (
                    <div key={d} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', borderBottom: '1px solid #f0f3fb', fontSize: 12 }}>
                      <span>{DIMENSION_LABELS[d] || d}</span>
                      <b style={{ color: delta >= 0 ? '#16a34a' : '#dc2626' }}>{delta >= 0 ? '+' : ''}{delta}</b>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
