'use client';

import { useMemo, useState } from 'react';
import { DIMENSION_LABELS, DIMENSIONS_BY_TYPE, SOURCE_LABELS, TYPE_LABELS, type AppSettings, type EvalDatabase, type SubjectType } from '@/lib/types';
import { SourceBadge } from './Ui';
import { SubjectManager } from './SubjectManager';

type Tab = 'subjects' | 'judgment' | 'item' | 'review' | 'ai' | 'config' | 'records';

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
    label: '创建评测任务',
    icon: '测',
    menuDesc: '同题双作答对比',
    desc: '选择同一道题的两份作答，评测页将隐去产品名称供评测员比较',
    count: (db) => db.review_tasks.length,
    unit: '个任务',
  },
  {
    key: 'ai',
    label: 'AI 测评',
    icon: 'AI',
    menuDesc: '模型重跑',
    desc: '调用裁判模型对 Agent / 开源工具逐题重新评测，写入 AI 测评榜',
    count: (db) => db.subjects.filter((s) => s.type !== 'llm').length,
    unit: '个对象',
  },
  {
    key: 'config',
    label: '榜单配置',
    icon: '权',
    menuDesc: '维度权重',
    desc: '调整各赛道维度权重，保存后全站榜单即时按新口径重算',
    count: () => 3,
    unit: '个赛道',
  },
  {
    key: 'records',
    label: '评分明细',
    icon: '单',
    menuDesc: '判分核查',
    desc: '最近判分记录核查：来源、判分者、维度分与理由',
    count: (db) => db.judgments.length,
    unit: '条判分',
  },
];

