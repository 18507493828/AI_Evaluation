'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { computeLeaderboard } from '@/lib/analytics';
import {
  DIMENSION_LABELS,
  DIMENSIONS_BY_TYPE,
  PERIODS,
  TYPE_LABELS,
  type AppSettings,
  type EvalDatabase,
  type PeriodKey,
  type SourceType,
  type SubjectType,
} from '@/lib/types';
import { SubjectLogo } from './Ui';

const VIEW_LABELS: Record<SourceType | 'all', string> = {
  all: '综合',
  ai_auto: 'AI 测评',
  human: '开发者测评',
  hybrid: '人机协同',
  public: '公开榜单',
};

const TRACKS: Array<{ type: SubjectType; icon: string; desc: string }> = [
  { type: 'agent', icon: 'A', desc: '任务完成率、步骤效率、工具调用、容错能力、性价比' },
  { type: 'llm', icon: 'LM', desc: '准确性、推理能力、代码能力、指令遵循、中文能力' },
  { type: 'tool', icon: 'T', desc: '功能覆盖、输出质量、易用性、稳定性、性价比' },
];

export function metricOptionsFor(type: SubjectType): Array<{ key: string; label: string }> {
  return DIMENSIONS_BY_TYPE[type].map((d) => ({ key: d.key, label: DIMENSION_LABELS[d.key] || d.key }));
}

export function formatMetric(_metric: string, value: number | null): string {
  if (value === null || value === undefined) return '—';
  return value.toFixed(1);
}


