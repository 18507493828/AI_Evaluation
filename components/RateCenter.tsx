'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { computeLeaderboard } from '@/lib/analytics';
import {
  DIMENSION_LABELS,
  DIMENSIONS_BY_TYPE,
  TYPE_LABELS,
  type AppSettings,
  type EvalDatabase,
  type SubjectType,
} from '@/lib/types';
import { SubjectLogo } from './Ui';
import Link from 'next/link';

type CatFilter = SubjectType | 'all';
type StatusFilter = 'all' | 'todo' | 'done';

const STAR_VALUES = [1, 2, 3, 4, 5];

export function RateCenter({ db, settings, userId }: {
  db: EvalDatabase;
  settings: AppSettings;
  userId: string | null;
}) {
  const router = useRouter();
  const [cat, setCat] = useState<CatFilter>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [keyword, setKeyword] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const subjectsById = useMemo(() => new Map(db.subjects.map((s) => [s.id, s])), [db.subjects]);

  const myRatedIds = useMemo(() => {
    if (!userId) return new Set<string>();
    return new Set(
      db.judgments
        .filter((j) => j.source_type === 'human' && j.judge_id === userId)
        .map((j) => j.subject_id)
    );
  }, [db.judgments, userId]);

  const scoreBySubject = useMemo(() => {
    const map = new Map<string, { score: number; sampleCount: number }>();
    for (const t of ['llm', 'agent', 'tool'] as SubjectType[]) {
      const rows = computeLeaderboard(db, t, 'ai_auto', {
        metric: 'overall',
        weights: settings.dimension_weights?.[t],
      });
      for (const r of rows) {
        map.set(r.subject_id, { score: r.total_score, sampleCount: r.sample_count });
      }
    }
    return map;
  }, [db, settings]);

  const list = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return db.subjects
      .filter((s) => s.status === 'published' || !s.status)
      .filter((s) => cat === 'all' ? true : s.type === cat)
      .filter((s) => {
        if (status === 'todo') return !myRatedIds.has(s.id);
        if (status === 'done') return myRatedIds.has(s.id);
        return true;
      })
      .filter((s) => !kw || `${s.name} ${s.vendor} ${s.tagline}`.toLowerCase().includes(kw))
      .map((s) => {
        const stats = scoreBySubject.get(s.id);
        return {
          subject: s,
          rated: myRatedIds.has(s.id),
          score: stats?.score ?? 0,
          sampleCount: stats?.sampleCount ?? 0,
        };
      })
      .sort((a, b) => {
        if (a.rated !== b.rated) return a.rated ? 1 : -1;
        return b.score - a.score;
      });
  }, [db, cat, status, keyword, myRatedIds, scoreBySubject]);

  const progress = useMemo(() => {
    const published = db.subjects.filter((s) => s.status === 'published' || !s.status);
    const done = published.filter((s) => myRatedIds.has(s.id)).length;
    return {
      done,
      total: published.length,
      pct: published.length ? Math.round((done / published.length) * 100) : 0,
    };
  }, [db.subjects, myRatedIds]);

  const activeSubject = activeId ? subjectsById.get(activeId) : null;
  const activeDims = activeSubject ? DIMENSIONS_BY_TYPE[activeSubject.type] : [];

  function openRate(subjectId: string) {
    if (!userId) {
      window.location.href = `/login?next=${encodeURIComponent('/rate')}`;
      return;
    }
    setActiveId(subjectId);
    setRatings({});
    setErr('');
  }

  async function submitRating() {
    if (!activeSubject || !userId) return;
    const allRated = activeDims.every((d) => (ratings[d.key] || 0) >= 1);
    if (!allRated) {
      setErr('请为每个维度都打分');
      return;
    }

    const ds = db.datasets.find((d) => d.subject_type === activeSubject.type);
    const datasetItem = db.dataset_items.find((i) => i.dataset_id === (ds?.id || `ds-${activeSubject.type}`));
    if (!datasetItem) {
      setErr('暂无可评分题目');
      return;
    }

    setBusy(true);
    setErr('');
    try {
      const scores = activeDims.map((d) => ({
        dimension: d.key,
        score: ratings[d.key] * 20,
        weight: d.weight,
      }));
      const rationale = `星级评分：${activeDims.map((d) => `${DIMENSION_LABELS[d.key]} ${ratings[d.key]}星`).join(' · ')}`;
      const res = await fetch('/api/judgments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject_id: activeSubject.id,
          dataset_item_id: datasetItem.id,
          source_type: 'human',
          rationale,
          scores,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.error || '保存失败');
        return;
      }
      setActiveId(null);
      router.refresh();
    } catch {
      setErr('网络异常，请稍后重试');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {/* 进度条 */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <div>
            <h3 className="card-title" style={{ marginBottom: 2 }}>参与评测</h3>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>
              {userId ? `已评测 ${progress.done} / ${progress.total} 个对象` : '登录后即可开始评测'}
            </span>
          </div>
          <b style={{ fontSize: 20 }}>{progress.pct}%</b>
        </div>
        <div style={{ height: 8, borderRadius: 4, background: 'var(--line-soft)', overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${progress.pct}%`, borderRadius: 4, background: 'var(--accent)', transition: 'width .3s' }} />
        </div>
      </div>

      {/* 筛选 */}
      <div className="toolbar" style={{ marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        <div className="segment" role="group" aria-label="赛道筛选">
          {([
            { key: 'all' as CatFilter, label: '全部' },
            { key: 'llm' as CatFilter, label: '大模型' },
            { key: 'agent' as CatFilter, label: 'Agent' },
            { key: 'tool' as CatFilter, label: '开源工具' },
          ]).map((c) => (
            <button key={c.key} className={cat === c.key ? 'active' : ''} onClick={() => setCat(c.key)}>
              {c.label}
            </button>
          ))}
        </div>
        <div className="segment" role="group" aria-label="评测状态">
          {([
            { key: 'all' as StatusFilter, label: '全部' },
            { key: 'todo' as StatusFilter, label: `待评测 ${progress.total - progress.done}` },
            { key: 'done' as StatusFilter, label: `已评测 ${progress.done}` },
          ]).map((s) => (
            <button key={s.key} className={status === s.key ? 'active' : ''} onClick={() => setStatus(s.key)}>
              {s.label}
            </button>
          ))}
        </div>
        <input
          aria-label="搜索对象"
          className="search-input"
          placeholder="搜索名称 / 厂商"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
      </div>

      {/* 列表 */}
      {!list.length ? (
        <div className="card" style={{ textAlign: 'center', color: 'var(--muted)', padding: 40 }}>
          没有符合条件的对象，换个筛选条件试试
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {list.map(({ subject, rated, score, sampleCount }) => (
            <div key={subject.id} className={`card ${rated ? 'rate-item-done' : ''}`} style={{ padding: '14px 16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                <SubjectLogo subject={subject} size={40} />
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <Link href={`/subject/${subject.id}`} className="subject-name" prefetch={false}>{subject.name}</Link>
                    <span className="pill pill-gray">{TYPE_LABELS[subject.type]}</span>
                    {rated && <span className="pill pill-teal">已评测</span>}
                  </div>
                  <span className="subject-vendor">
                    {subject.vendor}
                    {subject.tagline && <> · {subject.tagline}</>}
                    {score > 0 && <> · 综合分 {score.toFixed(1)}</>}
                  </span>
                </div>
                <button
                  className={`btn ${rated ? '' : 'btn-primary'}`}
                  onClick={() => openRate(subject.id)}
                >
                  {rated ? '修改评分' : '开始评分'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 评分弹层 */}
      {activeSubject && (
        <div className="modal-mask" onClick={() => !busy && setActiveId(null)}>
          <div
            className="modal star-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`${activeSubject.name} 维度评分`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <h3 className="card-title" style={{ marginBottom: 2 }}>维度评分</h3>
                <p className="card-desc" style={{ margin: 0 }}>{activeSubject.name}</p>
              </div>
              <button type="button" className="modal-close" aria-label="关闭弹窗" onClick={() => !busy && setActiveId(null)}>×</button>
            </div>

            <div className="star-dims">
              {activeDims.map((d) => {
                const val = ratings[d.key] || 0;
                return (
                  <div className="star-row" key={d.key}>
                    <div className="star-row-name">
                      <span className="star-dim-label">{DIMENSION_LABELS[d.key] || d.key}</span>
                      <span className="star-dim-weight">权重 {Math.round(d.weight * 100)}%</span>
                    </div>
                    <div className="star-group" role="radiogroup" aria-label={`${DIMENSION_LABELS[d.key] || d.key}评分`}>
                      {STAR_VALUES.map((n) => (
                        <button
                          key={n}
                          type="button"
                          role="radio"
                          aria-checked={val === n}
                          aria-label={`${n} 星`}
                          title={`${n} 星 · ${n * 20} 分`}
                          className={`star-btn ${n <= val ? 'on' : ''}`}
                          onClick={() => setRatings((prev) => ({ ...prev, [d.key]: n }))}
                        >
                          ★
                        </button>
                      ))}
                    </div>
                    <span className={`star-row-val ${val > 0 ? 'set' : ''}`}>
                      {val > 0 ? `${val} 星 · ${val * 20} 分` : '未评'}
                    </span>
                  </div>
                );
              })}
            </div>

            {err && <div className="notice notice-error">{err}</div>}

            <div className="modal-foot">
              <button type="button" className="btn" disabled={busy} onClick={() => setActiveId(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={submitRating}>
                {busy ? '提交中…' : '提交评分'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
