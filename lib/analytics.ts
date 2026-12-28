import { DIMENSIONS_BY_TYPE, type EvalDatabase, type LeaderboardRow, type SourceType, type SubjectType } from './types';

export function computeLeaderboard(
  db: EvalDatabase,
  subjectType: SubjectType,
  source: SourceType | 'all'
): LeaderboardRow[] {
  const subjects = db.subjects.filter((s) => s.type === subjectType);
  const weightMap = Object.fromEntries(DIMENSIONS_BY_TYPE[subjectType].map((d) => [d.key, d.weight]));
  return subjects
    .map((subject) => {
      const allForSubject = db.judgments.filter((j) => j.subject_id === subject.id);
      // 有公开权威数据的产品（大模型赛道）榜单以公开数据为准，站内人工维度评分不改变其排名
      const hasPublic = allForSubject.some((j) => j.source_type === 'public');
      const pool = hasPublic ? allForSubject.filter((j) => j.source_type === 'public') : allForSubject;
      const judgments = pool.filter((j) => source === 'all' || j.source_type === source);
      if (!judgments.length) return null;

      const runItemsById = new Map(db.run_items.map((r) => [r.id, r]));
      const dimTotal: Record<string, { sum: number; count: number }> = {};
      for (const j of judgments) {
        for (const s of j.scores) {
          const cur = dimTotal[s.dimension] || { sum: 0, count: 0 };
          cur.sum += s.score;
          cur.count += 1;
          dimTotal[s.dimension] = cur;
        }
      }
      const dimensions: Record<string, number> = {};
      for (const [k, v] of Object.entries(dimTotal)) {
        dimensions[k] = Number((v.sum / v.count).toFixed(1));
      }

      const latencies: number[] = [];
      const costs: number[] = [];
      for (const j of judgments) {
        const ri = runItemsById.get(j.run_item_id);
        if (ri) {
          if (ri.latency_ms > 0) latencies.push(ri.latency_ms);
          costs.push(ri.cost_cny);
        }
      }
      const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

      const sampleCount = judgments.length;
      const confidence = sampleCount >= 12 ? 'high' : sampleCount >= 6 ? 'medium' : 'low';
      const dimEntries = Object.entries(dimensions);
      const weightSum = dimEntries.reduce((a, [k]) => a + (weightMap[k] ?? 0), 0);
      const totalScore = weightSum > 0
        ? Number((dimEntries.reduce((a, [k, v]) => a + v * (weightMap[k] ?? 0), 0) / weightSum).toFixed(2))
        : Number((judgments.reduce((a, j) => a + j.total_score, 0) / sampleCount).toFixed(2));
      return {
        subject_id: subject.id,
        source_type: source,
        total_score: totalScore,
        sample_count: sampleCount,
        dimensions,
        avg_latency_ms: Math.round(avg(latencies)),
        avg_cost_cny: Number(avg(costs).toFixed(4)),
        confidence,
      } satisfies LeaderboardRow;
    })
    .filter((x): x is LeaderboardRow => x !== null)
    .sort((a, b) => b.total_score - a.total_score);
}
