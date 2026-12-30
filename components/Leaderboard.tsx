'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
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
import { ToolRepoCompact } from './ToolRepoMeta';
import Link from 'next/link';

const VIEW_LABELS: Record<SourceType | 'all', string> = {
  all: '综合',
  ai_auto: 'AI 测评',
  human: '开发者测评',
  hybrid: '人机协同',
  public: '公开榜单',
};

export const BOARD_PAGE_SIZE = 50;

const TRACKS: Array<{ type: SubjectType; icon: string; desc: string }> = [
  { type: 'agent', icon: 'A', desc: '任务完成率、步骤效率、工具调用、容错能力、性价比' },
  { type: 'llm', icon: 'LM', desc: '准确性、推理能力、代码能力、指令遵循、中文能力' },
  { type: 'tool', icon: 'T', desc: '功能覆盖、输出质量、易用性、稳定性、生态与维护' },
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
  const [source, setSource] = useState<SourceType | 'all'>(initialSource ?? 'ai_auto');
  const [metric, setMetric] = useState<string>(initialMetric ?? DIMENSIONS_BY_TYPE[initialType ?? 'agent'][0].key);
  const [innerPeriod, setInnerPeriod] = useState<PeriodKey>(initialPeriod ?? 'all');
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);
  const period = controlledPeriod ?? innerPeriod;
  const setPeriod = onPeriodChange ?? setInnerPeriod;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('type');
    const saved = window.sessionStorage.getItem('eval-board-type');
    const restored = fromUrl === 'llm' || fromUrl === 'agent' || fromUrl === 'tool'
      ? fromUrl
      : saved === 'llm' || saved === 'agent' || saved === 'tool' ? saved : null;
    if (restored && restored !== type) {
      setType(restored);
      setMetric(DIMENSIONS_BY_TYPE[restored][0].key);
      setPage(1);
    }
    const onPopState = () => {
      const current = new URLSearchParams(window.location.search).get('type');
      const next = current === 'llm' || current === 'agent' || current === 'tool' ? current : initialType ?? 'agent';
      setType(next);
      setMetric(DIMENSIONS_BY_TYPE[next][0].key);
      setPage(1);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
    // 首次挂载与浏览器前进/后退时恢复赛道
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sourceOptions: Array<SourceType | 'all'> = ['ai_auto', 'human'];
  useEffect(() => {
    if (!sourceOptions.includes(source)) setSource('ai_auto');
  }, [type, source]);

  const metricOptions = useMemo(() => metricOptionsFor(type), [type]);
  useEffect(() => {
    if (!metricOptions.some((m) => m.key === metric)) setMetric(metricOptions[0].key);
  }, [type, metric, metricOptions]);

  const pickType = (t: SubjectType) => {
    setType(t);
    setMetric(DIMENSIONS_BY_TYPE[t][0].key);
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem('eval-board-type', t);
      const url = new URL(window.location.href);
      url.searchParams.set('type', t);
      window.history.pushState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
  };

  const rows = useMemo(
    () => computeLeaderboard(db, type, source, { period, metric, weights: settings?.dimension_weights?.[type] }),
    [db, type, source, period, metric, settings]
  );
  const subjectsById = useMemo(() => new Map(db.subjects.map((s) => [s.id, s])), [db.subjects]);
  const judgmentsBySubject = useMemo(() => {
    const m = new Map<string, typeof db.judgments>();
    for (const j of db.judgments) {
      const arr = m.get(j.subject_id);
      if (arr) arr.push(j);
      else m.set(j.subject_id, [j]);
    }
    return m;
  }, [db.judgments]);
  const filtered = rows.filter((r) => {
    const s = subjectsById.get(r.subject_id);
    return !keyword || `${s?.name || ''}${s?.vendor || ''}${s?.tags?.join('') || ''}`.toLowerCase().includes(keyword.toLowerCase());
  });
  const dims = DIMENSIONS_BY_TYPE[type].filter((d) => rows.some((r) => r.dimensions[d.key] !== undefined));
  const metricLabel = metricOptions.find((m) => m.key === metric)?.label || metricOptions[0]?.label || '';
  const periodLabel = PERIODS.find((p) => p.key === period)?.label || '';
  const showDelta = period !== 'all';

  useEffect(() => {
    setPage(1);
  }, [type, source, period, metric, keyword]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / BOARD_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * BOARD_PAGE_SIZE;
  const paged = filtered.slice(offset, offset + BOARD_PAGE_SIZE);
  const pageNumbers: number[] = [];
  for (let p = 1; p <= totalPages; p++) {
    if (p === 1 || p === totalPages || Math.abs(p - safePage) <= 2) pageNumbers.push(p);
  }
  const goPage = (p: number) => {
    const next = Math.min(Math.max(1, p), totalPages);
    setPage(next);
    if (typeof window !== 'undefined') {
      const el = document.querySelector('.board-table')?.closest('.table-wrap');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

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
                {dims.map((d) => <th key={d.key} className="board-num">{DIMENSION_LABELS[d.key] || d.key}</th>)}
              </tr>
            </thead>
            <tbody>
              {paged.map((r, idx) => {
                const s = subjectsById.get(r.subject_id)!;
                const delta = r.rank_delta;
                const rankNo = offset + idx;
                const isOpen = expanded === r.subject_id;
                const subjectJudgments = judgmentsBySubject.get(r.subject_id) || [];
                const aiSummary = subjectJudgments.find((j) => j.source_type === 'ai_auto');
                return (
                  <Fragment key={r.subject_id}>
                    <tr className={`row-link ${isOpen ? 'row-expanded' : ''}`} onClick={(e) => { if ((e.target as HTMLElement).closest('a')) return; setExpanded(isOpen ? null : r.subject_id); }}>
                      <td data-label="">
                        <span className={`rank ${rankNo === 0 ? 'r1' : rankNo === 1 ? 'r2' : rankNo === 2 ? 'r3' : ''}`}>{rankNo + 1}</span>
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
                            <Link href={`/subject/${s.id}`} className="subject-name" prefetch={false}>{s.name}</Link>
                            <span className="subject-vendor">
                              {s.vendor}
                              {source !== 'public' && (s.type === 'tool'
                                ? <> · <ToolRepoCompact subject={s} judgments={judgmentsBySubject.get(s.id) || []} /></>
                                : s.tagline && <> · {s.tagline}</>)}
                            </span>
                          </div>
                        </div>
                      </td>
                      {dims.map((d) => (
                        <td key={d.key} data-label={DIMENSION_LABELS[d.key] || d.key} className="board-num" style={d.key === metric ? { color: 'var(--accent)' } : undefined}>
                          <b>{r.dimensions[d.key]?.toFixed(1) ?? '-'}</b>
                        </td>
                      ))}
                    </tr>
                    {isOpen && (
                      <tr className="row-detail">
                        <td colSpan={2 + dims.length} style={{ padding: '14px 16px', background: 'var(--bg-soft)' }}>
                          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                            <div style={{ flex: '1 1 280px', minWidth: 280 }}>
                              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>五维得分明细</div>
                              {dims.map((d) => {
                                const val = r.dimensions[d.key];
                                const pct = val != null ? Math.min(100, Math.max(0, val)) : 0;
                                return (
                                  <div key={d.key} style={{ marginBottom: 8 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 3 }}>
                                      <span style={{ color: 'var(--muted)' }}>{DIMENSION_LABELS[d.key] || d.key}</span>
                                      <b style={{ fontFamily: 'var(--mono, monospace)' }}>{val?.toFixed(1) ?? '—'}</b>
                                    </div>
                                    <div style={{ height: 6, borderRadius: 3, background: 'var(--line-soft)', overflow: 'hidden' }}>
                                      <div style={{ height: '100%', width: `${pct}%`, borderRadius: 3, background: d.key === metric ? 'var(--accent)' : 'var(--blue)', transition: 'width .3s' }} />
                                    </div>
                                  </div>
                                );
                              })}
                              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>
                                样本数 {r.sample_count} · 置信度 {r.confidence === 'high' ? '高' : r.confidence === 'medium' ? '中' : '低'}
                                {r.avg_latency_ms > 0 && <> · 平均延迟 {(r.avg_latency_ms / 1000).toFixed(1)}s</>}
                                {r.avg_cost_cny > 0 && <> · 单次成本 ¥{r.avg_cost_cny.toFixed(4)}</>}
                              </div>
                            </div>
                            <div style={{ flex: '1 1 280px', minWidth: 280 }}>
                              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>AI 测评摘要</div>
                              <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.75, margin: 0, maxHeight: 120, overflow: 'hidden' }}>
                                {aiSummary?.rationale || '暂无 AI 测评摘要'}
                              </p>
                              <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                                <Link href={`/subject/${s.id}`} className="btn btn-sm btn-primary" prefetch={false}>查看完整评测 →</Link>
                                <Link href={`/subject/${s.id}`} className="btn btn-sm" prefetch={false}>我要评分</Link>
                                <Link href={`/compare?track=${s.type}&left=${s.id}`} className="btn btn-sm" prefetch={false}>加入对比</Link>
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {!filtered.length && <tr><td colSpan={2 + dims.length} style={{ textAlign: 'center', color: 'var(--muted)', padding: 28 }}>暂无符合条件的测评数据</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="board-pager">
          <span className="picker-count">
            共 {filtered.length} 个对象 · 每页 {BOARD_PAGE_SIZE} 条 · 第 {safePage} / {totalPages} 页
          </span>
          {totalPages > 1 && (
            <div className="picker-pager">
              <button type="button" className="pager-btn" disabled={safePage <= 1} onClick={() => goPage(safePage - 1)}>
                上一页
              </button>
              {pageNumbers.map((p, i) => {
                const prev = pageNumbers[i - 1];
                const gap = prev && p - prev > 1;
                return (
                  <span key={p} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    {gap && <span className="pager-gap">…</span>}
                    <button
                      type="button"
                      className={`pager-num ${p === safePage ? 'active' : ''}`}
                      onClick={() => goPage(p)}
                    >
                      {p}
                    </button>
                  </span>
                );
              })}
              <button type="button" className="pager-btn" disabled={safePage >= totalPages} onClick={() => goPage(safePage + 1)}>
                下一页
              </button>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
