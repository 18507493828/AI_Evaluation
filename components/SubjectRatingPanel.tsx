'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';

export type RatingDim = {
  key: string;
  label: string;
  weight: number;
  score: number | null;
};

const STAR_VALUES = [1, 2, 3, 4, 5];
const STAR_SCORES = [20, 40, 60, 80, 100];

export function SubjectRatingPanel({
  subjectId,
  subjectName,
  loggedIn,
  datasetItemId,
  dims,
}: {
  subjectId: string;
  subjectName: string;
  loggedIn: boolean;
  datasetItemId: string | null;
  dims: RatingDim[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [hover, setHover] = useState<{ key: string; val: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const ratedCount = dims.filter((d) => (ratings[d.key] || 0) >= 1).length;
  const allRated = dims.length > 0 && ratedCount === dims.length;
  const weightSum = dims.reduce((a, d) => a + d.weight, 0);
  const previewTotal = weightSum > 0
    ? dims.reduce((a, d) => a + (ratings[d.key] || 0) * 20 * d.weight, 0) / weightSum
    : 0;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy]);

  function openModal() {
    if (!loggedIn) {
      window.location.href = `/login?next=${encodeURIComponent(`/subject/${subjectId}`)}`;
      return;
    }
    setErr('');
    setRatings({});
    setHover(null);
    setOpen(true);
  }

  function close() {
    if (busy) return;
    setOpen(false);
    setErr('');
  }

  async function save() {
    if (!datasetItemId) {
      setErr('暂无可评分题目');
      return;
    }
    if (!allRated) {
      setErr('请为每个维度都打分');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const scores = dims.map((d) => ({
        dimension: d.key,
        score: ratings[d.key] * 20,
        weight: d.weight,
      }));
      const rationale = `星级评分：${dims.map((d) => `${d.label} ${ratings[d.key]}星（${ratings[d.key] * 20}分）`).join(' · ')}`;
      const res = await fetch('/api/judgments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject_id: subjectId,
          dataset_item_id: datasetItemId,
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
      setOpen(false);
      router.refresh();
    } catch {
      setErr('网络异常，请稍后重试');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="btn btn-primary rating-open-btn" onClick={openModal}>
        <span aria-hidden="true">★</span> 维度评分
      </button>

      {open && mounted && createPortal(
        <div className="modal-mask" onClick={close}>
          <div
            className="modal star-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`${subjectName} 维度评分`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <h3 className="card-title" style={{ marginBottom: 2 }}>维度评分</h3>
                <p className="card-desc" style={{ margin: 0 }}>{subjectName} · 已评 {ratedCount}/{dims.length}</p>
              </div>
              <button type="button" className="modal-close" aria-label="关闭弹窗" onClick={close}>×</button>
            </div>

            <div className="star-dims">
              {dims.map((d) => {
                const val = ratings[d.key] || 0;
                const shown = hover?.key === d.key ? hover.val : val;
                return (
                  <div className="star-row" key={d.key}>
                    <div className="star-row-name">
                      <span className="star-dim-label">{d.label}</span>
                      <span className="star-dim-weight">权重 {Math.round(d.weight * 100)}%</span>
                    </div>
                    <div className="star-group" role="radiogroup" aria-label={`${d.label}评分`} onMouseLeave={() => setHover(null)}>
                      {STAR_VALUES.map((n) => (
                        <button
                          key={n}
                          type="button"
                          role="radio"
                          aria-checked={val === n}
                          aria-label={`${d.label} ${n} 星`}
                          title={`${n} 星 · ${STAR_SCORES[n - 1]} 分`}
                          className={`star-btn ${n <= shown ? 'on' : ''}`}
                          onMouseEnter={() => setHover({ key: d.key, val: n })}
                          onClick={() => setRatings((prev) => ({ ...prev, [d.key]: n }))}
                        >
                          ★
                        </button>
                      ))}
                    </div>
                    <span className={`star-row-val ${shown > 0 ? 'set' : ''}`}>
                      {shown > 0 ? `${shown} 星 · ${shown * 20} 分` : '未评'}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="star-summary">
              <div>
                <span className="star-summary-label">加权综合得分</span>
                <span className="star-summary-hint">
                  {allRated ? '各维度按权重折算' : `还有 ${dims.length - ratedCount} 个维度未评`}
                </span>
              </div>
              <b>{allRated ? previewTotal.toFixed(1) : '—'}</b>
            </div>

            {err && <div className="notice notice-error">{err}</div>}

            <div className="modal-foot">
              <button type="button" className="btn" disabled={busy} onClick={close}>取消</button>
              <button type="button" className="btn btn-primary" disabled={busy || !allRated} onClick={save}>
                {busy ? '提交中…' : '提交评分'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
