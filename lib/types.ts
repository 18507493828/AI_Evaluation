export type SubjectType = 'llm' | 'agent' | 'tool';
export type SourceType = 'ai_auto' | 'human' | 'hybrid' | 'public';

export interface Subject {
  id: string;
  type: SubjectType;
  name: string;
  vendor: string;
  version: string;
  tagline: string;
  description: string;
  logo_text: string;
  accent: string;
  tags: string[];
  website: string;
  status: 'published' | 'draft' | 'offline';
  created_at: string;
}

export interface Dataset {
  id: string;
  name: string;
  subject_type: SubjectType;
  version: string;
  description: string;
  created_at: string;
}

export interface DatasetItem {
  id: string;
  dataset_id: string;
  dataset_version: string;
  title: string;
  prompt: string;
  reference_answer: string;
  rubric_notes: string;
  dimensions: string[];
  difficulty: 'easy' | 'medium' | 'hard';
  created_at: string;
}

export interface EvalRun {
  id: string;
  subject_id: string;
  dataset_id: string;
  dataset_version: string;
  rubric_version: string;
  source_type: SourceType;
  status: 'pending' | 'running' | 'completed' | 'failed';
  config_snapshot: Record<string, unknown>;
  note: string;
  created_at: string;
}

export interface RunItem {
  id: string;
  run_id: string;
  dataset_item_id: string;
  subject_id: string;
  output_text: string;
  trace_url: string;
  latency_ms: number;
  prompt_tokens: number;
  completion_tokens: number;
  cost_cny: number;
  error_message: string;
  created_at: string;
}

export interface JudgmentScore {
  dimension: string;
  score: number;
  weight: number;
}

export interface Judgment {
  id: string;
  run_item_id: string;
  subject_id: string;
  dataset_item_id: string;
  source_type: SourceType;
  judge_id: string;
  judge_name: string;
  total_score: number;
  rationale: string;
  evidence_url: string;
  confidence: number | null;
  created_at: string;
  scores: JudgmentScore[];
}

export interface ReviewTask {
  id: string;
  dataset_item_id: string;
  left_run_item_id: string;
  right_run_item_id: string;
  status: 'pending' | 'completed' | 'skipped';
  reviewer: string;
  winner: 'left' | 'right' | 'tie' | null;
  note: string;
  created_at: string;
  updated_at: string;
}

export interface LeaderboardRow {
  subject_id: string;
  source_type: SourceType | 'all';
  total_score: number;
  /** 当前排序指标的得分；null 表示该指标无数据（排在最后） */
  metric_score: number | null;
  /** 相对上一等长窗口的名次变化，正数为上升；周期为「总榜」时恒为 0 */
  rank_delta: number;
  sample_count: number;
  dimensions: Record<string, number>;
  avg_latency_ms: number;
  avg_cost_cny: number;
  confidence: 'high' | 'medium' | 'low';
}

export type PeriodKey = 'all' | '7d' | '30d' | '90d';

export const PERIODS: Array<{ key: PeriodKey; label: string; days: number | null }> = [
  { key: 'all', label: '总榜', days: null },
  { key: '7d', label: '周榜', days: 7 },
  { key: '30d', label: '月榜', days: 30 },
  { key: '90d', label: '季榜', days: 90 },
];

export const METRIC_OVERALL = 'overall';
export const METRIC_SENTIMENT = 'sentiment';
/** 大模型赛道专属指标：编程指数 / 输出价格（写在判分的扩展维度里） */
export const METRIC_CODING_INDEX = 'coding_index';
export const METRIC_PRICE_OUT = 'price_out';

export const METRIC_LABELS: Record<string, string> = {
  [METRIC_OVERALL]: '综合分',
  [METRIC_SENTIMENT]: '口碑差值',
  [METRIC_CODING_INDEX]: '编程指数',
  [METRIC_PRICE_OUT]: '输出价格',
};

