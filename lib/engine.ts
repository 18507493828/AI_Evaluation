import { DIMENSIONS_BY_TYPE, type JudgmentScore, type SubjectType } from './types';

export interface AdapterCall {
  subjectId: string;
  prompt: string;
  timeoutMs?: number;
}

export interface AdapterResult {
  outputText: string;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  costCny: number;
  traceUrl: string;
  errorMessage: string;
}

/**
 * 适配器层：统一 LLM / Agent / 工具调用协议。
 * 真实接入时按 subjectId 路由到 OpenAI 兼容 API、Agent Webhook 或浏览器自动化执行器。
 */
export interface EvalAdapter {
  call(input: AdapterCall): Promise<AdapterResult>;
}

export class PlaceholderAdapter implements EvalAdapter {
  async call(input: AdapterCall): Promise<AdapterResult> {
    return {
      outputText: '',
      latencyMs: 0,
      promptTokens: 0,
      completionTokens: 0,
      costCny: 0,
      traceUrl: '',
      errorMessage: `适配器未接入真实执行端点（subject=${input.subjectId}）`,
    };
  }
}

export interface GradeInput {
  prompt: string;
  referenceAnswer: string;
  outputText: string;
  type: SubjectType;
  rubricNotes?: string;
}

export interface GradeOutput {
  sourceType: 'ai_auto';
  judgeName: string;
  scores: JudgmentScore[];
  rationale: string;
}

/** 规则判分：可离线运行，确定性校验格式与关键要素 */
export function ruleGrader(input: GradeInput): GradeOutput {
  const dims = DIMENSIONS_BY_TYPE[input.type];
  const hasOutput = input.outputText.trim().length > 0;
  const coverage = input.referenceAnswer
    .split(/[，。；、]/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);
  const hit = coverage.filter((k) => input.outputText.includes(k)).length;
  const base = hasOutput ? 55 + (coverage.length ? (hit / coverage.length) * 35 : 20) : 0;

  return {
    sourceType: 'ai_auto',
    judgeName: '规则判分器 v1',
    scores: dims.map((d, idx) => ({
      dimension: d.key,
      score: Number(Math.max(0, Math.min(100, base + ((idx % 3) - 1) * 3)).toFixed(2)),
      weight: d.weight,
    })),
    rationale: hasOutput
      ? `规则校验：输出非空，参考要点命中 ${hit}/${coverage.length}。`
      : '规则校验：输出为空，未产生可执行判分依据。',
  };
}

interface JudgeConfig {
  base: string;
  key: string;
  model: string;
}

function judgeConfig(): JudgeConfig | null {
  const base = process.env.JUDGE_API_BASE;
  const key = process.env.JUDGE_API_KEY;
  const model = process.env.JUDGE_MODEL;
  if (!base || !key || !model) return null;
  return { base: base.replace(/\/+$/, ''), key, model };
}

function missingJudgeError(): Error {
  return new Error('未配置裁判模型（JUDGE_API_BASE / JUDGE_API_KEY / JUDGE_MODEL）');
}

/** 当前配置的裁判模型名（未配置返回 null），用于判分来源标识 */
export function judgeModelName(): string | null {
  return process.env.JUDGE_MODEL || null;
}

/** OpenAI 兼容 chat/completions 调用，返回 message.content */
async function judgeChat(cfg: JudgeConfig, messages: Array<{ role: string; content: string }>, temperature = 0.2): Promise<string> {
  const resp = await fetch(`${cfg.base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.key}` },
    body: JSON.stringify({ model: cfg.model, temperature, response_format: { type: 'json_object' }, messages }),
  });
  if (!resp.ok) throw new Error(`裁判模型请求失败：HTTP ${resp.status}`);
  const data = await resp.json();
  return String(data.choices?.[0]?.message?.content || '');
}

/** 容错解析模型返回的 JSON（兼容 ```json 代码块与前后缀文本） */
export function parseJsonContent<T>(raw: string): T {
  const cleaned = raw.replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('模型未返回有效 JSON');
  return JSON.parse(cleaned.slice(start, end + 1)) as T;
}

export interface SubjectProfile {
  name: string;
  vendor: string;
  version: string;
  tagline: string;
  description: string;
  type: SubjectType;
}

export interface SubjectEvalItem {
  title: string;
  prompt: string;
  reference_answer: string;
  rubric_notes: string;
  difficulty: string;
}

export interface SubjectEvalResult {
  scores: JudgmentScore[];
  rationale: string;
}

/**
 * AI 初评：让裁判模型基于公开资料对单题给出各维度预估分。
 * 模型具备联网/检索能力时可获得更贴近真实的评测，纯参数记忆时为经验性预估。
 */
