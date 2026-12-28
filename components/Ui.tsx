import { DIMENSION_LABELS, SOURCE_LABELS, type SourceType, type Subject } from '@/lib/types';

export function SubjectLogo({ subject, size = 34 }: { subject: Subject; size?: number }) {
  return (
    <span className="logo" style={{ background: subject.accent, width: size, height: size, fontSize: size > 40 ? 20 : 12 }}>
      {subject.logo_text}
    </span>
  );
}

export function SourceBadge({ source }: { source: SourceType | 'all' }) {
  const cls = source === 'ai_auto' ? 'pill-blue' : source === 'human' ? 'pill-teal' : source === 'hybrid' ? 'pill-purple' : source === 'public' ? 'pill-green' : 'pill-gray';
  return <span className={`pill ${cls}`}>{SOURCE_LABELS[source]}</span>;
}

export function DimensionBars({ dimensions, color = 'var(--blue)' }: { dimensions: Record<string, number>; color?: string }) {
  return (
    <div>
      {Object.entries(dimensions).map(([key, val]) => (
        <div className="dim-row" key={key}>
          <span>{DIMENSION_LABELS[key] || key}</span>
          <span className="bar"><i style={{ width: `${Math.max(0, Math.min(100, val))}%`, background: color }} /></span>
          <b>{val.toFixed(1)}</b>
        </div>
      ))}
    </div>
  );
}
