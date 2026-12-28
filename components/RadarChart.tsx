import { DIMENSION_LABELS } from '@/lib/types';

interface Series {
  label: string;
  color: string;
  values: Record<string, number>;
}

export function RadarChart({ dimensions, series, size = 340 }: { dimensions: string[]; series: Series[]; size?: number }) {
  const cx = size / 2;
  const cy = size / 2 + 4;
  const radius = size * 0.33;
  const n = dimensions.length || 1;
  const angle = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
  const point = (i: number, ratio: number) => [cx + Math.cos(angle(i)) * radius * ratio, cy + Math.sin(angle(i)) * radius * ratio];
  const poly = (ratio: number) => dimensions.map((_, i) => point(i, ratio).join(',')).join(' ');
  const seriesPoly = (values: Record<string, number>) =>
    dimensions.map((d, i) => point(i, Math.max(0, Math.min(1, (values[d] ?? 0) / 100))).join(',')).join(' ');

  return (
    <svg viewBox={`0 0 ${size} ${size}`} width="100%" style={{ maxWidth: size, display: 'block', margin: '0 auto' }}>
      {[0.25, 0.5, 0.75, 1].map((r) => (
        <polygon key={r} points={poly(r)} fill="none" stroke="#e4e4e2" strokeWidth="1" />
      ))}
      {dimensions.map((d, i) => {
        const [x, y] = point(i, 1);
        const [lx, ly] = point(i, 1.25);
        return (
          <g key={d}>
            <line x1={cx} y1={cy} x2={x} y2={y} stroke="#e4e4e2" strokeWidth="1" />
            <text x={lx} y={ly} textAnchor="middle" dominantBaseline="central" fontSize="11" fill="#71717a" fontWeight="500">
              {DIMENSION_LABELS[d] || d}
            </text>
          </g>
        );
      })}
      {series.map((s) => (
        <g key={s.label}>
          <polygon points={seriesPoly(s.values)} fill={s.color} fillOpacity="0.16" stroke={s.color} strokeWidth="2.2" />
          {dimensions.map((d, i) => {
            const [x, y] = point(i, Math.max(0, Math.min(1, (s.values[d] ?? 0) / 100)));
            return <circle key={d} cx={x} cy={y} r="3.2" fill={s.color} />;
          })}
        </g>
      ))}
    </svg>
  );
}
