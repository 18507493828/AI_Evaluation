'use client';

import { useEffect, useMemo, useState } from 'react';
import { computeLeaderboard } from '@/lib/analytics';
import { DIMENSIONS_BY_TYPE, DIMENSION_LABELS, TYPE_LABELS, type EvalDatabase, type SourceType } from '@/lib/types';
import { RadarChart } from './RadarChart';

export function CompareBoard({ db }: { db: EvalDatabase }) {
  const [leftId, setLeftId] = useState('');
  const [rightId, setRightId] = useState('');
  const [source, setSource] = useState<SourceType | 'all'>('all');

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const initial = q.get('left') || db.subjects[0]?.id || '';
    setLeftId(initial);
    const left = db.subjects.find((s) => s.id === initial);
    const sameType = db.subjects.find((s) => s.type === left?.type && s.id !== initial);
    setRightId(q.get('right') || sameType?.id || db.subjects.find((s) => s.id !== initial)?.id || '');
  }, [db.subjects]);

  const left = db.subjects.find((s) => s.id === leftId);
  const right = db.subjects.find((s) => s.id === rightId);
  const sameType = left && right && left.type === right.type;

  const dims = left ? DIMENSIONS_BY_TYPE[left.type].map((d) => d.key) : [];
  const sourceOptions: Array<SourceType | 'all'> = left?.type === 'llm' ? ['all'] : ['all', 'ai_auto', 'human'];
  const viewLabels: Record<string, string> = { all: '综合', ai_auto: 'AI 测评', human: '开发者测评', hybrid: '人机协同', public: '综合' };
  const effectiveSource = sourceOptions.includes(source) ? source : 'all';
  const leftRow = useMemo(() => (left ? computeLeaderboard(db, left.type, effectiveSource).find((r) => r.subject_id === left.id) : undefined), [db, left, effectiveSource]);
  const rightRow = useMemo(() => (right ? computeLeaderboard(db, right.type, effectiveSource).find((r) => r.subject_id === right.id) : undefined), [db, right, effectiveSource]);
  const hasDims = Boolean(Object.keys(leftRow?.dimensions || {}).length || Object.keys(rightRow?.dimensions || {}).length);

  return (
    <>
      <div className="card">
        <h2 className="card-title">选择两个对象进行对比</h2>
        <p className="card-desc">建议选择同一赛道的两个产品，对照更有参考价值</p>
        <div className="form-row">
          <div className="field">
            <label>对象 A</label>
            <select value={leftId} onChange={(e) => setLeftId(e.target.value)}>
              {db.subjects.map((s) => <option key={s.id} value={s.id}>{TYPE_LABELS[s.type]} · {s.name}（{s.vendor}）</option>)}
            </select>
          </div>
          <div className="field">
            <label>对象 B</label>
            <select value={rightId} onChange={(e) => setRightId(e.target.value)}>
              {db.subjects.map((s) => <option key={s.id} value={s.id}>{TYPE_LABELS[s.type]} · {s.name}（{s.vendor}）</option>)}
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
        {!sameType && <div className="notice notice-info" style={{ marginTop: 14, marginBottom: 0 }}>两个产品属于不同赛道，评分维度不同，仅展示综合分与成本对照。</div>}
      </div>

      {left && right && (
        <div className="grid-2" style={{ marginTop: 16 }}>
          <div className="card">
            <h3 className="card-title">维度雷达叠加</h3>
            <p className="card-desc"><b style={{ color: 'var(--blue)' }}>{left.name}</b> vs <b style={{ color: 'var(--teal)' }}>{right.name}</b></p>
            {sameType && hasDims ? (
              <RadarChart
                dimensions={dims}
                series={[
                  { label: left.name, color: 'var(--blue)', values: leftRow?.dimensions || {} },
                  { label: right.name, color: 'var(--teal)', values: rightRow?.dimensions || {} },
                ]}
              />
            ) : sameType ? (
              <div className="notice notice-info">当前赛道仅提供综合指数，暂无细分维度评分。</div>
            ) : (
              <div className="notice notice-info">不同赛道的产品无法叠加维度对比，请选择同赛道的两个产品。</div>
            )}
          </div>
          <div className="card">
            <h3 className="card-title">核心指标对比</h3>
            <p className="card-desc">综合分、响应耗时与单次成本对照</p>
            <div className="table-wrap">
              <table>
                <thead><tr><th>指标</th><th>{left.name}</th><th>{right.name}</th></tr></thead>
                <tbody>
                  <tr><td>综合分</td><td><b>{leftRow?.total_score.toFixed(1) ?? '-'}</b></td><td><b>{rightRow?.total_score.toFixed(1) ?? '-'}</b></td></tr>
                  <tr><td>平均延迟</td><td>{leftRow?.avg_latency_ms ? `${(leftRow.avg_latency_ms / 1000).toFixed(1)}s` : '-'}</td><td>{rightRow?.avg_latency_ms ? `${(rightRow.avg_latency_ms / 1000).toFixed(1)}s` : '-'}</td></tr>
                  <tr><td>单次成本</td><td>{leftRow?.avg_cost_cny ? `¥${leftRow.avg_cost_cny.toFixed(4)}` : '-'}</td><td>{rightRow?.avg_cost_cny ? `¥${rightRow.avg_cost_cny.toFixed(4)}` : '-'}</td></tr>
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
