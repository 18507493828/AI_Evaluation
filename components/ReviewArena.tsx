'use client';

import { useMemo, useState } from 'react';
import { TYPE_LABELS, type SubjectType } from '@/lib/types';
import { SubjectPicker } from './SubjectPickerModal';

export interface ArenaDimension {
  key: string;
  label: string;
  score: number;
  aiText: string;
}

export interface ArenaSubject {
  id: string;
  name: string;
  vendor: string;
  type: SubjectType;
  overall: number;
  dims: ArenaDimension[];
  my: Record<string, { score: number; note: string }>;
}

const TYPE_ORDER: SubjectType[] = ['llm', 'agent', 'tool'];

export function ReviewArena({ subjects }: { subjects: ArenaSubject[] }) {
  const [type, setType] = useState<SubjectType>('llm');
  const [subjectId, setSubjectId] = useState(() => subjects.find((s) => s.type === 'llm')?.id || subjects[0]?.id || '');
  const [dimKey, setDimKey] = useState(() => subjects.find((s) => s.type === 'llm')?.dims[0]?.key || '');
  const [myMap, setMyMap] = useState<Record<string, Record<string, { score: number; note: string }>>>(() =>
    Object.fromEntries(subjects.map((s) => [s.id, s.my]))
  );
  const [score, setScore] = useState(60);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const list = useMemo(() => subjects.filter((s) => s.type === type), [subjects, type]);
  const subject = list.find((s) => s.id === subjectId) || list[0];
  const dim = subject?.dims.find((d) => d.key === dimKey) || subject?.dims[0];

  function syncForm(s: ArenaSubject | undefined, key: string) {
    const mine = s ? myMap[s.id]?.[key] : undefined;
    setScore(mine?.score ?? 60);
    setNote(mine?.note ?? '');
    setMsg('');
  }

  function pickType(next: SubjectType) {
    setType(next);
    const first = subjects.find((s) => s.type === next);
    setSubjectId(first?.id || '');
    setDimKey(first?.dims[0]?.key || '');
    syncForm(first, first?.dims[0]?.key || '');
  }

  function pickSubject(id: string) {
    setSubjectId(id);
    const s = subjects.find((x) => x.id === id);
    setDimKey(s?.dims[0]?.key || '');
    syncForm(s, s?.dims[0]?.key || '');
  }

  function pickDimension(key: string) {
    setDimKey(key);
    syncForm(subject, key);
  }

  async function submit() {
    if (!subject || !dim) return;
    if (!Number.isFinite(score) || score < 0 || score > 100) {
      setMsg('评分需在 0-100 之间');
      return;
    }
    setBusy(true);
    setMsg('');
    try {
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'dimension', subject_id: subject.id, dimension: dim.key, score, note }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '提交失败');
      setMyMap((prev) => ({
        ...prev,
        [subject.id]: { ...(prev[subject.id] || {}), [dim.key]: { score, note } },
      }));
      setMsg('已提交');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '提交失败');
    } finally {
      setBusy(false);
    }
  }

  const mine = subject && dim ? myMap[subject.id]?.[dim.key] : undefined;

  return (
    <>
      <div className="tabs" style={{ marginBottom: 16 }}>
        {TYPE_ORDER.map((t) => (
          <button key={t} type="button" className={`tab ${type === t ? 'active' : ''}`} onClick={() => pickType(t)}>
            {TYPE_LABELS[t]}
          </button>
        ))}
      </div>

      <div className="grid-2" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3 className="card-title">选择评测对象</h3>
          <SubjectPicker
            subjects={list.map((s) => ({ id: s.id, name: s.name, vendor: s.vendor, type: s.type, overall: s.overall }))}
            value={subject?.id || ''}
            typeLabel={TYPE_LABELS[type]}
            onChange={pickSubject}
          />

          <h3 className="card-title" style={{ marginTop: 18 }}>选择评测维度</h3>
          <div className="dim-list">
            {subject?.dims.map((d) => {
              const rated = myMap[subject.id]?.[d.key];
              return (
                <button
                  key={d.key}
                  type="button"
                  className={`dim-item ${dim?.key === d.key ? 'active' : ''}`}
                  onClick={() => pickDimension(d.key)}
                >
                  <span className="dim-item-name">{d.label}</span>
                  {rated && <span className="pill pill-green">已评 {rated.score}</span>}
                  <span className="dim-item-score">{d.score.toFixed(1)}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="card">
          {subject && dim ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <h3 className="card-title" style={{ margin: 0 }}>{subject.name} · {dim.label}</h3>
                <span className="pill pill-blue">AI 评分 {dim.score.toFixed(1)}</span>
              </div>

              <div className="field" style={{ marginTop: 14 }}>
                <label>AI 评测</label>
                <div className="ai-review-text">{dim.aiText || '暂无该维度的 AI 评测'}</div>
              </div>

              <div className="field">
                <label>我的评分（0-100）</label>
                <div className="rate-box">
                  <div className="rate-score">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      value={score}
                      onChange={(e) => setScore(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                    />
                    <span>分</span>
                  </div>
                  <div className="rate-slider">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={score}
                      style={{
                        background: `linear-gradient(to right, var(--accent) 0%, var(--accent) ${score}%, #e7e7e5 ${score}%, #e7e7e5 100%)`,
                      }}
                      onChange={(e) => setScore(Number(e.target.value))}
                    />
                    <div className="rate-ticks">
                      <span>0</span>
                      <span>50</span>
                      <span>100</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="field">
                <label>评语（可选）</label>
                <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="说说你使用后的实际感受" />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary" disabled={busy} onClick={submit}>
                  {busy ? '提交中...' : mine ? '更新我的评分' : '提交我的评分'}
                </button>
                {msg && <span className={msg === '已提交' ? 'pill pill-green' : 'pill pill-orange'}>{msg}</span>}
              </div>
            </>
          ) : (
            <p style={{ color: 'var(--muted)' }}>暂无评测对象。</p>
          )}
        </div>
      </div>
    </>
  );
}
