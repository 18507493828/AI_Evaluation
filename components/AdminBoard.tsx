'use client';

import { useMemo, useState } from 'react';
import { DIMENSION_LABELS, DIMENSIONS_BY_TYPE, SOURCE_LABELS, TYPE_LABELS, type EvalDatabase, type SubjectType } from '@/lib/types';
import { SubjectManager } from './SubjectManager';

type Tab = 'subjects' | 'judgment' | 'item' | 'review';

const ADMIN_TABS: Array<{
  key: Tab;
  label: string;
  icon: string;
  menuDesc: string;
  desc: string;
  count: (db: EvalDatabase) => number;
  unit: string;
}> = [
  {
    key: 'subjects',
    label: '对象管理',
    icon: '对',
    menuDesc: '模型 / Agent / 工具',
    desc: '手动添加大模型、Agent、开源工具，并查看各赛道对象列表',
    count: (db) => db.subjects.length,
    unit: '个对象',
  },
  {
    key: 'judgment',
    label: '录入评分',
    icon: '评',
    menuDesc: '人工 / AI 判分',
    desc: '按维度打分，综合分自动汇总；支持 AI 测评与开发者测评两种来源',
    count: (db) => db.judgments.length,
    unit: '条判分',
  },
  {
    key: 'item',
    label: '新增题目',
    icon: '题',
    menuDesc: '扩充赛道题库',
    desc: '为对应赛道添加新题目，评分维度自动匹配',
    count: (db) => db.dataset_items.length,
    unit: '道题目',
  },
  {
    key: 'review',
    label: '创建盲测任务',
    icon: '测',
    menuDesc: '同题双作答盲测',
    desc: '选择同一道题的两份作答，盲测页将隐去产品名称供评测员比较',
    count: (db) => db.review_tasks.length,
    unit: '个任务',
  },
];

