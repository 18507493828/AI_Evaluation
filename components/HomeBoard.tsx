'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { computeLeaderboard } from '@/lib/analytics';
import { formatMetric, Leaderboard } from './Leaderboard';
import { SubjectLogo } from './Ui';
import {
  DIMENSION_LABELS,
  DIMENSIONS_BY_TYPE,
  METRIC_OVERALL,
  PERIODS,
  TYPE_LABELS,
  type AppSettings,
  type EvalDatabase,
  type PeriodKey,
  type SubjectType,
} from '@/lib/types';

const TYPES: SubjectType[] = ['agent', 'llm', 'tool'];

interface MetricDef {
  key: string;
  label: string;
  desc: string;
}

function metricsFor(type: SubjectType): MetricDef[] {
  return DIMENSIONS_BY_TYPE[type].map((d) => ({
    key: d.key,
    label: DIMENSION_LABELS[d.key] || d.key,
    desc: `权重 ${Math.round(d.weight * 100)}%`,
  }));
}

function Delta({ value }: { value: number }) {
  if (!value) return <span className="dash-delta flat">—</span>;
  return (
    <span className={`dash-delta ${value > 0 ? 'up' : 'down'}`}>
      {value > 0 ? `↑${value}` : `↓${-value}`}
    </span>
  );
}