export interface LeaderboardOptions {
  period?: PeriodKey;
  /** 'overall' | 维度 key | METRIC_CODING_INDEX | METRIC_PRICE_OUT | METRIC_SENTIMENT */
  metric?: string;
  /** 当前赛道的维度权重覆盖（后台可配置），缺省用 DIMENSIONS_BY_TYPE */
  weights?: Record<string, number>;
}

/** 后台可配置的榜单权重：每个赛道一组维度权重（合计归一化为 1） */
export interface AppSettings {
  dimension_weights: Record<SubjectType, Record<string, number>>;
}

export function defaultSettings(): AppSettings {
  const dimension_weights = {} as AppSettings['dimension_weights'];
  for (const type of ['llm', 'agent', 'tool'] as SubjectType[]) {
    dimension_weights[type] = Object.fromEntries(DIMENSIONS_BY_TYPE[type].map((d) => [d.key, d.weight]));
  }
  return { dimension_weights };
}

export interface AppUser {
  id: string;
  phone: string;
  nickname: string;
  password_hash: string;
  role: 'admin' | 'reviewer';
  created_at: string;
}

export interface AppSession {
  token_hash: string;
  user_id: string;
  expires_at: string;
  created_at: string;
}

export interface AuthUser {
  id: string;
  phone: string;
  nickname: string;
  role: 'admin' | 'reviewer';
}

export interface SubjectFeedback {
  id: string;
  subject_id: string;
  user_id: string;
  nickname: string;
  pros: string;
  cons: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
}

export interface AuditLog {
  id: string;
  actor: string;
  action: string;
  target: string;
  detail: string;
  created_at: string;
}

export interface EvalDatabase {
  subjects: Subject[];
  datasets: Dataset[];
  dataset_items: DatasetItem[];
  runs: EvalRun[];
  run_items: RunItem[];
  judgments: Judgment[];
  review_tasks: ReviewTask[];
  users?: AppUser[];
  sessions?: AppSession[];
  feedbacks?: SubjectFeedback[];
  audit_logs?: AuditLog[];
}

export const DIMENSION_LABELS: Record<string, string> = {
  accuracy: '准确性',
  reasoning: '推理能力',
  coding: '代码能力',
  instruction: '指令遵循',
  chinese: '中文能力',
  safety: '安全合规',
  cost: '性价比',
  ecosystem: '生态与维护',
  completion: '任务完成率',
  efficiency: '步骤效率',
  tool_use: '工具调用',
  robustness: '容错能力',
  coverage: '功能覆盖',
  quality: '输出质量',
  usability: '易用性',
  stability: '稳定性',
  tbench_cost_usd: '评测成本（千美元）',
  tbench_tokens_b: 'Token 消耗（十亿）',
  github_stars_k: 'GitHub Stars（千）',
  github_forks_k: 'GitHub Forks（千）',
  coding_index: '编程指数',
  price_out: '输出价格（$/百万token）',
};

export const TYPE_LABELS: Record<SubjectType, string> = {
  llm: '大模型',
  agent: 'Agent',
  tool: '开源工具',
};

export const SOURCE_LABELS: Record<SourceType | 'all', string> = {
  ai_auto: 'AI 测评',
  human: '开发者测评',
  hybrid: '人机协同',
  public: '公开榜单',
  all: '综合',
};

export const DIMENSIONS_BY_TYPE: Record<SubjectType, Array<{ key: string; weight: number }>> = {
  llm: [
    { key: 'accuracy', weight: 0.28 },
    { key: 'reasoning', weight: 0.22 },
    { key: 'coding', weight: 0.2 },
    { key: 'instruction', weight: 0.17 },
    { key: 'chinese', weight: 0.13 },
  ],
  agent: [
    { key: 'completion', weight: 0.3 },
    { key: 'efficiency', weight: 0.2 },
    { key: 'tool_use', weight: 0.22 },
    { key: 'robustness', weight: 0.16 },
    { key: 'cost', weight: 0.12 },
  ],
  tool: [
    { key: 'coverage', weight: 0.24 },
    { key: 'quality', weight: 0.26 },
    { key: 'usability', weight: 0.2 },
    { key: 'stability', weight: 0.18 },
    { key: 'ecosystem', weight: 0.12 },
  ],
};