export function AdminBoard({ db }: { db: EvalDatabase }) {
  const [tab, setTab] = useState<Tab>('subjects');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const [itemDataset, setItemDataset] = useState(db.datasets[0]?.id || '');
  const [itemTitle, setItemTitle] = useState('');
  const [itemPrompt, setItemPrompt] = useState('');
  const [itemRef, setItemRef] = useState('');
  const [itemDifficulty, setItemDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');

  const [jType, setJType] = useState<SubjectType>(db.subjects[0]?.type || 'llm');
  const [jSubject, setJSubject] = useState(db.subjects[0]?.id || '');
  const [jItem, setJItem] = useState('');
  const [jSource, setJSource] = useState<'ai_auto' | 'human'>('human');
  const [jJudge, setJJudge] = useState('人工评测员');
  const [jRationale, setJRationale] = useState('');
  const [jOutput, setJOutput] = useState('');
  const [jScores, setJScores] = useState<Record<string, string>>({});

  const [rItem, setRItem] = useState(db.dataset_items[0]?.id || '');
  const [rLeft, setRLeft] = useState('');
  const [rRight, setRRight] = useState('');

  const subject = useMemo(() => db.subjects.find((s) => s.id === jSubject), [db.subjects, jSubject]);
  const dims = subject ? DIMENSIONS_BY_TYPE[subject.type] : [];
  const datasetOfSubject = db.datasets.find((d) => d.subject_type === subject?.type);
  const itemsForJudgment = db.dataset_items.filter((i) => i.dataset_id === datasetOfSubject?.id);
  const itemsForReview = db.run_items.filter((r) => r.dataset_item_id === rItem);
  const subjectsOfType = useMemo(() => db.subjects.filter((s) => s.type === jType), [db.subjects, jType]);
  const activeTab = ADMIN_TABS.find((t) => t.key === tab) || ADMIN_TABS[0];

  async function post(url: string, body: unknown, reload = true) {
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '请求失败');
      setMsg('操作成功，数据已写入。');
      if (reload) setTimeout(() => window.location.reload(), 600);
      return data;
    } catch (e) {
      setErr(e instanceof Error ? e.message : '操作失败');
      return null;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-shell">
      <aside className="admin-side">
        <div className="admin-side-head">
          <h2>后台管理</h2>
        </div>
        <nav className="admin-menu" aria-label="后台管理菜单">
          {ADMIN_TABS.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                className={`admin-menu-btn ${active ? 'active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => { setTab(t.key); setMsg(''); setErr(''); }}
              >
                <span className="admin-menu-icon" aria-hidden="true">{t.icon}</span>
                <span className="admin-menu-text">
                  <span className="admin-menu-label">{t.label}</span>
                  <span className="admin-menu-desc">{t.menuDesc}</span>
                </span>
                <span className="admin-menu-badge" title={t.unit}>{t.count(db)}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      <section className="admin-main">
        <div className="section-head" style={{ marginTop: 0 }}>
          <div>
            <h2>{activeTab.label}</h2>
            <p>{activeTab.desc}</p>
          </div>
        </div>

        {msg && <div className="notice notice-success">{msg}</div>}
        {err && <div className="notice notice-error">{err}</div>}

        {tab === 'subjects' && <SubjectManager db={db} embedded />}

        {tab === 'judgment' && (
          <div className="card">
            <div className="form-row" style={{ gridTemplateColumns: '0.8fr 1.3fr 1.2fr' }}>
              <div className="field">
                <label>赛道分类</label>
                <select
                  value={jType}
                  onChange={(e) => {
                    const nextType = e.target.value as SubjectType;
                    setJType(nextType);
                    setJSubject(db.subjects.find((s) => s.type === nextType)?.id || '');
                    setJItem('');
                    setJScores({});
                  }}
                >
                  {(['llm', 'agent', 'tool'] as SubjectType[]).map((t) => (
                    <option key={t} value={t}>{TYPE_LABELS[t]}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>被测对象</label>
                <select value={jSubject} onChange={(e) => { setJSubject(e.target.value); setJItem(''); setJScores({}); }}>
                  <option value="">请选择被测对象</option>
                  {subjectsOfType.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label>题目</label>
                <select value={jItem} onChange={(e) => setJItem(e.target.value)}>
                  <option value="">请选择题目</option>
                  {itemsForJudgment.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}
                </select>
              </div>
            </div>
            <div className="form-row">
              <div className="field">
                <label>数据来源</label>
                <select value={jSource} onChange={(e) => setJSource(e.target.value as 'ai_auto' | 'human')}>
                  <option value="human">{SOURCE_LABELS.human}</option>
                  <option value="ai_auto">{SOURCE_LABELS.ai_auto}</option>
                </select>
              </div>
              <div className="field">
                <label>判分者</label>
                <input value={jJudge} onChange={(e) => setJJudge(e.target.value)} />
              </div>
            </div>
            <div className="form-row" style={{ gridTemplateColumns: `repeat(${Math.min(dims.length, 3)}, 1fr)` }}>
              {dims.map((d) => (
                <div className="field" key={d.key}>
                  <label>{DIMENSION_LABELS[d.key] || d.key}（权重 {Math.round(d.weight * 100)}%）</label>
                  <input type="number" min="0" max="100" step="0.5" placeholder="0-100"
                    value={jScores[d.key] ?? ''}
                    onChange={(e) => setJScores((prev) => ({ ...prev, [d.key]: e.target.value }))} />
                </div>
              ))}
            </div>
            <div className="field">
              <label>作答内容（可选，便于逐题核对）</label>
              <textarea value={jOutput} onChange={(e) => setJOutput(e.target.value)} placeholder="粘贴产品的原始作答" />
            </div>
            <div className="field">
              <label>判分理由</label>
              <textarea value={jRationale} onChange={(e) => setJRationale(e.target.value)} placeholder="说明做到了什么、缺了什么" />
            </div>
            <button className="btn btn-primary" disabled={busy || !jItem} onClick={() => post('/api/judgments', {
              subject_id: jSubject,
              dataset_item_id: jItem,
              source_type: jSource,
              judge_name: jJudge,
              rationale: jRationale,
              output_text: jOutput,
              scores: dims.filter((d) => jScores[d.key] !== '' && jScores[d.key] !== undefined).map((d) => ({ dimension: d.key, score: Number(jScores[d.key]), weight: d.weight })),
            })}>保存判分</button>
          </div>
        )}

        {tab === 'item' && (
          <div className="card">
            <div className="form-row">
              <div className="field"><label>所属题库</label>
                <select value={itemDataset} onChange={(e) => setItemDataset(e.target.value)}>
                  {db.datasets.map((d) => <option key={d.id} value={d.id}>{d.name} {d.version}</option>)}
                </select>
              </div>
              <div className="field"><label>难度</label>
                <select value={itemDifficulty} onChange={(e) => setItemDifficulty(e.target.value as 'easy' | 'medium' | 'hard')}>
                  <option value="easy">简单</option><option value="medium">中等</option><option value="hard">困难</option>
                </select>
              </div>
            </div>
            <div className="field"><label>题目标题</label><input value={itemTitle} onChange={(e) => setItemTitle(e.target.value)} /></div>
            <div className="field"><label>题目内容</label><textarea value={itemPrompt} onChange={(e) => setItemPrompt(e.target.value)} /></div>
            <div className="field"><label>参考要点</label><textarea value={itemRef} onChange={(e) => setItemRef(e.target.value)} /></div>
            <button className="btn btn-primary" disabled={busy || !itemTitle || !itemPrompt} onClick={() => post('/api/dataset-items', {
              dataset_id: itemDataset, title: itemTitle, prompt: itemPrompt, reference_answer: itemRef, difficulty: itemDifficulty,
            })}>保存题目</button>
          </div>
        )}

        {tab === 'review' && (
          <div className="card">
            <div className="field"><label>题目</label>
              <select value={rItem} onChange={(e) => { setRItem(e.target.value); setRLeft(''); setRRight(''); }}>
                {db.dataset_items.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}
              </select>
            </div>
            <div className="form-row">
              <div className="field"><label>方案 A（作答）</label>
                <select value={rLeft} onChange={(e) => setRLeft(e.target.value)}>
                  <option value="">请选择</option>
                  {itemsForReview.map((r) => <option key={r.id} value={r.id}>{db.subjects.find((s) => s.id === r.subject_id)?.name || '未知产品'}</option>)}
                </select>
              </div>
              <div className="field"><label>方案 B（作答）</label>
                <select value={rRight} onChange={(e) => setRRight(e.target.value)}>
                  <option value="">请选择</option>
                  {itemsForReview.map((r) => <option key={r.id} value={r.id}>{db.subjects.find((s) => s.id === r.subject_id)?.name || '未知产品'}</option>)}
                </select>
              </div>
            </div>
            <button className="btn btn-primary" disabled={busy || !rLeft || !rRight || rLeft === rRight} onClick={() => post('/api/reviews', {
              action: 'create', dataset_item_id: rItem, left_run_item_id: rLeft, right_run_item_id: rRight,
            })}>创建盲测任务</button>
          </div>
        )}
      </section>
    </div>
  );
}