export function HomeBoard({ db, settings }: { db: EvalDatabase; settings: AppSettings }) {
  const [period, setPeriod] = useState<PeriodKey>('all');
  const [focusType, setFocusType] = useState<SubjectType>('agent');

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const p = q.get('period');
    if (p === 'all' || p === '7d' || p === '30d' || p === '90d') setPeriod(p);
  }, []);

  const subjectsById = useMemo(() => new Map(db.subjects.map((s) => [s.id, s])), [db.subjects]);
  const w = (t: SubjectType) => settings.dimension_weights[t];

  /** 综合榜 Top3（当前赛道 × 当前周期） */
  const top3 = useMemo(
    () => computeLeaderboard(db, focusType, 'ai_auto', { period, metric: METRIC_OVERALL, weights: w(focusType) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db, focusType, period, settings]
  ).slice(0, 3);

  /** 三大赛道 × 综合榜 Top5 */
  const catBoards = useMemo(
    () =>
      TYPES.map((t) => ({
        type: t,
        rows: computeLeaderboard(db, t, 'ai_auto', { period, metric: METRIC_OVERALL, weights: w(t) }),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db, period, settings]
  );

  /** 指标榜：当前赛道的每个指标独立排序 Top5 */
  const metricDefs = useMemo(() => metricsFor(focusType), [focusType]);
  const metricBoards = useMemo(
    () =>
      metricDefs.map((m) => ({
        metric: m,
        rows: computeLeaderboard(db, focusType, 'ai_auto', { period, metric: m.key, weights: w(focusType) })
          .filter((r) => r.metric_score !== null)
          .slice(0, 5),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db, focusType, period, settings, metricDefs]
  );

  const pMeta = PERIODS.find((p) => p.key === period)!;
  const periodJudgments = useMemo(() => {
    if (period === 'all') return db.judgments.length;
    const days = pMeta.days!;
    const cutoff = Date.now() - days * 86400000;
    return db.judgments.filter((j) => j.source_type === 'public' || new Date(j.created_at.replace(' ', 'T')).getTime() >= cutoff).length;
  }, [db.judgments, period, pMeta.days]);

  const catTotal = (t: SubjectType) => db.subjects.filter((s) => s.type === t).length;

  return (
    <>
      {/* ---------------- 周期选择 ---------------- */}
      <div className="dash-period">
        <div>
          <div className="dash-period-title">当前榜单周期</div>
          <div className="dash-period-sub">本期判分 {periodJudgments} 条</div>
        </div>
        <div className="segment" role="group" aria-label="榜单周期">
          {PERIODS.map((p) => (
            <button key={p.key} className={period === p.key ? 'active' : ''} onClick={() => setPeriod(p.key)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* ---------------- 综合榜 Top3 ---------------- */}
      <section className="dash-section">
        <div className="dash-section-head">
          <div>
            <h2 className="dash-section-title">
              综合榜 · {pMeta.label}
              <span className="dash-section-tag">{TYPE_LABELS[focusType]}</span>
            </h2>
          </div>
          <div className="segment" role="group" aria-label="综合榜赛道">
            {TYPES.map((t) => (
              <button key={t} className={focusType === t ? 'active' : ''} onClick={() => setFocusType(t)}>
                {TYPE_LABELS[t]}
              </button>
            ))}
          </div>
        </div>

        <div className="dash-top3">
          {top3.map((r, i) => {
            const s = subjectsById.get(r.subject_id)!;
            return (
              <Link key={r.subject_id} href={`/subject/${s.id}`} className={`dash-top-card rank-${i + 1}`} prefetch={false}>
                <div className="dash-top-head">
                  <span className="dash-top-no">NO.{i + 1}</span>
                  <span className="pill pill-blue">{TYPE_LABELS[s.type]}</span>
                </div>
                <div className="dash-top-body">
                  <SubjectLogo subject={s} size={44} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="dash-top-name">{s.name}</div>
                    <div className="dash-top-vendor">{s.vendor}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="dash-top-score">{r.total_score.toFixed(1)}</div>
                    <Delta value={r.rank_delta} />
                  </div>
                </div>
                <p className="dash-top-tagline">{s.tagline}</p>
                <div className="dash-top-foot">
                  <span>{r.sample_count} 条判分</span>
                  <span>{r.confidence === 'high' ? '高置信' : r.confidence === 'medium' ? '中置信' : '低置信'}</span>
                </div>
              </Link>
            );
          })}
          {!top3.length && <div className="dash-empty">该周期暂无数据</div>}
        </div>
      </section>

      {/* ---------------- 赛道榜 ---------------- */}
      <section className="dash-section">
        <div className="dash-section-head">
          <div>
            <h2 className="dash-section-title">赛道榜</h2>
          </div>
        </div>
        <div className="dash-cat-grid">
          {catBoards.map(({ type, rows }) => (
            <div key={type} className="dash-cat-card">
              <div className="dash-cat-head">
                <div>
                  <div className="dash-cat-title">{TYPE_LABELS[type]}</div>
                  <div className="dash-cat-desc">
                    {DIMENSIONS_BY_TYPE[type].map((d) => DIMENSION_LABELS[d.key] || d.key).join('、')}
                  </div>
                </div>
                <span className="dash-cat-count">{catTotal(type)}</span>
              </div>
              <div className="dash-cat-list">
                {rows.slice(0, 5).map((r, i) => {
                  const s = subjectsById.get(r.subject_id)!;
                  return (
                    <Link key={r.subject_id} href={`/subject/${s.id}`} className="dash-cat-row" prefetch={false}>
                      <span className={`dash-cat-no ${i < 3 ? `medal-${i + 1}` : ''}`}>{i + 1}</span>
                      <SubjectLogo subject={s} size={26} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="dash-cat-name">{s.name}</div>
                        <div className="dash-cat-meta">{r.sample_count} 条判分</div>
                      </div>
                      <span className="dash-cat-score">
                        {r.total_score.toFixed(1)}
                        <Delta value={r.rank_delta} />
                      </span>
                    </Link>
                  );
                })}
                {!rows.length && <div className="dash-empty">该周期暂无数据</div>}
              </div>
              <div className="dash-cat-foot">
                <Link href={`/ranking?type=${type}&period=${period}`} className="dash-cat-more" prefetch={false}>
                  查看{TYPE_LABELS[type]}完整榜单 →
                </Link>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ---------------- 指标榜 ---------------- */}
      <section className="dash-section">
        <div className="dash-section-head">
          <div>
            <h2 className="dash-section-title">指标榜</h2>
          </div>
          <div className="segment" role="group" aria-label="指标榜赛道">
            {TYPES.map((t) => (
              <button key={t} className={focusType === t ? 'active' : ''} onClick={() => setFocusType(t)}>
                {TYPE_LABELS[t]}
              </button>
            ))}
          </div>
        </div>
        <div className="dash-metric-grid">
          {metricBoards.map(({ metric, rows }) => (
            <div key={metric.key} className="dash-metric-card">
              <div className="dash-metric-head">
                <div className="dash-metric-title">{metric.label}</div>
                <span className="dash-metric-desc">{metric.desc}</span>
              </div>
              <ol className="dash-metric-list">
                {rows.map((r, i) => {
                  const s = subjectsById.get(r.subject_id)!;
                  const v = r.metric_score;
                  return (
                    <li key={r.subject_id}>
                      <Link href={`/subject/${s.id}`} className="dash-metric-row" prefetch={false}>
                        <span className="dash-metric-no">{i + 1}</span>
                        <span className="dash-metric-name">{s.name}</span>
                        <span className="dash-metric-val">{formatMetric(metric.key, v)}</span>
                      </Link>
                    </li>
                  );
                })}
                {!rows.length && <li className="dash-empty">该周期暂无数据</li>}
              </ol>
            </div>
          ))}
        </div>
      </section>

      {/* ---------------- 完整榜单 ---------------- */}
      <div id="board" className="dash-section">
        <Leaderboard db={db} settings={settings} period={period} onPeriodChange={setPeriod} />
      </div>
    </>
  );
}
