'use client';

import { useMemo, useRef, useState } from 'react';
import { computeLeaderboard } from '@/lib/analytics';
import { DIMENSION_LABELS, DIMENSIONS_BY_TYPE, METRIC_OVERALL, SOURCE_LABELS, TYPE_LABELS, type AppSettings, type EvalDatabase, type SubjectType } from '@/lib/types';
import { OptionPicker, SubjectPicker, type PickerOption, type PickerSubject } from './SubjectPickerModal';
import { SourceBadge } from './Ui';
import { SubjectManager } from './SubjectManager';

type Tab = 'dashboard' | 'subjects' | 'ai' | 'records' | 'reviews' | 'config' | 'audit';

const RECORDS_PAGE_SIZE = 50;

const ADMIN_TABS: Array<{
  key: Tab;
  label: string;
  icon: string;
  menuDesc: string;
  count: (db: EvalDatabase) => number;
  unit: string;
}> = [
  {
    key: 'dashboard',
    label: '数据概览',
    icon: '览',
    menuDesc: 'KPI · Top5 · 待办',
    count: () => 0,
    unit: '',
  },
  {
    key: 'subjects',
    label: '对象管理',
    icon: '对',
    menuDesc: '模型 / Agent / 工具',
    count: (db) => db.subjects.length,
    unit: '个对象',
  },
  {
    key: 'ai',
    label: 'AI 测评',
    icon: 'AI',
    menuDesc: '模型重跑',
    count: (db) => db.subjects.length,
    unit: '个对象',
  },
  {
    key: 'records',
    label: '评分明细',
    icon: '单',
    menuDesc: '判分核查',
    count: (db) => db.judgments.length,
    unit: '条判分',
  },
  {
    key: 'reviews',
    label: '反馈审核',
    icon: '审',
    menuDesc: '用户反馈审核',
    count: (db) => (db.feedbacks || []).filter((f) => !f.status || f.status === 'pending').length,
    unit: '条待审',
  },
  {
    key: 'config',
    label: '榜单配置',
    icon: '权',
    menuDesc: '维度权重',
    count: () => 3,
    unit: '个赛道',
  },
  {
    key: 'audit',
    label: '操作审计',
    icon: '审',
    menuDesc: '管理操作记录',
    count: (db) => (db.audit_logs?.length || 0),
    unit: '条记录',
  },
];