export function AdminBoard({ db, settings }: { db: EvalDatabase; settings: AppSettings }) {
  const [tab, setTab] = useState<Tab>('subjects');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const [aiType, setAiType] = useState<SubjectType>('agent');
  const [aiSubject, setAiSubject] = useState('');
  const [aiRunning, setAiRunning] = useState(false);
  const [aiResult, setAiResult] = useState('');
  const [weights, setWeights] = useState<Record<SubjectType, Record<string, number>>>(() =>
    JSON.parse(JSON.stringify(settings.dimension_weights)) as Record<SubjectType, Record<string, number>>
  );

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
  const aiSubjects = useMemo(() => db.subjects.filter((s) => s.type === aiType), [db.subjects, aiType]);

  const subjectById = useMemo(() => new Map(db.subjects.map((s) => [s.id, s])), [db.subjects]);
  const itemById = useMemo(() => new Map(db.dataset_items.map((i) => [i.id, i])), [db.dataset_items]);
  const recentJudgments = useMemo(
    () => [...db.judgments].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, 300),
    [db.judgments]
  );

  async function runAiEvaluate() {
    if (!aiSubject) return;
    setAiRunning(true);
    setAiResult('');
    setErr('');
    try {
      const res = await fetch('/api/ai-evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject_id: aiSubject }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI 测评失败');
      setAiResult(data.message || 'AI 测评完成');
      setTimeout(() => window.location.reload(), 1500);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'AI 测评失败');
    } finally {
      setAiRunning(false);
    }
  }

  async function saveWeights() {
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dimension_weights: weights }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '保存失败');
      setMsg('榜单权重已保存，全站榜单按新口径重算。');
      setTimeout(() => window.location.reload(), 800);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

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
            })}>创建评测任务</button>
          </div>
        )}

        {tab === 'ai' && (
          <div className="card">
            <h3 className="card-title">AI 测评重跑</h3>
            <p className="card-desc">
              调用裁判模型对选中对象逐题重新评测，结果写入「AI 测评」来源。需要在环境变量中配置 JUDGE_API_BASE / JUDGE_API_KEY / JUDGE_MODEL（OpenAI 兼容协议）。
              大模型赛道以公开智能指数为准，不支持重跑。
            </p>
            <div className="form-row">
              <div className="field">
                <label>赛道</label>
                <select value={aiType} onChange={(e) => { setAiType(e.target.value as SubjectType); setAiSubject(''); setAiResult(''); }}>
                  {(['agent', 'tool'] as SubjectType[]).map((t) => (
                    <option key={t} value={t}>{TYPE_LABELS[t]}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>被测对象</label>
                <select value={aiSubject} onChange={(e) => { setAiSubject(e.target.value); setAiResult(''); }}>
                  <option value="">请选择对象</option>
                  {aiSubjects.map((s) => <option key={s.id} value={s.id}>{s.name}（{s.vendor}）</option>)}
                </select>
              </div>
            </div>
            {aiResult && <div className="notice notice-success">{aiResult}</div>}
            <button className="btn btn-primary" disabled={aiRunning || !aiSubject} onClick={runAiEvaluate}>
              {aiRunning ? 'AI 测评进行中，请稍候…' : '开始 AI 测评'}
            </button>
            {aiRunning && <p className="card-desc" style={{ marginTop: 8 }}>逐题调用模型中，题目较多时需要一些时间，请勿重复点击。</p>}
          </div>
        )}

        {tab === 'config' && (
          <div>
            <div className="notice notice-info">
              权重按百分比填写（合计自动归一化为 100%），保存后榜单综合分与各指标榜立即按新口径重算。单维度指标榜不受权重影响。
            </div>
            {(['llm', 'agent', 'tool'] as SubjectType[]).map((type) => {
              const dims = DIMENSIONS_BY_TYPE[type];
              const sum = dims.reduce((a, d) => a + (weights[type]?.[d.key] ?? 0), 0);
              return (
                <div className="card" key={type} style={{ marginTop: 14 }}>
                  <h3 className="card-title">{TYPE_LABELS[type]}赛道权重</h3>
                  <p className="card-desc">当前合计 {Math.round(sum * 1000) / 10}%{type === 'llm' ? '（大模型综合分以公开指数为准，权重仅作用于站内维度评分）' : ''}</p>
                  <div className="form-row" style={{ gridTemplateColumns: `repeat(${Math.min(dims.length, 3)}, 1fr)` }}>
                    {dims.map((d) => (
                      <div className="field" key={d.key}>
                        <label>{DIMENSION_LABELS[d.key] || d.key}</label>
                        <input
                          type="number" min="0" max="100" step="0.5"
                          value={Math.round((weights[type]?.[d.key] ?? 0) * 1000) / 10}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setWeights((prev) => ({
                              ...prev,
                              [type]: { ...prev[type], [d.key]: Number.isFinite(v) ? v / 100 : 0 },
                            }));
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
            <button className="btn btn-primary" style={{ marginTop: 14 }} disabled={busy} onClick={saveWeights}>
              {busy ? '保存中…' : '保存权重配置'}
            </button>
          </div>
        )}

        {tab === 'records' && (
          <div className="card">
            <h3 className="card-title">评分明细</h3>
            <p className="card-desc">最近 {recentJudgments.length} 条判分（共 {db.judgments.length} 条），按时间倒序</p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>时间</th><th>对象</th><th>题目</th><th>来源</th><th>判分者</th><th>总分</th><th>维度分 / 理由</th></tr>
                </thead>
                <tbody>
                  {recentJudgments.map((j) => {
                    const s = subjectById.get(j.subject_id);
                    const item = itemById.get(j.dataset_item_id);
                    return (
                      <tr key={j.id}>
                        <td style={{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>{j.created_at.slice(0, 16)}</td>
                        <td>{s ? <a href={`/subject/${s.id}`} className="subject-name">{s.name}</a> : <b>未知对象</b>}</td>
                        <td style={{ fontSize: 12, maxWidth: 160 }}>{item?.title || '-'}</td>
                        <td><SourceBadge source={j.source_type} /></td>
                        <td style={{ fontSize: 12 }}>{j.judge_name}</td>
                        <td><b>{j.total_score.toFixed(1)}</b></td>
                        <td style={{ fontSize: 12, color: 'var(--muted)', maxWidth: 280 }}>
                          {j.scores.length ? j.scores.map((sc) => `${DIMENSION_LABELS[sc.dimension] || sc.dimension} ${sc.score}`).join(' · ') : ''}
                          {j.rationale ? <div style={{ marginTop: 2 }}>{j.rationale}</div> : null}
                        </td>
                      </tr>
                    );
                  })}
                  {!recentJudgments.length && <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--muted)', padding: 28 }}>暂无判分记录</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
