import type { Judgment } from './types';

export type ToolRepoMeta = {
  stars: number | null;
  forks: number | null;
  issues: number | null;
  language: string;
  license: string;
  pushedAt: string;
};

export function getToolRepoMeta(description: string, publicJudgments: Judgment[]): ToolRepoMeta {
  const text = [description, ...publicJudgments.map((j) => j.rationale)].join(' ');
  const num = (patterns: RegExp[]) => {
    for (const re of patterns) {
      const m = text.match(re);
      if (m) return Number(m[1].replace(/,/g, ''));
    }
    return null;
  };
  return {
    stars: num([/([\d,]+)\s*Stars?/i, /累计\s*([\d,]+)\s*Star/i]),
    forks: num([/([\d,]+)\s*Forks?/i, /累计\s*([\d,]+)\s*Star[^\n]*?、([\d,]+)\s*Fork/i]) ?? num([/Star[^\n]*?、([\d,]+)\s*Fork/i]),
    issues: num([/([\d,]+)\s*个未关闭\s*Issue/i, /Open Issues\s*([\d,]+)/i, /当前\s*([\d,]+)\s*个未关闭/i]),
    language: text.match(/主语言\s*([^，。；\n]+)/)?.[1]?.trim() || '',
    license: text.match(/([A-Za-z0-9.-]+)\s*许可/)?.[1]?.trim() || text.match(/许可\s*([A-Za-z0-9.-]+)/)?.[1]?.trim() || '',
    pushedAt: text.match(/最近(?:一次)?提交(?:为)?\s*(\d{4}-\d{2}-\d{2})/)?.[1] || '',
  };
}

export function formatCount(n: number | null): string {
  if (n === null) return '—';
  return n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 1 : 2)} 万` : n.toLocaleString('zh-CN');
}
