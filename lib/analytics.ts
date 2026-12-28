import {
  DIMENSIONS_BY_TYPE,
  METRIC_CODING_INDEX,
  METRIC_OVERALL,
  METRIC_PRICE_OUT,
  METRIC_SENTIMENT,
  PERIODS,
  type EvalDatabase,
  type Judgment,
  type LeaderboardOptions,
  type LeaderboardRow,
  type SourceType,
  type SubjectType,
} from './types';

const DAY_MS = 24 * 3600 * 1000;
/** 样本量达到该值后，每个维度剔除上下各 5% 的极端值再取均值 */
const TRIM_SAMPLE_THRESHOLD = 20;
const TRIM_RATIO = 0.05;
/** 人工评分向 AI 测评收缩的样本门槛：票数不足时社区意见权重按 n/门槛 打折 */
const HUMAN_BLEND_THRESHOLD = 12;
/** 不参与维度权重汇总的扩展指标维度（大模型赛道的编程指数、输出价格） */
const PSEUDO_DIMENSIONS = new Set([METRIC_CODING_INDEX, METRIC_PRICE_OUT]);

export function weightedTotalScore(scores: Array<{ score: number; weight: number }>): number {
  const weightSum = scores.reduce((a, s) => a + (Number(s.weight) || 0), 0);
  if (weightSum <= 0) {
    return Number((scores.reduce((a, s) => a + s.score, 0) / (scores.length || 1)).toFixed(2));
  }
  return Number((scores.reduce((a, s) => a + s.score * (Number(s.weight) || 0), 0) / weightSum).toFixed(2));
}

function parseTime(value: string): number {
  const t = new Date(String(value).replace(' ', 'T')).getTime();
  return Number.isFinite(t) ? t : 0;
}

/** 去极值均值：样本 ≥20 时剔除上下各 5%，防止少量极端评分拉动榜单 */
function trimmedMean(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  let arr = sorted;
  if (sorted.length >= TRIM_SAMPLE_THRESHOLD) {
    const k = Math.floor(sorted.length * TRIM_RATIO);
    arr = sorted.slice(k, sorted.length - k);
  }
  return Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1));
}

interface SubjectAgg {
  dimensions: Record<string, number>;
  pseudo: Record<string, number>;
  total_score: number;
  sample_count: number;
  avg_latency_ms: number;
  avg_cost_cny: number;
}

/** 判断是否落在时间窗内；公开榜单是快照数据，不参与周期过滤 */
function inWindow(j: Judgment, startMs: number | null, endMs: number | null): boolean {
  if (j.source_type === 'public') return true;
  const t = parseTime(j.created_at);
  if (startMs != null && t < startMs) return false;
  if (endMs != null && t >= endMs) return false;
  return true;
}

function aggregate(
  judgments: Judgment[],
  runItemsById: Map<string, EvalDatabase['run_items'][number]>,
  weightMap: Record<string, number>,
  dimKeys: Set<string>
): SubjectAgg {
  const dimValues = new Map<string, number[]>();
  const pseudoValues = new Map<string, number[]>();
  const latencies: number[] = [];
  const costs: number[] = [];

  for (const j of judgments) {
    for (const s of j.scores) {
      const bucket = PSEUDO_DIMENSIONS.has(s.dimension) ? pseudoValues : dimValues;
      const arr = bucket.get(s.dimension) || [];
      arr.push(s.score);
      bucket.set(s.dimension, arr);
    }
    const ri = runItemsById.get(j.run_item_id);
    if (ri) {
      if (ri.latency_ms > 0) latencies.push(ri.latency_ms);
      if (ri.cost_cny > 0) costs.push(ri.cost_cny);
    }
  }

  const dimensions: Record<string, number> = {};
  const pseudo: Record<string, number> = {};
  for (const [k, vals] of dimValues) {
    if (!dimKeys.has(k)) continue;
    const m = trimmedMean(vals);
    if (m !== null) dimensions[k] = m;
  }
  for (const [k, vals] of pseudoValues) {
    const m = trimmedMean(vals);
    if (m !== null) pseudo[k] = m;
  }

  const dimEntries = Object.entries(dimensions);
  const weightSum = dimEntries.reduce((a, [k]) => a + (weightMap[k] ?? 0), 0);
  const totalScore = weightSum > 0
    ? Number((dimEntries.reduce((a, [k, v]) => a + v * (weightMap[k] ?? 0), 0) / weightSum).toFixed(2))
    : Number((judgments.reduce((a, j) => a + j.total_score, 0) / (judgments.length || 1)).toFixed(2));

  const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
  return {
    dimensions,
    pseudo,
    total_score: totalScore,
    sample_count: judgments.length,
    avg_latency_ms: Math.round(avg(latencies)),
    avg_cost_cny: Number(avg(costs).toFixed(4)),
  };
}

