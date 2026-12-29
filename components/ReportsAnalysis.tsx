'use client';

import { useState } from 'react';

interface AnalysisData {
  model: string;
  summary: string;
  tracks: Record<string, string>;
  sources: Array<{ title: string; url: string }>;
  generated_at: string;
}

export function ReportsAnalysis({ canAnalyze }: { canAnalyze: boolean }) {
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<AnalysisData | null>(null);
  const [err, setErr] = useState('');

  async function generate() {
    setBusy(true);
    setErr('');
    try {
      const res = await fetch('/api/reports/analyze', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '生成失败');
      setData({ model: json.model, summary: json.summary, tracks: json.tracks || {}, sources: json.sources || [], generated_at: json.generated_at });
    } catch (e) {
      setErr(e instanceof Error ? e.message : '生成失败');
    } finally {
      setBusy(false);
    }
  }

  if (!canAnalyze) return null;

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <div>
          <h3 className="card-title" style={{ marginBottom: 2 }}>AI 分析结论</h3>
          <p className="card-desc" style={{ margin: 0 }}>基于当前榜单统计与维度数据，由裁判模型生成各赛道解读</p>
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={generate}>
          {busy ? '生成中…' : data ? '重新生成分析' : 'AI 生成分析结论'}
        </button>
      </div>
      {err && <div className="notice notice-error">{err}</div>}
      {data && (
        <>
          <div className="notice notice-info" style={{ marginBottom: 12 }}>
            模型：{data.model} · 生成时间：{data.generated_at}
          </div>
          {data.summary && <p style={{ margin: '0 0 12px', lineHeight: 1.7 }}><b>总体结论：</b>{data.summary}</p>}
          <div className="grid-2" style={{ alignItems: 'start' }}>
            {Object.entries(data.tracks).map(([name, text]) => (
              <div key={name} style={{ border: '1px solid var(--line-soft)', borderRadius: 10, padding: 12 }}>
                <h4 style={{ margin: '0 0 6px', fontSize: 13 }}>{name}</h4>
                <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13, lineHeight: 1.7 }}>{text}</p>
              </div>
            ))}
          </div>
          {data.sources.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <h4 style={{ margin: '0 0 6px', fontSize: 13 }}>参考来源</h4>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {data.sources.map((s, i) => (
                  <a key={`${s.url}-${i}`} href={s.url} target="_blank" rel="noreferrer" className="pill pill-gray" style={{ textDecoration: 'none' }}>
                    {s.title}
                  </a>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
