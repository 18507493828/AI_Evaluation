'use client';

import { useEffect, useMemo, useState } from 'react';
import { computeLeaderboard } from '@/lib/analytics';
import { DIMENSION_LABELS, DIMENSIONS_BY_TYPE, METRIC_CODING_INDEX, METRIC_PRICE_OUT, type AppSettings, type EvalDatabase, type SourceType, type SubjectType } from '@/lib/types';
import { RadarChart } from './RadarChart';
import { SubjectPicker } from './SubjectPickerModal';
import Link from 'next/link';

const TYPE_ORDER: SubjectType[] = ['llm', 'agent', 'tool'];

export function CompareBoard({ db, settings }: { db: EvalDatabase; settings?: AppSettings }) {
  const [leftId, setLeftId] = useState('');
  const [rightId, setRightId] = useState('');
  const [source, setSource] = useState<SourceType | 'all'>('ai_auto');

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const qLeft = q.get('left');
    const qRight = q.get('right');
    const t = q.get('track') as SubjectType;
    const initial = qLeft && db.subjects.some((s) => s.id === qLeft)
      ? qLeft
      : (t === 'llm' || t === 'agent' || t === 'tool'
        ? db.subjects.find((s) => s.type === t)?.id || db.subjects[0]?.id || ''
        : db.subjects[0]?.id || '');
    const second = qRight && db.subjects.some((s) => s.id === qRight) && qRight !== initial
      ? qRight
      : db.subjects.find((s) => s.id !== initial)?.id || '';
    setLeftId(initial);
    setRightId(second);
    // 仅在首次挂载时按 URL 初始化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function pickLeft(id: string) {
    if (id === leftId) return;
    if (id === rightId) setRightId(leftId);
    setLeftId(id);
  }

  function pickRight(id: string) {
    if (id === rightId) return;
    if (id === leftId) setLeftId(rightId);
    setRightId(id);
  }

  const left = db.subjects.find((s) => s.id === leftId);
  const right = db.subjects.find((s) => s.id === rightId);
  const sameType = Boolean(left && right && left.type === right.type);

  const dims = left ? DIMENSIONS_BY_TYPE[left.type].map((d) => d.key) : [];
  const hasHuman = useMemo(() => db.judgments.some((j) => j.source_type === 'human'), [db.judgments]);
  const sourceOptions: Array<SourceType | 'all'> = hasHuman ? ['ai_auto', 'human'] : ['ai_auto'];
  const viewLabels: Record<string, string> = { ai_auto: 'AI 测评', human: '开发者测评', hybrid: '人机协同', public: '公开榜单', all: '综合' };
  const effectiveSource = sourceOptions.includes(source) ? source : 'ai_auto';

  // 综合排行：三类赛道统一计算，供选择器展示综合分与对比取数
  const overallRowsByType = useMemo(
    () => Object.fromEntries(TYPE_ORDER.map((t) => [t, computeLeaderboard(db, t, 'ai_auto', { weights: settings?.dimension_weights?.[t] })])) as Record<SubjectType, ReturnType<typeof computeLeaderboard>>,
    [db, settings]
  );
  const overallById = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of TYPE_ORDER) {
      for (const r of overallRowsByType[t]) map.set(r.subject_id, r.total_score);
    }
    return map;
  }, [overallRowsByType]);
  const pickerSubjects = useMemo(
    () => TYPE_ORDER.flatMap((t) => db.subjects.filter((s) => s.type === t).map((s) => ({
      id: s.id,
      name: s.name,
      vendor: s.vendor,
      type: s.type,
      overall: overallById.get(s.id) ?? 0,
    }))),
    [db.subjects, overallById]
  );

  const leftRow = left ? overallRowsByType[left.type].find((r) => r.subject_id === left.id) : undefined;
  const rightRow = right ? overallRowsByType[right.type].find((r) => r.subject_id === right.id) : undefined;
  const leftView = useMemo(
    () => (left && effectiveSource !== 'ai_auto'
      ? computeLeaderboard(db, left.type, effectiveSource, { weights: settings?.dimension_weights?.[left.type] }).find((r) => r.subject_id === left.id)
      : leftRow),
    [db, left, effectiveSource, settings, leftRow]
  );
  const rightView = useMemo(
    () => (right && effectiveSource !== 'ai_auto'
      ? computeLeaderboard(db, right.type, effectiveSource, { weights: settings?.dimension_weights?.[right.type] }).find((r) => r.subject_id === right.id)
      : rightRow),
    [db, right, effectiveSource, settings, rightRow]
  );

  // 大模型赛道单独获取编程指数与输出价格（扩展指标，weight=0 不参与维度权重）
  const leftCoding = useMemo(() => (left?.type === 'llm' ? computeLeaderboard(db, 'llm', effectiveSource, { metric: METRIC_CODING_INDEX }).find((r) => r.subject_id === left.id) : undefined), [db, left, effectiveSource]);
  const rightCoding = useMemo(() => (right?.type === 'llm' ? computeLeaderboard(db, 'llm', effectiveSource, { metric: METRIC_CODING_INDEX }).find((r) => r.subject_id === right.id) : undefined), [db, right, effectiveSource]);
  const leftPrice = useMemo(() => (left?.type === 'llm' ? computeLeaderboard(db, 'llm', effectiveSource, { metric: METRIC_PRICE_OUT }).find((r) => r.subject_id === left.id) : undefined), [db, left, effectiveSource]);
  const rightPrice = useMemo(() => (right?.type === 'llm' ? computeLeaderboard(db, 'llm', effectiveSource, { metric: METRIC_PRICE_OUT }).find((r) => r.subject_id === right.id) : undefined), [db, right, effectiveSource]);

  const hasDims = Boolean(Object.keys(leftView?.dimensions || {}).length || Object.keys(rightView?.dimensions || {}).length);
  const isLlm = left?.type === 'llm';
  const showCoding = isLlm && (leftCoding?.metric_score != null || rightCoding?.metric_score != null);
  const showPrice = isLlm && (leftPrice?.metric_score != null || rightPrice?.metric_score != null);
  const showLatency = Boolean(leftView?.avg_latency_ms || rightView?.avg_latency_ms);
  const showCost = Boolean(leftView?.avg_cost_cny || rightView?.avg_cost_cny);

  return (
    <>
      <div className="card">
        <h2 className="card-title">选择两个对象进行对比</h2>
        <div className="form-row">
          <div className="field">
            <label>对象 A</label>
            <SubjectPicker subjects={pickerSubjects} value={leftId} typeLabel="对象 A" onChange={pickLeft} />
          </div>
          <div className="field">
            <label>对象 B</label>
            <SubjectPicker subjects={pickerSubjects} value={rightId} typeLabel="对象 B" onChange={pickRight} />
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

      {left && right ? (
        <div className="grid-2" style={{ marginTop: 16 }}>
          <div className="card">
            <h3 className="card-title">维度雷达叠加</h3>
            <p className="card-desc"><Link href={`/subject/${left.id}`} style={{ color: 'var(--blue)' }} prefetch={false}><b>{left.name}</b></Link> vs <Link href={`/subject/${right.id}`} style={{ color: 'var(--teal)' }} prefetch={false}><b>{right.name}</b></Link></p>
            {sameType && hasDims ? (
              <RadarChart
                dimensions={dims}
                series={[
                  { label: left.name, color: 'var(--blue)', values: leftView?.dimensions || {} },
                  { label: right.name, color: 'var(--teal)', values: rightView?.dimensions || {} },
                ]}
              />
            ) : sameType ? (
              <div className="notice notice-info">暂无该来源的维度评分，可切换到「AI 测评」查看</div>
            ) : (
              <div className="notice notice-info">不同赛道无法叠加维度对比</div>
            )}
          </div>
          <div className="card">
            <h3 className="card-title">核心指标对比</h3>
            {leftView || rightView ? (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>指标</th><th><Link href={`/subject/${left.id}`} className="subject-name" prefetch={false}>{left.name}</Link></th><th><Link href={`/subject/${right.id}`} className="subject-name" prefetch={false}>{right.name}</Link></th></tr></thead>
                  <tbody>
                    <tr><td>综合分</td><td><b>{leftView?.total_score.toFixed(1) ?? '-'}</b></td><td><b>{rightView?.total_score.toFixed(1) ?? '-'}</b></td></tr>
                    {showCoding && (
                      <tr><td>编程指数</td><td><b>{leftCoding?.metric_score?.toFixed(1) ?? '-'}</b></td><td><b>{rightCoding?.metric_score?.toFixed(1) ?? '-'}</b></td></tr>
                    )}
                    {showPrice && (
                      <tr><td>输出价格</td><td><b>{leftPrice?.metric_score != null ? `$${leftPrice.metric_score.toFixed(2)}` : '-'}</b></td><td><b>{rightPrice?.metric_score != null ? `$${rightPrice.metric_score.toFixed(2)}` : '-'}</b></td></tr>
                    )}
                    {showLatency && (
                      <tr><td>平均延迟</td><td>{leftView?.avg_latency_ms ? `${(leftView.avg_latency_ms / 1000).toFixed(1)}s` : '-'}</td><td>{rightView?.avg_latency_ms ? `${(rightView.avg_latency_ms / 1000).toFixed(1)}s` : '-'}</td></tr>
                    )}
                    {showCost && (
                      <tr><td>单次成本</td><td>{leftView?.avg_cost_cny ? `¥${leftView.avg_cost_cny.toFixed(4)}` : '-'}</td><td>{rightView?.avg_cost_cny ? `¥${rightView.avg_cost_cny.toFixed(4)}` : '-'}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="notice notice-info">暂无该来源的对比数据，可切换到「AI 测评」查看</div>
            )}
            {sameType && hasDims && (
              <div style={{ marginTop: 16 }}>
                <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>逐维度差值（A − B）</h4>
                {dims.map((d) => {
                  const a = leftView?.dimensions[d] ?? 0;
                  const b = rightView?.dimensions[d] ?? 0;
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
      ) : (
        <div className="card" style={{ marginTop: 16 }}>
          <p style={{ color: 'var(--muted)', margin: 0 }}>请选择两个对象进行对比。</p>
        </div>
      )}
    </>
  );
}