export function AdminBoard({ db, settings }: { db: EvalDatabase; settings: AppSettings }) {
  const [tab, setTab] = useState<Tab>('dashboard');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const [aiSelected, setAiSelected] = useState<string[]>([]);
  const [aiRunning, setAiRunning] = useState(false);
  const [aiResult, setAiResult] = useState('');
  const [aiProgress, setAiProgress] = useState('');
  const aiAbort = useRef(false);
  const [weights, setWeights] = useState<Record<SubjectType, Record<string, number>>>(() =>
    JSON.parse(JSON.stringify(settings.dimension_weights)) as Record<SubjectType, Record<string, number>>
  );

  const [recType, setRecType] = useState<SubjectType>('llm');
  const [recSource, setRecSource] = useState<'all' | 'ai_auto' | 'human' | 'public'>('all');
  const [recPage, setRecPage] = useState(1);

  const activeTab = ADMIN_TABS.find((t) => t.key === tab) || ADMIN_TABS[0];
  const allPickerSubjects = useMemo<PickerSubject[]>(() => {
    const out: PickerSubject[] = [];
    for (const t of ['llm', 'agent', 'tool'] as SubjectType[]) {
      const rows = computeLeaderboard(db, t, 'all', { metric: METRIC_OVERALL });
      const scoreById = new Map(rows.map((r) => [r.subject_id, r.total_score]));
      out.push(...db.subjects.filter((s) => s.type === t).map((s) => ({
        id: s.id,
        name: s.name,
        vendor: s.vendor,
        type: s.type,
        overall: scoreById.get(s.id) ?? 0,
      })));
    }
    return out;
  }, [db]);

  const subjectById = useMemo(() => new Map(db.subjects.map((s) => [s.id, s])), [db.subjects]);
  const itemById = useMemo(() => new Map(db.dataset_items.map((i) => [i.id, i])), [db.dataset_items]);

  const trackOptions: PickerOption[] = (['llm', 'agent', 'tool'] as SubjectType[]).map((t) => ({
    id: t,
    name: TYPE_LABELS[t],
  }));
  const sourceFilterOptions: PickerOption[] = (['all', 'ai_auto', 'human', 'public'] as const).map((s) => ({
    id: s,
    name: SOURCE_LABELS[s],
  }));

  const recentJudgments = useMemo(
    () => [...db.judgments].sort((a, b) => b.total_score - a.total_score || (a.created_at < b.created_at ? 1 : -1)),
    [db.judgments]
  );
  const filteredJudgments = useMemo(
    () => recentJudgments.filter((j) =>
      subjectById.get(j.subject_id)?.type === recType && (recSource === 'all' || j.source_type === recSource)
    ),
    [recentJudgments, recType, recSource, subjectById]
  );
  const recTotalPages = Math.max(1, Math.ceil(filteredJudgments.length / RECORDS_PAGE_SIZE));
  const recSafePage = Math.min(recPage, recTotalPages);
  const recPaged = filteredJudgments.slice((recSafePage - 1) * RECORDS_PAGE_SIZE, recSafePage * RECORDS_PAGE_SIZE);
  const recPageNumbers: number[] = [];
  for (let p = 1; p <= recTotalPages; p++) {
    if (p === 1 || p === recTotalPages || Math.abs(p - recSafePage) <= 2) recPageNumbers.push(p);
  }

  async function evaluateOne(subjectId: string): Promise<string> {
    const res = await fetch('/api/ai-evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject_id: subjectId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'AI 测评失败');
    return data.message || 'AI 测评完成';
  }

  async function runAiEvaluate() {
    const list = aiSelected
      .map((id) => allPickerSubjects.find((s) => s.id === id))
      .filter((s): s is PickerSubject => Boolean(s));
    if (!list.length || aiRunning) return;
    aiAbort.current = false;
    setAiRunning(true);
    setAiResult('');
    setAiProgress('');
    setErr('');
    let ok = 0;
    const failed: string[] = [];
    for (let i = 0; i < list.length; i++) {
      if (aiAbort.current) break;
      setAiProgress(`正在评测 ${i + 1}/${list.length}：${list[i].name}`);
      try {
        await evaluateOne(list[i].id);
        ok += 1;
      } catch (e) {
        failed.push(`${list[i].name}：${e instanceof Error ? e.message : '评测失败'}`);
      }
    }
    const stopped = aiAbort.current;
    setAiProgress('');
    setAiRunning(false);
    setAiResult(
      `${stopped ? '已停止' : '测评完成'}：成功 ${ok}/${list.length}` +
      (failed.length ? `，失败 ${failed.length} 个（${failed.slice(0, 3).join('；')}${failed.length > 3 ? '…' : ''}）` : '')
    );
    if (ok > 0 && !stopped && !failed.length) setTimeout(() => window.location.reload(), 1500);
  }

  async function saveWeights() {
    setBusy(true);
    setErr('');
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dimension_weights: weights }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '保存失败');
      setTimeout(() => window.location.reload(), 500);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '保存失败');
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
                onClick={() => { setTab(t.key); setErr(''); }}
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
        {tab !== 'ai' && tab !== 'dashboard' && tab !== 'reviews' && tab !== 'audit' && (
          <div className="section-head" style={{ marginTop: 0 }}>
            <div>
              <h2>{activeTab.label}</h2>
            </div>
          </div>
        )}

        {err && <div className="notice notice-error">{err}</div>}

        {tab === 'dashboard' && <DashboardPanel db={db} settings={settings} />}

        {tab === 'subjects' && <SubjectManager db={db} embedded />}

        {tab === 'ai' && (
          <div className="card">
            <h3 className="card-title">AI 测评重跑</h3>
            <div style={{ marginBottom: 12 }}>
              <SubjectPicker
                multiple
                subjects={allPickerSubjects}
                value={aiSelected}
                typeLabel="测评对象"
                onChange={(ids) => { setAiSelected(ids); setAiResult(''); }}
              />
            </div>
            {aiResult && <div className="notice notice-success" style={{ marginBottom: 10 }}>{aiResult}</div>}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <button className="btn btn-primary" disabled={aiRunning || !aiSelected.length} onClick={runAiEvaluate}>
                {aiRunning ? 'AI 测评进行中，请稍候…' : `开始 AI 测评（${aiSelected.length} 个）`}
              </button>
              <button
                className="btn"
                disabled={aiRunning || !allPickerSubjects.length}
                onClick={() => setAiSelected(allPickerSubjects.map((s) => s.id))}
              >
                全选全部对象（{allPickerSubjects.length} 个）
              </button>
              {aiRunning && (
                <button className="btn" onClick={() => { aiAbort.current = true; }}>停止</button>
              )}
            </div>
            {aiProgress && <p className="card-desc" style={{ marginTop: 8 }}>{aiProgress}</p>}
          </div>
        )}

        {tab === 'records' && (
          <div className="card">
            <div className="toolbar" style={{ marginBottom: 14 }}>
              <div className="toolbar-left">
                <div style={{ width: 170 }}>
                  <OptionPicker
                    options={trackOptions}
                    label="赛道分类"
                    value={recType}
                    onChange={(id) => { setRecType(id as SubjectType); setRecPage(1); }}
                  />
                </div>
                <div style={{ width: 170 }}>
                  <OptionPicker
                    options={sourceFilterOptions}
                    label="数据来源"
                    value={recSource}
                    onChange={(id) => { setRecSource(id as 'all' | 'ai_auto' | 'human' | 'public'); setRecPage(1); }}
                  />
                </div>
              </div>
              <span className="picker-count">
                共 {filteredJudgments.length} 条 · 按总分降序 · 每页 {RECORDS_PAGE_SIZE} 条 · 第 {recSafePage} / {recTotalPages} 页
              </span>
            </div>
            <div className="table-wrap">
              <table className="records-table">
                <colgroup>
                  <col style={{ width: 155 }} />
                  <col style={{ width: 150 }} />
                  <col style={{ width: 180 }} />
                  <col style={{ width: 88 }} />
                  <col style={{ width: 120 }} />
                  <col style={{ width: 72 }} />
                  <col style={{ width: 220 }} />
                  <col />
                </colgroup>
                <thead>
                  <tr><th>时间</th><th>对象</th><th>题目</th><th>来源</th><th>判分者</th><th>总分</th><th>维度分</th><th>理由</th></tr>
                </thead>
                <tbody>
                  {recPaged.map((j) => {
                    const s = subjectById.get(j.subject_id);
                    const item = itemById.get(j.dataset_item_id);
                    return (
                      <tr key={j.id}>
                        <td className="rec-time" title={j.created_at}>{j.created_at.slice(0, 19)}</td>
                        <td>
                          {s ? (
                            <>
                              <a href={`/subject/${s.id}`} className="subject-name rec-ellipsis" title={s.name}>{s.name}</a>
                              <span className="rec-sub-vendor rec-ellipsis" title={s.vendor}>{s.vendor}</span>
                            </>
                          ) : <b>未知对象</b>}
                        </td>
                        <td><span className="rec-ellipsis" style={{ fontSize: 12 }} title={item?.title || ''}>{item?.title || '-'}</span></td>
                        <td><SourceBadge source={j.source_type} /></td>
                        <td><span className="rec-ellipsis" style={{ fontSize: 12 }} title={j.judge_name}>{j.judge_name}</span></td>
                        <td><b className="rec-total">{j.total_score.toFixed(1)}</b></td>
                        <td className="rec-dims">
                          {j.scores.length ? (
                            <div className="rec-dim-grid">
                              {j.scores.map((sc) => (
                                <span key={sc.dimension} className="rec-dim-item">
                                  <em>{DIMENSION_LABELS[sc.dimension] || sc.dimension}</em>
                                  <b>{sc.score}</b>
                                </span>
                              ))}
                            </div>
                          ) : <span style={{ color: 'var(--faint)' }}>—</span>}
                        </td>
                        <td className="rec-detail">
                          {j.rationale ? <div className="rec-rationale" title={j.rationale}>{j.rationale}</div> : <span style={{ color: 'var(--faint)' }}>—</span>}
                        </td>
                      </tr>
                    );
                  })}
                  {!filteredJudgments.length && <tr><td colSpan={8} style={{ textAlign: 'center', color: 'var(--muted)', padding: 28 }}>暂无判分记录</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="board-pager" style={{ justifyContent: 'center' }}>
              {recTotalPages > 1 && (
                <div className="picker-pager">
                  <button type="button" className="pager-btn" disabled={recSafePage <= 1} onClick={() => setRecPage(recSafePage - 1)}>
                    上一页
                  </button>
                  {recPageNumbers.map((p, i) => {
                    const prev = recPageNumbers[i - 1];
                    const gap = prev && p - prev > 1;
                    return (
                      <span key={p} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        {gap && <span className="pager-gap">…</span>}
                        <button
                          type="button"
                          className={`pager-num ${p === recSafePage ? 'active' : ''}`}
                          onClick={() => setRecPage(p)}
                        >
                          {p}
                        </button>
                      </span>
                    );
                  })}
                  <button type="button" className="pager-btn" disabled={recSafePage >= recTotalPages} onClick={() => setRecPage(recSafePage + 1)}>
                    下一页
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'reviews' && <ReviewsPanel db={db} />}

        {tab === 'audit' && <AuditPanel db={db} />}

        {tab === 'config' && (
          <div>
            {(['llm', 'agent', 'tool'] as SubjectType[]).map((type) => {
              const dims = DIMENSIONS_BY_TYPE[type];
              const sum = dims.reduce((a, d) => a + (weights[type]?.[d.key] ?? 0), 0);
              return (
                <div className="card" key={type} style={{ marginTop: 14 }}>
                  <h3 className="card-title">{TYPE_LABELS[type]}赛道权重</h3>
                  <p className="card-desc">当前合计 {Math.round(sum * 1000) / 10}%</p>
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
      </section>
    </div>
  );
}

/* ============================= Dashboard 面板 ============================= */

function DashboardPanel({ db, settings }: { db: EvalDatabase; settings: AppSettings }) {
  const types: SubjectType[] = ['llm', 'agent', 'tool'];
  const aiCount = db.judgments.filter((j) => j.source_type === 'ai_auto').length;
  const humanCount = db.judgments.filter((j) => j.source_type === 'human').length;
  const publicCount = db.judgments.filter((j) => j.source_type === 'public').length;
  const feedbackCount = (db.feedbacks || []).length;
  const pendingFeedbacks = (db.feedbacks || []).filter((f) => !(f as any).status || (f as any).status === 'pending').length;

  const top5 = useMemo(() => {
    const out: Array<{ subject: EvalDatabase['subjects'][number]; score: number; type: SubjectType }> = [];
    for (const t of types) {
      const rows = computeLeaderboard(db, t, 'ai_auto', { metric: METRIC_OVERALL, weights: settings.dimension_weights?.[t] });
      const subjectsById = new Map(db.subjects.map((s) => [s.id, s]));
      for (const r of rows.slice(0, 5)) {
        const s = subjectsById.get(r.subject_id);
        if (s) out.push({ subject: s, score: r.total_score, type: t });
      }
    }
    return out;
  }, [db, settings]);

  const byCategory = useMemo(() => {
    const map: Record<SubjectType, number> = { llm: 0, agent: 0, tool: 0 };
    for (const s of db.subjects) map[s.type] = (map[s.type] || 0) + 1;
    return map;
  }, [db.subjects]);

  const dimAvg = useMemo(() => {
    const out: Record<string, number> = {};
    for (const t of types) {
      const rows = computeLeaderboard(db, t, 'ai_auto', { metric: METRIC_OVERALL, weights: settings.dimension_weights?.[t] });
      for (const d of DIMENSIONS_BY_TYPE[t]) {
        const vals = rows.map((r) => r.dimensions[d.key]).filter((v): v is number => v != null);
        if (vals.length) out[`${t}.${d.key}`] = vals.reduce((a, b) => a + b, 0) / vals.length;
      }
    }
    return out;
  }, [db, settings]);

  const pendingReviews = useMemo(() => {
    return (db.feedbacks || []).filter((f) => !(f as any).status || (f as any).status === 'pending');
  }, [db.feedbacks]);

  return (
    <>
      {/* KPI */}
      <div className="stat-grid" style={{ marginBottom: 16 }}>
        <div className="stat"><b>{db.subjects.filter((s) => s.status === 'published' || !s.status).length}</b><span>已上架对象</span></div>
        <div className="stat"><b>{db.dataset_items.length}</b><span>题库题目</span></div>
        <div className="stat"><b>{db.judgments.length}</b><span>判分记录</span></div>
        <div className="stat" style={{ color: pendingFeedbacks > 0 ? 'var(--orange)' : undefined }}>
          <b>{pendingFeedbacks}</b><span>待审反馈</span>
        </div>
      </div>

      <div className="grid-2" style={{ alignItems: 'start' }}>
        {/* Top5 */}
        <div className="card">
          <h3 className="card-title">综合榜 Top 5</h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th style={{ width: 30 }}>#</th><th>对象</th><th>赛道</th><th style={{ width: 70 }}>综合分</th></tr></thead>
              <tbody>
                {top5.map((r, i) => (
                  <tr key={r.subject.id}>
                    <td><span className={`rank ${i === 0 ? 'r1' : i === 1 ? 'r2' : i === 2 ? 'r3' : ''}`}>{i + 1}</span></td>
                    <td>
                      <a href={`/subject/${r.subject.id}`} className="subject-name">{r.subject.name}</a>
                    </td>
                    <td style={{ fontSize: 12 }}>{TYPE_LABELS[r.type]}</td>
                    <td><b>{r.score.toFixed(1)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* 品类分布 + 数据来源 */}
        <div style={{ display: 'grid', gap: 16 }}>
          <div className="card">
            <h3 className="card-title">品类分布</h3>
            {types.map((t) => {
              const total = db.subjects.length || 1;
              const pct = (byCategory[t] / total) * 100;
              return (
                <div key={t} style={{ marginBottom: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                    <span style={{ color: 'var(--muted)' }}>{TYPE_LABELS[t]}</span>
                    <b>{byCategory[t]}</b>
                  </div>
                  <div style={{ height: 6, borderRadius: 3, background: 'var(--line-soft)', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${pct}%`, borderRadius: 3, background: 'var(--accent)' }} />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="card">
            <h3 className="card-title">数据来源构成</h3>
            <div className="table-wrap">
              <table>
                <thead><tr><th>来源</th><th>记录数</th><th>占比</th></tr></thead>
                <tbody>
                  <tr><td>AI 测评</td><td><b>{aiCount}</b></td><td>{db.judgments.length ? `${Math.round(aiCount / db.judgments.length * 100)}%` : '0%'}</td></tr>
                  <tr><td>开发者测评</td><td><b>{humanCount}</b></td><td>{db.judgments.length ? `${Math.round(humanCount / db.judgments.length * 100)}%` : '0%'}</td></tr>
                  <tr><td>公开榜单</td><td><b>{publicCount}</b></td><td>{db.judgments.length ? `${Math.round(publicCount / db.judgments.length * 100)}%` : '0%'}</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* 维度均值 */}
      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-title">各赛道维度均值</h3>
        <div className="grid-3">
          {types.map((t) => (
            <div key={t}>
              <h4 style={{ margin: '0 0 8px', fontSize: 13, color: 'var(--accent)' }}>{TYPE_LABELS[t]}</h4>
              {DIMENSIONS_BY_TYPE[t].map((d) => {
                const val = dimAvg[`${t}.${d.key}`];
                const pct = val != null ? Math.min(100, val) : 0;
                return (
                  <div key={d.key} style={{ marginBottom: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 2 }}>
                      <span style={{ color: 'var(--muted)' }}>{DIMENSION_LABELS[d.key] || d.key}</span>
                      <b>{val?.toFixed(1) ?? '—'}</b>
                    </div>
                    <div style={{ height: 4, borderRadius: 2, background: 'var(--line-soft)', overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${pct}%`, borderRadius: 2, background: 'var(--blue)' }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* 运营待办 */}
      <div className="card" style={{ marginTop: 16 }}>
        <h3 className="card-title">运营待办</h3>
        <div className="grid-3" style={{ marginTop: 12 }}>
          <div style={{ padding: 14, borderRadius: 10, border: '1px solid var(--line-soft)', background: 'var(--surface-soft)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>待审反馈</span>
              <b style={{ fontSize: 18 }}>{pendingFeedbacks}</b>
            </div>
            <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>用户反馈需审核后才在前台展示</p>
          </div>
          <div style={{ padding: 14, borderRadius: 10, border: '1px solid var(--line-soft)', background: 'var(--surface-soft)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>收录对象</span>
              <b style={{ fontSize: 18 }}>{db.subjects.length}</b>
            </div>
            <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>大模型 / Agent / 开源工具</p>
          </div>
          <div style={{ padding: 14, borderRadius: 10, border: '1px solid var(--line-soft)', background: 'var(--surface-soft)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>判分记录</span>
              <b style={{ fontSize: 18 }}>{db.judgments.length}</b>
            </div>
            <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>AI 测评 + 开发者测评 + 公开榜单</p>
          </div>
        </div>
      </div>
    </>
  );
}

/* ============================= 审计日志面板 ============================= */

function AuditPanel({ db }: { db: EvalDatabase }) {
  const logs = useMemo(() => {
    return [...(db.audit_logs || [])].sort((a, b) => a.created_at < b.created_at ? 1 : -1).slice(0, 200);
  }, [db.audit_logs]);

  return (
    <>
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <h2>操作审计</h2>
        </div>
      </div>

      {!logs.length ? (
        <div className="card" style={{ textAlign: 'center', color: 'var(--muted)', padding: 40 }}>
          暂无操作记录。调整配置、编辑对象或审核反馈后会在此留痕。
        </div>
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 150 }}>时间</th>
                  <th style={{ width: 100 }}>操作人</th>
                  <th style={{ width: 120 }}>动作</th>
                  <th style={{ width: 160 }}>对象</th>
                  <th>详情</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td className="rec-time" style={{ fontSize: 12 }}>{log.created_at.slice(0, 19)}</td>
                    <td style={{ fontSize: 12 }}>{log.actor}</td>
                    <td><span className="pill pill-gray">{log.action}</span></td>
                    <td style={{ fontSize: 12, fontWeight: 550 }}>{log.target || '—'}</td>
                    <td style={{ fontSize: 12, color: 'var(--muted)' }}>{log.detail || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {logs.length >= 200 && (
            <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--muted)', padding: 12 }}>
              仅显示最近 200 条，共 {db.audit_logs?.length || 0} 条
            </div>
          )}
        </div>
      )}
    </>
  );
}

/* ============================= 反馈审核面板 ============================= */

function ReviewsPanel({ db }: { db: EvalDatabase }) {
  const [filter, setFilter] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const [busy, setBusy] = useState(false);

  const allFeedbacks = db.feedbacks || [];
  const counts = {
    pending: allFeedbacks.filter((f) => !f.status || f.status === 'pending').length,
    approved: allFeedbacks.filter((f) => f.status === 'approved').length,
    rejected: allFeedbacks.filter((f) => f.status === 'rejected').length,
  };
  const shown = allFeedbacks.filter((f) => {
    const st = f.status || 'pending';
    return st === filter;
  }).sort((a, b) => a.created_at < b.created_at ? 1 : -1);

  const subjectsById = useMemo(() => new Map(db.subjects.map((s) => [s.id, s])), [db.subjects]);

  async function setStatus(feedbackId: string, status: 'approved' | 'rejected', subjectName: string) {
    setBusy(true);
    try {
      await fetch(`/api/feedbacks/${feedbackId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      setTimeout(() => window.location.reload(), 300);
    } catch {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <h2>反馈审核</h2>
        </div>
      </div>

      <div className="segment" role="group" aria-label="审核状态" style={{ marginBottom: 16 }}>
        <button className={filter === 'pending' ? 'active' : ''} onClick={() => setFilter('pending')}>
          待审核 {counts.pending}
        </button>
        <button className={filter === 'approved' ? 'active' : ''} onClick={() => setFilter('approved')}>
          已通过 {counts.approved}
        </button>
        <button className={filter === 'rejected' ? 'active' : ''} onClick={() => setFilter('rejected')}>
          已驳回 {counts.rejected}
        </button>
      </div>

      {!shown.length ? (
        <div className="card" style={{ textAlign: 'center', color: 'var(--muted)', padding: 40 }}>
          {filter === 'pending' ? '没有待审核的反馈' : filter === 'approved' ? '还没有通过的反馈' : '没有被驳回的反馈'}
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {shown.map((f) => {
            const subject = subjectsById.get(f.subject_id);
            return (
              <div className="card" key={f.id} style={{ padding: '14px 16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <b style={{ fontSize: 13 }}>{f.nickname}</b>
                    <span className="pill pill-gray">{subject?.name || f.subject_id}</span>
                  </div>
                  <span style={{ fontSize: 12, color: 'var(--muted)' }}>{f.created_at.slice(0, 16)}</span>
                </div>
                {f.pros && (
                  <div style={{ marginBottom: 6 }}>
                    <span className="pill pill-teal" style={{ marginRight: 6 }}>优点</span>
                    <span style={{ fontSize: 13, color: 'var(--ink-2)' }}>{f.pros}</span>
                  </div>
                )}
                {f.cons && (
                  <div style={{ marginBottom: 8 }}>
                    <span className="pill pill-gray" style={{ marginRight: 6, background: '#fef2f2', color: '#dc2626' }}>缺点</span>
                    <span style={{ fontSize: 13, color: 'var(--ink-2)' }}>{f.cons}</span>
                  </div>
                )}
                {filter === 'pending' && (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => setStatus(f.id, 'approved', subject?.name || '')}>
                      通过
                    </button>
                    <button className="btn btn-sm" disabled={busy} onClick={() => setStatus(f.id, 'rejected', subject?.name || '')}>
                      驳回
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
