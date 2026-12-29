import { NextResponse } from 'next/server';
import { computeLeaderboard } from '@/lib/analytics';
import { requireUser } from '@/lib/auth';
import { generateReportAnalysis } from '@/lib/engine';
import { getSettings, loadDatabase } from '@/lib/repo';
import {
  DIMENSION_LABELS,
  DIMENSIONS_BY_TYPE,
  METRIC_OVERALL,
  SOURCE_LABELS,
  TYPE_LABELS,
  type SubjectType,
} from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** 后台分析报告：汇总当前榜单统计事实，由裁判模型生成文字解读 */
export async function POST() {
  const auth = await requireUser(['admin']);
  if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const [db, settings] = await Promise.all([loadDatabase(), getSettings()]);
    const subjectsById = new Map(db.subjects.map((s) => [s.id, s]));
    const types: SubjectType[] = ['llm', 'agent', 'tool'];
    const sourceCounts = (['ai_auto', 'human', 'hybrid', 'public'] as const)
      .map((src) => ({ 来源: SOURCE_LABELS[src], 数量: db.judgments.filter((j) => j.source_type === src).length }))
      .filter((x) => x.数量 > 0);

    const trackFacts: Record<string, unknown> = {};
    for (const type of types) {
      const weights = settings.dimension_weights[type];
      const overall = computeLeaderboard(db, type, 'all', { metric: METRIC_OVERALL, weights });
      const week = computeLeaderboard(db, type, 'all', { period: '7d', metric: METRIC_OVERALL, weights });
      const dimRows = overall.filter((r) => Object.keys(r.dimensions).length > 0);
      const dimAvg = DIMENSIONS_BY_TYPE[type]
        .map((d) => {
          const vals = dimRows.map((r) => r.dimensions[d.key]).filter((v): v is number => v !== undefined);
          return vals.length
            ? { 维度: DIMENSION_LABELS[d.key] || d.key, 均值: Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)) }
            : null;
        })
        .filter((x): x is { 维度: string; 均值: number } => x !== null);
      const movers = week
        .filter((r) => r.rank_delta !== 0)
        .sort((a, b) => Math.abs(b.rank_delta) - Math.abs(a.rank_delta))
        .slice(0, 5)
        .map((r) => ({ 名称: subjectsById.get(r.subject_id)?.name || r.subject_id, 名次变化: r.rank_delta }));

      trackFacts[TYPE_LABELS[type]] = {
        对象数: db.subjects.filter((s) => s.type === type).length,
        判分数: db.judgments.filter((j) => subjectsById.get(j.subject_id)?.type === type).length,
        综合榜Top5: overall.slice(0, 5).map((r, i) => ({
          名次: i + 1,
          名称: subjectsById.get(r.subject_id)?.name || r.subject_id,
          综合分: r.total_score,
          样本数: r.sample_count,
        })),
        维度均值: dimAvg,
        近7天名次变化: movers,
      };
    }

    const facts = {
      总体: {
        收录对象: db.subjects.length,
        已有测评对象: new Set(db.judgments.map((j) => j.subject_id)).size,
        题库题目: db.dataset_items.length,
        判分记录: db.judgments.length,
      },
      判分来源构成: sourceCounts,
      各赛道: trackFacts,
    };

    const result = await generateReportAnalysis(facts);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
