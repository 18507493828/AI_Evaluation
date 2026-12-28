'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { computeLeaderboard } from '@/lib/analytics';
import { DIMENSION_LABELS, DIMENSIONS_BY_TYPE, TYPE_LABELS, type EvalDatabase, type SourceType, type SubjectType } from '@/lib/types';
import { SubjectLogo } from './Ui';

const VIEW_LABELS: Record<SourceType | 'all', string> = {
  all: '综合',
  ai_auto: 'AI 测评',
  human: '开发者测评',
  hybrid: '人机协同',
  public: '综合',
};

const TRACKS: Array<{ type: SubjectType; icon: string; desc: string }> = [
  { type: 'agent', icon: 'A', desc: '任务完成率、步骤效率、工具调用与鲁棒性' },
  { type: 'llm', icon: 'LM', desc: '综合智能指数与编程指数' },
  { type: 'tool', icon: 'T', desc: '知名开源项目：功能覆盖、输出质量、易用性与稳定性' },
];

export function Leaderboard({ db }: { db: EvalDatabase }) {
  const router = useRouter();
  const [type, setType] = useState<SubjectType>('llm');
  const [source, setSource] = useState<SourceType | 'all'>('all');
  const [keyword, setKeyword] = useState('');

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('type');
    if (t === 'llm' || t === 'agent' || t === 'tool') setType(t);
  }, []);

  const sourceOptions: Array<SourceType | 'all'> = type === 'llm' ? ['all'] : ['all', 'ai_auto', 'human'];
  useEffect(() => {
    if (!sourceOptions.includes(source)) setSource('all');
  }, [type, source]);

  const pickType = (t: SubjectType) => {
    setType(t);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('type', t);
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
  };

  const rows = useMemo(() => computeLeaderboard(db, type, source), [db, type, source]);
  const subjectsById = useMemo(() => new Map(db.subjects.map((s) => [s.id, s])), [db.subjects]);
  const filtered = rows.filter((r) => {
    const s = subjectsById.get(r.subject_id);
    return !keyword || `${s?.name || ''}${s?.vendor || ''}${s?.tags?.join('') || ''}`.toLowerCase().includes(keyword.toLowerCase());
  });
  const ds = db.datasets.find((d) => d.subject_type === type);
  const hasDimensions = rows.some((r) => Object.keys(r.dimensions).length > 0);
  const dims = hasDimensions ? DIMENSIONS_BY_TYPE[type].slice(0, 3) : [];
  const isPublic = type === 'llm';

  return (
    <>
      <div className="section-head">
        <div>
          <h2>测评赛道</h2>
          <p>点击下方赛道标签，榜单即时切换 · 三类互不重复</p>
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
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{TYPE_LABELS[type]}榜单</h2>
            <p style={{ margin: '2px 0 0', color: 'var(--muted)', fontSize: 12 }}>
              {isPublic ? '按综合智能指数排列' : `基于${ds?.name} · 按综合分排列`} · 共 {filtered.length} 个对象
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

        {!isPublic && (
          <div className="toolbar" style={{ borderTop: '1px solid var(--line-soft)', paddingTop: 14, marginBottom: 14 }}>
            <div className="toolbar-left">
              <div className="filter-inline">
                {sourceOptions.map((s) => (
                  <button key={s} className={`filter-link ${source === s ? 'active' : ''}`} onClick={() => setSource(s)}>
                    {VIEW_LABELS[s]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="table-wrap table-wrap-cards">
          <table className="board-table">
            <thead>
              <tr>
                <th style={{ width: 46 }}>#</th>
                <th>被测对象</th>
                <th>{isPublic ? '智能指数' : '综合分'}</th>
                {dims.map((d) => <th key={d.key}>{DIMENSION_LABELS[d.key] || d.key}</th>)}
                {!isPublic && <><th>平均延迟</th><th>单次成本</th></>}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r, idx) => {
                const s = subjectsById.get(r.subject_id)!;
                return (
                  <tr key={r.subject_id} className="row-link" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) return; router.push(`/subject/${s.id}`); }}>
                    <td data-label=""><span className={`rank ${idx === 0 ? 'r1' : idx === 1 ? 'r2' : idx === 2 ? 'r3' : ''}`}>{idx + 1}</span></td>
                    <td data-label="">
                      <div className="subject-cell">
                        <SubjectLogo subject={s} />
                        <div>
                          <a href={`/subject/${s.id}`} className="subject-name">{s.name}</a>
                          <span className="subject-vendor">{s.vendor}{!isPublic && ` · ${s.version}`}</span>
                        </div>
                      </div>
                    </td>
                    <td data-label={isPublic ? '智能指数' : '综合分'}>
                      <div className="score-box">
                        <span className="score-num">{r.total_score.toFixed(1)}</span>
                        <span className="bar"><i className={idx < 3 ? 'bar-top' : ''} style={{ width: `${r.total_score}%` }} /></span>
                      </div>
                    </td>
                    {dims.map((d) => <td key={d.key} data-label={DIMENSION_LABELS[d.key] || d.key}><b>{r.dimensions[d.key]?.toFixed(1) ?? '-'}</b></td>)}
                    {!isPublic && <>
                      <td data-label="平均延迟" style={{ color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>{r.avg_latency_ms ? `${(r.avg_latency_ms / 1000).toFixed(1)}s` : '-'}</td>
                      <td data-label="单次成本" style={{ color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>{r.avg_cost_cny ? `¥${r.avg_cost_cny.toFixed(4)}` : '-'}</td>
                    </>}
                  </tr>
                );
              })}
              {!filtered.length && <tr><td colSpan={isPublic ? 3 : 3 + dims.length + 3} style={{ textAlign: 'center', color: 'var(--muted)', padding: 28 }}>暂无符合条件的测评数据</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