export async function aiEvaluateItem(subject: SubjectProfile, item: SubjectEvalItem): Promise<SubjectEvalResult> {
  const cfg = judgeConfig();
  if (!cfg) throw missingJudgeError();
  const dims = DIMENSIONS_BY_TYPE[subject.type];
  const rubric = dims.map((d) => `${d.key}(${Math.round(d.weight * 100)}%)`).join(', ');
  const raw = await judgeChat(cfg, [
    {
      role: 'system',
      content:
        `你是严谨的 AI 产品测评裁判。请基于你对产品「${subject.name}」的了解（可检索公开资料），` +
        `预测它完成下面这道测评题时各维度的表现，打 0-100 分。维度：${rubric}。` +
        `打分要符合榜单口径：头部领先产品单题可到 88-95 分，主流产品 70-85 分，中等 55-70 分，` +
        `明显落后的产品 40-55 分；同一产品各维度分数应有合理差异，不要所有维度都给同一分。` +
        `只输出 JSON：{"scores":{"维度key":分数,...},"rationale":"不超过 80 字的理由，注明依据是公开资料还是经验推测"}。不要输出其他内容。`,
    },
    {
      role: 'user',
      content:
        `产品：${subject.name}（${subject.vendor} ${subject.version}）\n简介：${subject.description || subject.tagline}\n` +
        `题目：${item.title}\n${item.prompt}\n参考要点：${item.reference_answer || '无'}\n评分说明：${item.rubric_notes || '无'}\n难度：${item.difficulty}`,
    },
  ]);
  const parsed = parseJsonContent<{ scores?: Record<string, number>; rationale?: string }>(raw);
  return {
    scores: dims.map((d) => ({
      dimension: d.key,
      score: Math.max(0, Math.min(100, Number(parsed.scores?.[d.key] ?? 0))),
      weight: d.weight,
    })),
    rationale: String(parsed.rationale || 'AI 初评未给出理由'),
  };
}

export interface EnrichResult {
  vendor: string;
  tagline: string;
  description: string;
  website: string;
  tags: string[];
  logo_text: string;
}

/** 新建对象时让模型补全公开资料（厂商、定位、简介、官网、标签） */
export async function enrichSubjectInfo(name: string, type: SubjectType): Promise<EnrichResult> {
  const cfg = judgeConfig();
  if (!cfg) throw missingJudgeError();
  const typeLabel = type === 'llm' ? '大模型' : type === 'agent' ? 'AI Agent' : '开源工具';
  const raw = await judgeChat(cfg, [
    {
      role: 'system',
      content:
        '你是产品信息助手。根据产品名称查询其公开资料（可检索），只输出 JSON：' +
        '{"vendor":"厂商或维护方","tagline":"一句话定位，30字内","description":"简介，100字内","website":"官网或代码仓库 URL","tags":["标签1","标签2","标签3"],"logo_text":"1-2个字符的标识文字"}。' +
        '不确定的字段给空字符串或空数组，不要编造不存在的产品。不要输出其他内容。',
    },
    { role: 'user', content: `产品名称：${name}\n类型：${typeLabel}` },
  ]);
  const p = parseJsonContent<Record<string, unknown>>(raw);
  const str = (v: unknown) => String(v ?? '').trim();
  const tags = Array.isArray(p.tags) ? p.tags.map((t) => str(t)).filter(Boolean).slice(0, 5) : [];
  return {
    vendor: str(p.vendor),
    tagline: str(p.tagline),
    description: str(p.description),
    website: str(p.website),
    tags,
    logo_text: str(p.logo_text).slice(0, 4),
  };
}

/** LLM-as-a-Judge：配置 OpenAI 兼容裁判接口后启用；未配置时明确报错，不伪造分数 */
export async function llmJudgeGrader(input: GradeInput): Promise<GradeOutput> {
  const cfg = judgeConfig();
  if (!cfg) throw missingJudgeError();

  const dims = DIMENSIONS_BY_TYPE[input.type];
  const rubric = dims.map((d) => `${d.key}(${d.weight})`).join(', ');
  const content = await judgeChat(cfg, [
    {
      role: 'system',
      content: `你是严谨的 AI 测评裁判。按给定维度打分（0-100），榜单口径：头部优秀输出 88-95，主流合格 70-85，平庸 55-70，差 40-55。只输出 JSON：{"scores":{"维度名":分数},"rationale":"简短理由"}。维度与权重：${rubric}。不要虚构证据。`,
    },
    {
      role: 'user',
      content: `题目：${input.prompt}\n参考要点：${input.referenceAnswer}\n评分说明：${input.rubricNotes || ''}\n被测输出：${input.outputText}`,
    },
  ], 0);
  const parsed = parseJsonContent<{ scores?: Record<string, number>; rationale?: string }>(content);
  return {
    sourceType: 'ai_auto',
    judgeName: `LLM 裁判 · ${cfg.model}`,
    scores: dims.map((d) => ({
      dimension: d.key,
      score: Number(parsed.scores?.[d.key] ?? 0),
      weight: d.weight,
    })),
    rationale: String(parsed.rationale || '裁判未给出理由'),
  };
}
