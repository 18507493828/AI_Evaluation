'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { SubjectLogo } from './Ui';
import { TYPE_LABELS, type EvalDatabase, type SubjectType } from '@/lib/types';

type FormState = {
  name: string;
  vendor: string;
  version: string;
  tagline: string;
  description: string;
  tags: string;
  website: string;
  logo_text: string;
  accent: string;
};

const DEFAULTS: Record<SubjectType, { version: string; accent: string; website: string }> = {
  llm: { version: 'v1', accent: '#2563eb', website: '' },
  agent: { version: '系列', accent: '#7c3aed', website: '' },
  tool: { version: '开源', accent: '#0891b2', website: '' },
};

const PLACEHOLDER: Record<SubjectType, string> = {
  llm: '例如：某某大模型 Pro',
  agent: '例如：某某智能体',
  tool: '例如：某某开源框架',
};

function emptyForm(type: SubjectType): FormState {
  return {
    name: '', vendor: '', version: DEFAULTS[type].version, tagline: '', description: '',
    tags: '', website: '', logo_text: '', accent: DEFAULTS[type].accent,
  };
}

export function SubjectManager({ db, embedded = false }: { db: EvalDatabase; embedded?: boolean }) {
  const router = useRouter();
  const [type, setType] = useState<SubjectType>('llm');
  const [form, setForm] = useState<FormState>(emptyForm('llm'));
  const [keyword, setKeyword] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [enrichSources, setEnrichSources] = useState<Array<{ title: string; url: string }>>([]);

  const counts = useMemo(() => ({
    llm: db.subjects.filter((s) => s.type === 'llm').length,
    agent: db.subjects.filter((s) => s.type === 'agent').length,
    tool: db.subjects.filter((s) => s.type === 'tool').length,
  }), [db.subjects]);

  const list = useMemo(() => db.subjects.filter((s) => {
    if (s.type !== type) return false;
    const q = keyword.trim().toLowerCase();
    return !q || `${s.name}${s.vendor}${s.tags?.join('') || ''}`.toLowerCase().includes(q);
  }), [db.subjects, type, keyword]);

  const set = (key: keyof FormState, value: string) => setForm((prev) => ({ ...prev, [key]: value }));

  function switchType(next: SubjectType) {
    setType(next);
    setForm(emptyForm(next));
    setKeyword('');
    setMsg('');
    setErr('');
    setEnrichSources([]);
  }

  async function enrich() {
    if (!form.name.trim()) {
      setErr('请先填写名称，再让 AI 补全信息');
      return;
    }
    setEnriching(true);
    setMsg('');
    setErr('');
    try {
      const res = await fetch('/api/subjects/enrich', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: form.name.trim(), type }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '信息补全失败');
      setForm((prev) => ({
        ...prev,
        vendor: prev.vendor || data.vendor || '',
        tagline: prev.tagline || data.tagline || '',
        description: prev.description || data.description || '',
        website: prev.website || data.website || '',
        tags: prev.tags || (data.tags || []).join(', '),
        logo_text: prev.logo_text || data.logo_text || '',
      }));
      const sources = Array.isArray(data.sources) ? data.sources : [];
      setEnrichSources(sources);
      setMsg(`AI 已联网检索 ${sources.length} 条公开来源并补全资料，已填入的字段保持不变，请核对后再保存。`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '信息补全失败');
    } finally {
      setEnriching(false);
    }
  }

  async function submit() {
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      const res = await fetch('/api/subjects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          name: form.name,
          vendor: form.vendor,
          version: form.version,
          tagline: form.tagline,
          description: form.description,
          tags: form.tags,
          website: form.website,
          logo_text: form.logo_text,
          accent: form.accent,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '添加失败');
      setMsg(`已添加「${form.name}」到${TYPE_LABELS[type]}赛道，列表即将刷新。`);
      setTimeout(() => window.location.reload(), 700);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '添加失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {!embedded && (
        <div className="section-head" style={{ marginTop: 0 }}>
          <div><h2>后台管理</h2><p>手动维护大模型、Agent 与开源工具，仅管理员可访问</p></div>
        </div>
      )}

      <div className="stat-grid">
        <div className="stat"><b>{counts.llm}</b><span>大模型</span></div>
        <div className="stat"><b>{counts.agent}</b><span>Agent</span></div>
        <div className="stat"><b>{counts.tool}</b><span>开源工具</span></div>
        <div className="stat"><b>{counts.llm + counts.agent + counts.tool}</b><span>对象总数</span></div>
      </div>

      <div className="tabs">
        {(['llm', 'agent', 'tool'] as SubjectType[]).map((t) => (
          <button key={t} className={`tab ${type === t ? 'active' : ''}`} onClick={() => switchType(t)}>
            添加{TYPE_LABELS[t]}
          </button>
        ))}
      </div>

      {msg && <div className="notice notice-success">{msg}</div>}
      {err && <div className="notice notice-error">{err}</div>}

      <div className="card">
        <h3 className="card-title">手动添加{TYPE_LABELS[type]}</h3>
        <div className="form-row">
          <div className="field">
            <label>名称 *</label>
            <div className="input-with-action">
              <input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder={PLACEHOLDER[type]} />
              <button type="button" className={`tab ${enriching ? '' : 'active'}`} disabled={enriching || !form.name.trim()} onClick={enrich}>
                {enriching ? '检索中…' : '自动补齐其它信息'}
              </button>
            </div>
          </div>
          <div className="field"><label>厂商 / 维护方</label><input value={form.vendor} onChange={(e) => set('vendor', e.target.value)} placeholder="例如：某某科技" /></div>
        </div>
        <div className="form-row">
          <div className="field"><label>版本</label><input value={form.version} onChange={(e) => set('version', e.target.value)} /></div>
          <div className="field"><label>{type === 'tool' ? '项目仓库' : '官网'}</label><input value={form.website} onChange={(e) => set('website', e.target.value)} placeholder="https://" /></div>
        </div>
        <div className="form-row">
          <div className="field"><label>一句话定位</label><input value={form.tagline} onChange={(e) => set('tagline', e.target.value)} /></div>
          <div className="field"><label>标签（逗号分隔）</label><input value={form.tags} onChange={(e) => set('tags', e.target.value)} placeholder="中文, 代码, 开源" /></div>
        </div>
        <div className="form-row">
          <div className="field"><label>Logo 文字（留空取名称前两字）</label><input value={form.logo_text} onChange={(e) => set('logo_text', e.target.value)} placeholder="例如：WB" /></div>
          <div className="field"><label>标识色</label><input type="color" value={form.accent} onChange={(e) => set('accent', e.target.value)} style={{ padding: 3, height: 40 }} /></div>
        </div>
        <div className="field"><label>简介</label><textarea value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="简要说明产品定位与能力" /></div>
        {enrichSources.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
            {enrichSources.map((s, i) => (
              <a key={`${s.url}-${i}`} href={s.url} target="_blank" rel="noreferrer" className="pill pill-gray" style={{ textDecoration: 'none' }}>
                {s.title}
              </a>
            ))}
          </div>
        )}
        <button className="btn btn-primary" disabled={busy || !form.name.trim()} onClick={submit}>
          {busy ? '保存中…' : `添加${TYPE_LABELS[type]}`}
        </button>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="toolbar" style={{ marginBottom: 14 }}>
          <div>
            <h3 className="card-title" style={{ marginBottom: 2 }}>{TYPE_LABELS[type]}列表</h3>
            <p className="card-desc" style={{ margin: 0 }}>共 {list.length} 个对象</p>
          </div>
          <input aria-label="搜索对象" className="search-input" placeholder="搜索名称 / 厂商 / 标签" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>名称</th><th>厂商 / 维护方</th><th>版本</th><th>标签</th></tr></thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.id} className="row-link" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) return; router.push(`/subject/${s.id}`); }}>
                  <td>
                    <div className="subject-cell">
                      <SubjectLogo subject={s} />
                      <div>
                        <a href={`/subject/${s.id}`} className="subject-name">{s.name}</a>
                        <span className="subject-vendor">{s.tagline}</span>
                      </div>
                    </div>
                  </td>
                  <td>{s.vendor}</td>
                  <td style={{ color: 'var(--muted)' }}>{s.version}</td>
                  <td>{(s.tags || []).map((t) => <span className="tag" key={t}>{t}</span>)}</td>
                </tr>
              ))}
              {!list.length && <tr><td colSpan={4} style={{ textAlign: 'center', color: 'var(--muted)', padding: 28 }}>暂无符合条件的对象</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
