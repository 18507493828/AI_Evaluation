'use client';

import { useMemo, useRef, useState } from 'react';
import { computeLeaderboard } from '@/lib/analytics';
import { DIMENSION_LABELS, DIMENSIONS_BY_TYPE, METRIC_OVERALL, SOURCE_LABELS, TYPE_LABELS, type AppSettings, type EvalDatabase, type SubjectType } from '@/lib/types';
import { OptionPicker, SubjectPicker, type PickerOption, type PickerSubject } from './SubjectPickerModal';
import { SourceBadge } from './Ui';
import { SubjectManager } from './SubjectManager';

type Tab = 'subjects' | 'ai' | 'config' | 'records';

const RECORDS_PAGE_SIZE = 50;

const ADMIN_TABS: Array<{
  key: Tab;
  label: string;
  icon: string;
  menuDesc: string;
  desc?: string;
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
    key: 'config',
    label: '榜单配置',
    icon: '权',
    menuDesc: '维度权重',
    desc: '调整各赛道维度权重，保存后全站榜单即时按新口径重算',
    count: () => 3,
    unit: '个赛道',
  },
];

export function AdminBoard({ db, settings }: { db: EvalDatabase; settings: AppSettings }) {
  const [tab, setTab] = useState<Tab>('subjects');
  const [msg, setMsg] = useState('');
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
        {tab !== 'ai' && (
          <div className="section-head" style={{ marginTop: 0 }}>
            <div>
              <h2>{activeTab.label}</h2>
              {activeTab.desc && <p>{activeTab.desc}</p>}
            </div>
          </div>
        )}

        {msg && <div className="notice notice-success">{msg}</div>}
        {err && <div className="notice notice-error">{err}</div>}

        {tab === 'subjects' && <SubjectManager db={db} embedded />}

        {tab === 'ai' && (
          <div className="card">
            <h3 className="card-title">AI 测评重跑</h3>
            <p className="card-desc">
              调用裁判模型对所选对象逐题重新评分，覆盖原有 AI 测评结果，完成后榜单即时刷新。
            </p>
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
            {aiRunning && <p className="card-desc" style={{ marginTop: 8 }}>逐题调用模型中，题目较多时需要一些时间，请勿重复点击。</p>}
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
      </section>
    </div>
  );
}
