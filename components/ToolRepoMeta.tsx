import { formatCount, getToolRepoMeta } from '@/lib/tool-repo';
import type { Judgment, Subject } from '@/lib/types';

export function ToolRepoCompact({ subject, judgments }: { subject: Subject; judgments: Judgment[] }) {
  const meta = getToolRepoMeta(subject.description, judgments.filter((j) => j.source_type === 'public'));
  return (
    <span className="tool-repo-compact">
      <span className="tool-repo-intro">{subject.tagline}</span>
      <span className="repo-chip">★ {formatCount(meta.stars)}</span>
      <span className="repo-chip">⑂ {formatCount(meta.forks)}</span>
    </span>
  );
}

export function ToolRepoCard({ subject, judgments }: { subject: Subject; judgments: Judgment[] }) {
  const meta = getToolRepoMeta(subject.description, judgments.filter((j) => j.source_type === 'public'));
  return (
    <section className="card tool-repo-card">
      <div className="tool-repo-heading">
        <div>
          <h3 className="card-title">项目介绍</h3>
          <p className="tool-repo-desc">{subject.description}</p>
        </div>
        {subject.website && <a className="btn" href={subject.website} target="_blank" rel="noreferrer">查看 GitHub 仓库</a>}
      </div>
      <div className="repo-stats">
        <div><span>Stars</span><b>{formatCount(meta.stars)}</b><small>仓库收藏数</small></div>
        <div><span>Forks</span><b>{formatCount(meta.forks)}</b><small>派生仓库数</small></div>
        <div><span>Open Issues</span><b>{formatCount(meta.issues)}</b><small>待处理 issue</small></div>
        <div><span>主语言</span><b>{meta.language || '—'}</b><small>主要开发语言</small></div>
        <div><span>许可证</span><b>{meta.license || '—'}</b><small>开源许可协议</small></div>
        <div><span>最近提交</span><b>{meta.pushedAt || '—'}</b><small>代码更新日期</small></div>
      </div>
    </section>
  );
}