/** 人工评分小样本收缩：向同一时间窗内的 AI 测评分收缩，票数不足时降低刷榜空间 */
function shrinkHumanDims(
  human: Record<string, number>,
  ai: Record<string, number>,
  sampleCount: number,
  dimKeys: string[]
): Record<string, number> {
  const confidence = Math.min(1, sampleCount / HUMAN_BLEND_THRESHOLD);
  const out = { ...human };
  for (const k of dimKeys) {
    const h = human[k];
    const a = ai[k];
    if (h != null && a != null) out[k] = Number((confidence * h + (1 - confidence) * a).toFixed(1));
  }
  return out;
}

function recomputeTotal(dimensions: Record<string, number>, weightMap: Record<string, number>, fallbackJudgments: Judgment[]): number {
  const entries = Object.entries(dimensions);
  const weightSum = entries.reduce((a, [k]) => a + (weightMap[k] ?? 0), 0);
  if (weightSum <= 0) {
    return Number((fallbackJudgments.reduce((a, j) => a + j.total_score, 0) / (fallbackJudgments.length || 1)).toFixed(2));
  }
  return Number((entries.reduce((a, [k, v]) => a + v * (weightMap[k] ?? 0), 0) / weightSum).toFixed(2));
}

function metricValue(
  metric: string,
  agg: SubjectAgg,
  sentiment: number | null
): number | null {
  if (metric === METRIC_SENTIMENT) return sentiment;
  if (metric === METRIC_PRICE_OUT) return agg.pseudo[METRIC_PRICE_OUT] ?? null;
  if (metric === METRIC_CODING_INDEX) return agg.pseudo[METRIC_CODING_INDEX] ?? null;
  if (metric !== METRIC_OVERALL) return agg.dimensions[metric] ?? null;
  return agg.total_score;
}