export function Leaderboard({
  db,
  settings,
  period: controlledPeriod,
  onPeriodChange,
  initialSource,
  initialType,
  initialMetric,
  initialPeriod,
}: {
  db: EvalDatabase;
  settings?: AppSettings;
  period?: PeriodKey;
  onPeriodChange?: (p: PeriodKey) => void;
  initialSource?: SourceType | 'all';
  initialType?: SubjectType;
  initialMetric?: string;
  initialPeriod?: PeriodKey;
}) {
  const router = useRouter();
  const [type, setType] = useState<SubjectType>(initialType ?? 'agent');
  const [source, setSource] = useState<SourceType | 'all'>(initialSource ?? 'all');
  const [metric, setMetric] = useState<string>(initialMetric ?? DIMENSIONS_BY_TYPE[initialType ?? 'agent'][0].key);
  const [innerPeriod, setInnerPeriod] = useState<PeriodKey>(initialPeriod ?? 'all');
  const [keyword, setKeyword] = useState('');
  const period = controlledPeriod ?? innerPeriod;
  const setPeriod = onPeriodChange ?? setInnerPeriod;

  const sourceOptions: Array<SourceType | 'all'> = ['all', 'ai_auto', 'human'];
  useEffect(() => {
    if (!sourceOptions.includes(source)) setSource('all');
  }, [type, source]);

  const metricOptions = useMemo(() => metricOptionsFor(type), [type]);
  useEffect(() => {
    if (!metricOptions.some((m) => m.key === metric)) setMetric(metricOptions[0].key);
  }, [type, metric, metricOptions]);

  const pickType = (t: SubjectType) => {
    setType(t);
    setMetric(DIMENSIONS_BY_TYPE[t][0].key);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('type', t);
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
  };

  const rows = useMemo(
    () => computeLeaderboard(db, type, source, { period, metric, weights: settings?.dimension_weights?.[type] }),
    [db, type, source, period, metric, settings]
  );
  const subjectsById = useMemo(() => new Map(db.subjects.map((s) => [s.id, s])), [db.subjects]);
  const filtered = rows.filter((r) => {
    const s = subjectsById.get(r.subject_id);
    return !keyword || `${s?.name || ''}${s?.vendor || ''}${s?.tags?.join('') || ''}`.toLowerCase().includes(keyword.toLowerCase());
  });
  const dims = DIMENSIONS_BY_TYPE[type].filter((d) => rows.some((r) => r.dimensions[d.key] !== undefined));
  const metricLabel = metricOptions.find((m) => m.key === metric)?.label || metricOptions[0]?.label || '';
  const periodLabel = PERIODS.find((p) => p.key === period)?.label || '';
  const showDelta = period !== 'all';

  return (
    <>
      <div className="section-head">
        <div>
          <h2>测评赛道</h2>
        </div>
      </div>

      <div className="track-tabs" role="tablist" aria-label="测评赛道切换">
        {TRACKS.map((e) => {
          const num = db.subjects.filter((s) => s.type === e.type).length;
          const active = type === e.type;
          return (
            <button
              key={e.type}
              type="button"
              role="tab"
              id={`track-tab-${e.type}`}
              aria-selected={active}
              className={`track-tab ${active ? 'active' : ''}`}
              onClick={() => pickType(e.type)}
            >
              <span className="track-tab-icon" aria-hidden="true">{e.icon}</span>
              <span className="track-tab-text">
                <span className="track-tab-name">{TYPE_LABELS[e.type]}</span>
                <span className="track-tab-sub">{e.desc}</span>
              </span>
              <span className="track-tab-count">{num}<em>个</em></span>
            </button>
          );
        })}
      </div>

      <section className="card" style={{ marginTop: 18 }}>
        <div className="toolbar" style={{ marginBottom: 16 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{TYPE_LABELS[type]} · {periodLabel} · {metricLabel}</h2>
            <p style={{ margin: '2px 0 0', color: 'var(--muted)', fontSize: 12 }}>
              共 {filtered.length} 个对象
            </p>
          </div>
          <input
            aria-label="搜索对象"
            className="search-input"
            placeholder="搜索名称 / 厂商 / 标签"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
        </div>

        <div className="toolbar" style={{ borderTop: '1px solid var(--line-soft)', paddingTop: 14, marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
          <div className="segment" role="group" aria-label="榜单指标">
            {metricOptions.map((m) => (
              <button key={m.key} className={metric === m.key ? 'active' : ''} onClick={() => setMetric(m.key)}>
                {m.label}
              </button>
            ))}
          </div>
          <div className="segment" role="group" aria-label="榜单周期">
            {PERIODS.map((p) => (
              <button key={p.key} className={period === p.key ? 'active' : ''} onClick={() => setPeriod(p.key)}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="segment" role="group" aria-label="数据来源">
            {sourceOptions.map((s) => (
              <button key={s} className={source === s ? 'active' : ''} onClick={() => setSource(s)}>
                {VIEW_LABELS[s]}
              </button>
            ))}
          </div>
        </div>

        <div className="table-wrap table-wrap-cards">
          <table className="board-table">
            <thead>
              <tr>
                <th style={{ width: 46 }}>#</th>
                <th>被测对象</th>
                {dims.map((d) => <th key={d.key}>{DIMENSION_LABELS[d.key] || d.key}</th>)}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r, idx) => {
                const s = subjectsById.get(r.subject_id)!;
                const delta = r.rank_delta;
                return (
                  <tr key={r.subject_id} className="row-link" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) return; router.push(`/subject/${s.id}`); }}>
                    <td data-label="">
                      <span className={`rank ${idx === 0 ? 'r1' : idx === 1 ? 'r2' : idx === 2 ? 'r3' : ''}`}>{idx + 1}</span>
                      {showDelta && delta !== 0 && (
                        <span className={`rank-delta ${delta > 0 ? 'up' : 'down'}`} title={delta > 0 ? `上升 ${delta} 名` : `下降 ${-delta} 名`}>
                          {delta > 0 ? `↑${delta}` : `↓${-delta}`}
                        </span>
                      )}
                    </td>
                    <td data-label="">
                      <div className="subject-cell">
                        <SubjectLogo subject={s} />
                        <div>
                          <a href={`/subject/${s.id}`} className="subject-name">{s.name}</a>
                          <span className="subject-vendor">{s.vendor} · {s.version}</span>
                        </div>
                      </div>
                    </td>
                    {dims.map((d) => (
                      <td key={d.key} data-label={DIMENSION_LABELS[d.key] || d.key} style={d.key === metric ? { color: 'var(--accent)' } : undefined}>
                        <b>{r.dimensions[d.key]?.toFixed(1) ?? '-'}</b>
                      </td>
                    ))}
                  </tr>
                );
              })}
              {!filtered.length && <tr><td colSpan={2 + dims.length} style={{ textAlign: 'center', color: 'var(--muted)', padding: 28 }}>暂无符合条件的测评数据</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
