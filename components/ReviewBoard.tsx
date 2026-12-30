'use client';

import { useMemo, useState } from 'react';
import type { EvalDatabase, ReviewTask } from '@/lib/types';
import Link from 'next/link';

const DIFFICULTY_LABELS: Record<string, string> = { easy: '简单', medium: '中等', hard: '困难' };

function cleanOutput(text?: string) {
  if (!text) return '';
  return text.replace(/^【公开榜单数据摘录】\r?\n(产品：[^\n]*\n)?(来源：[^\n]*\n)?/, '');
}

export function ReviewBoard({ db, defaultReviewer = '' }: { db: EvalDatabase; defaultReviewer?: string }) {
  const [tasks, setTasks] = useState<ReviewTask[]>(db.review_tasks);
  const [activeId, setActiveId] = useState(db.review_tasks.find((t) => t.status === 'pending')?.id || db.review_tasks[0]?.id || '');
  const [winner, setWinner] = useState<'left' | 'right' | 'tie' | null>(null);
  const [note, setNote] = useState(db.review_tasks[0]?.note || '');
  const [reviewer, setReviewer] = useState(defaultReviewer);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const itemsById = useMemo(() => new Map(db.dataset_items.map((i) => [i.id, i])), [db.dataset_items]);
  const runById = useMemo(() => new Map(db.run_items.map((r) => [r.id, r])), [db.run_items]);
  const subjectById = useMemo(() => new Map(db.subjects.map((s) => [s.id, s])), [db.subjects]);
  const active = tasks.find((t) => t.id === activeId) || tasks[0];
  const done = tasks.filter((t) => t.status === 'completed').length;
  const pending = tasks.filter((t) => t.status === 'pending').length;

  const reveal = active && active.status === 'completed';
  const leftSubject = active ? subjectById.get(runById.get(active.left_run_item_id)?.subject_id || '') : null;
  const rightSubject = active ? subjectById.get(runById.get(active.right_run_item_id)?.subject_id || '') : null;

  async function submit() {
    if (!active || !winner) return;
    setBusy(true);
    setMsg('');
    try {
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'submit', task_id: active.id, winner, note }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '提交失败');
      setTasks((prev) => prev.map((t) => (t.id === active.id ? { ...t, status: 'completed', winner, reviewer, note } : t)));
      setMsg('已保存');
      const next = tasks.find((t) => t.status === 'pending' && t.id !== active.id);
      if (next) {
        setTimeout(() => {
          setActiveId(next.id);
          setWinner(null);
          setNote('');
          setMsg('');
        }, 1200);
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '提交失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="stat-grid">
        <div className="stat"><b>{tasks.length}</b><span>评测任务总数</span></div>
        <div className="stat"><b>{pending}</b><span>待评测</span></div>
        <div className="stat"><b>{done}</b><span>已完成</span></div>
        <div className="stat"><b>{tasks.length ? Math.round((done / tasks.length) * 100) : 0}%</b><span>完成进度</span></div>
      </div>

      <div className="grid-2" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3 className="card-title">评测任务</h3>
          <div style={{ display: 'grid', gap: 8, maxHeight: 460, overflow: 'auto' }}>
            {tasks.map((t, idx) => {
              const item = itemsById.get(t.dataset_item_id);
              return (
                <button
                  key={t.id}
                  onClick={() => { setActiveId(t.id); setWinner(t.winner); setNote(t.note || ''); setMsg(''); }}
                  style={{
                    textAlign: 'left', border: '1px solid var(--line)', borderRadius: 10,
                    padding: '10px 12px', background: t.id === active?.id ? '#eef2ff' : '#fff',
                    borderColor: t.id === active?.id ? 'var(--blue)' : 'var(--line)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, fontSize: 13 }}>
                    <span>#{idx + 1} {item?.title || '未命名题目'}</span>
                    <span className={`pill ${t.status === 'completed' ? 'pill-green' : 'pill-orange'}`}>{t.status === 'completed' ? '已完成' : '待评测'}</span>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 3 }}>难度：{DIFFICULTY_LABELS[item?.difficulty || 'medium'] || '中等'}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="card">
          {active ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <h3 className="card-title">{itemsById.get(active.dataset_item_id)?.title || '未命名题目'}</h3>
                <span className="pill pill-teal">开发者测评</span>
              </div>
              <p className="card-desc">{itemsById.get(active.dataset_item_id)?.prompt}</p>
              <div className="grid-2">
                <div className="blind-card">
                  <h4>方案 A</h4>
                  <div className="blind-output">{cleanOutput(runById.get(active.left_run_item_id)?.output_text) || '暂无输出'}</div>
                </div>
                <div className="blind-card">
                  <h4>方案 B</h4>
                  <div className="blind-output">{cleanOutput(runById.get(active.right_run_item_id)?.output_text) || '暂无输出'}</div>
                </div>
              </div>
              <div className="blind-actions">
                <button className={`btn ${winner === 'left' ? 'selected' : ''}`} disabled={Boolean(reveal)} onClick={() => setWinner('left')}>A 更好</button>
                <button className={`btn ${winner === 'tie' ? 'selected' : ''}`} disabled={Boolean(reveal)} onClick={() => setWinner('tie')}>平局</button>
                <button className={`btn ${winner === 'right' ? 'selected' : ''}`} disabled={Boolean(reveal)} onClick={() => setWinner('right')}>B 更好</button>
                <button className="btn btn-teal" disabled={!winner || busy || Boolean(reveal)} onClick={submit}>{busy ? '提交中...' : '提交评测结论'}</button>
              </div>
              <div className="field" style={{ marginTop: 14 }}>
                <label>评语（可选）</label>
                <textarea disabled={Boolean(reveal)} value={note || ''} onChange={(e) => setNote(e.target.value)} />
              </div>
              {msg && <div className="notice notice-success">{msg}</div>}
              {reveal && (
                <div className="notice notice-info">
                  方案 A = {leftSubject ? <Link href={`/subject/${leftSubject.id}`} className="subject-name" prefetch={false}>{leftSubject.name}</Link> : '未知'}；方案 B = {rightSubject ? <Link href={`/subject/${rightSubject.id}`} className="subject-name" prefetch={false}>{rightSubject.name}</Link> : '未知'}；
                  {active.winner === 'left' ? 'A 更好' : active.winner === 'right' ? 'B 更好' : '平局'}（{active.reviewer}）
                </div>
              )}
            </>
          ) : <p style={{ color: 'var(--muted)' }}>暂无待评测任务。</p>}
        </div>
      </div>
    </>
  );
}