export function computeLeaderboard(
  db: EvalDatabase,
  subjectType: SubjectType,
  source: SourceType | 'all',
  options: LeaderboardOptions = {}
): LeaderboardRow[] {
  const { period = 'all', metric = METRIC_OVERALL, weights } = options;
  const periodDef = PERIODS.find((p) => p.key === period) || PERIODS[0];
  const days = periodDef.days;
  const now = Date.now();
  const curStart = days ? now - days * DAY_MS : null;
  const prevStart = days ? now - 2 * days * DAY_MS : null;
  const prevEnd = days ? now - days * DAY_MS : null;

  const defaultWeights = Object.fromEntries(DIMENSIONS_BY_TYPE[subjectType].map((d) => [d.key, d.weight]));
  const weightMap = { ...defaultWeights, ...(weights || {}) };
  const dimKeys = new Set(DIMENSIONS_BY_TYPE[subjectType].map((d) => d.key));
  const runItemsById = new Map(db.run_items.map((r) => [r.id, r]));

  const subjects = db.subjects.filter((s) => s.type === subjectType);

  const buildRows = (startMs: number | null, endMs: number | null): Map<string, { agg: SubjectAgg; metric: number | null }> => {
    const out = new Map<string, { agg: SubjectAgg; metric: number | null }>();
    for (const subject of subjects) {
      const allForSubject = db.judgments.filter((j) => j.subject_id === subject.id);
      const hasPublic = allForSubject.some((j) => j.source_type === 'public');
      // 综合分统一按维度加权计算；大模型在「AI 测评」来源下取公开智能指数
      const pool = allForSubject;

      // 口碑榜固定对比「开发者测评 − AI 测评」，展示层沿用人工测评聚合，不随来源筛选变化
      const isSentiment = metric === METRIC_SENTIMENT;
      const windowed = (j: Judgment) => inWindow(j, startMs, endMs);
      const usePublicOnly = subjectType === 'llm' && hasPublic && source === 'ai_auto' && metric === METRIC_OVERALL;
      const judgments = isSentiment
        ? allForSubject.filter((j) => j.source_type === 'human' && windowed(j))
        : usePublicOnly
          ? allForSubject.filter((j) => j.source_type === 'public' && windowed(j))
          : pool.filter((j) => (source === 'all' || j.source_type === source) && windowed(j));

      let sentiment: number | null = null;
      if (isSentiment) {
        const aiAgg = aggregate(allForSubject.filter((j) => j.source_type === 'ai_auto' && windowed(j)), runItemsById, weightMap, dimKeys);
        const huAgg = aggregate(allForSubject.filter((j) => j.source_type === 'human' && windowed(j)), runItemsById, weightMap, dimKeys);
        sentiment = aiAgg.sample_count && huAgg.sample_count
          ? Number((huAgg.total_score - aiAgg.total_score).toFixed(1))
          : null;
      }

      if (!judgments.length) continue;

      let agg = aggregate(judgments, runItemsById, weightMap, dimKeys);

      // 人工来源的小样本收缩：向 AI 测评维度分靠拢
      if (source === 'human' && agg.sample_count > 0 && !hasPublic) {
        const aiPool = allForSubject.filter((j) => j.source_type === 'ai_auto' && windowed(j));
        if (aiPool.length) {
          const aiAgg = aggregate(aiPool, runItemsById, weightMap, dimKeys);
          agg = {
            ...agg,
            dimensions: shrinkHumanDims(agg.dimensions, aiAgg.dimensions, agg.sample_count, [...dimKeys]),
          };
          agg.total_score = recomputeTotal(agg.dimensions, weightMap, judgments);
        }
      }

      const value = metricValue(metric, agg, isSentiment ? sentiment : null);
      out.set(subject.id, { agg, metric: value });
    }
    return out;
  };

  const current = buildRows(curStart, null);
  const isAsc = metric === METRIC_PRICE_OUT;

  const sortRows = (entries: Array<{ subject_id: string; agg: SubjectAgg; metric: number | null }>) =>
    entries.sort((a, b) => {
      const av = a.metric;
      const bv = b.metric;
      if (av === null && bv === null) return b.agg.total_score - a.agg.total_score;
      if (av === null) return 1;
      if (bv === null) return -1;
      const diff = isAsc ? av - bv : bv - av;
      if (diff !== 0) return diff;
      if (b.agg.total_score !== a.agg.total_score) return b.agg.total_score - a.agg.total_score;
      return b.agg.sample_count - a.agg.sample_count;
    });

  const currentEntries = sortRows(
    [...current.entries()].map(([subject_id, v]) => ({ subject_id, agg: v.agg, metric: v.metric }))
  );

  // 上一等长窗口的名次，用于计算升降
  const prevRanks = new Map<string, number>();
  if (days) {
    const prev = buildRows(prevStart, prevEnd);
    const prevEntries = sortRows(
      [...prev.entries()].map(([subject_id, v]) => ({ subject_id, agg: v.agg, metric: v.metric }))
    );
    prevEntries.forEach((e, i) => prevRanks.set(e.subject_id, i + 1));
  }

  const confidenceOf = (n: number) => (n >= 12 ? 'high' : n >= 6 ? 'medium' : 'low') as LeaderboardRow['confidence'];

  return currentEntries.map((e, idx) => ({
    subject_id: e.subject_id,
    source_type: source,
    total_score: e.agg.total_score,
    metric_score: e.metric,
    rank_delta: days ? (prevRanks.get(e.subject_id) ?? idx + 1) - (idx + 1) : 0,
    sample_count: e.agg.sample_count,
    dimensions: e.agg.dimensions,
    avg_latency_ms: e.agg.avg_latency_ms,
    avg_cost_cny: e.agg.avg_cost_cny,
    confidence: confidenceOf(e.agg.sample_count),
  }));
}
