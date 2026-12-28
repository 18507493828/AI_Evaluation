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

/** LLM-as-a-Judge：配置 OpenAI 兼容裁判接口后启用；未配置时明确报错，不伪造分数 */
export async function llmJudgeGrader(input: GradeInput): Promise<GradeOutput> {
  const base = process.env.JUDGE_API_BASE;
  const key = process.env.JUDGE_API_KEY;
  const model = process.env.JUDGE_MODEL;
  if (!base || !key || !model) {
    throw new Error('未配置裁判模型（JUDGE_API_BASE / JUDGE_API_KEY / JUDGE_MODEL）');
  }

  const dims = DIMENSIONS_BY_TYPE[input.type];
  const rubric = dims.map((d) => `${d.key}(${d.weight})`).join(', ');
  const resp = await fetch(`${base.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: `你是严谨的 AI 测评裁判。按给定维度打分（0-100），只输出 JSON：{"scores":{"维度名":分数},"rationale":"简短理由"}。维度与权重：${rubric}。不要虚构证据。`,
        },
        {
          role: 'user',
          content: `题目：${input.prompt}\n参考要点：${input.referenceAnswer}\n评分说明：${input.rubricNotes || ''}\n被测输出：${input.outputText}`,
        },
      ],
    }),
  });
  if (!resp.ok) throw new Error(`裁判模型请求失败：HTTP ${resp.status}`);
  const data = await resp.json();
  const parsed = JSON.parse(data.choices?.[0]?.message?.content || '{}');
  return {
    sourceType: 'ai_auto',
    judgeName: `LLM 裁判 · ${model}`,
    scores: dims.map((d) => ({
      dimension: d.key,
      score: Number(parsed.scores?.[d.key] ?? 0),
      weight: d.weight,
    })),
    rationale: String(parsed.rationale || '裁判未给出理由'),
  };
}
