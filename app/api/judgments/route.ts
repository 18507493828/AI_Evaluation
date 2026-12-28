import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { createJudgment } from '@/lib/repo';
import type { JudgmentScore, SourceType } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const auth = await requireUser();
  if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await req.json();
    if (!body.subject_id || !body.dataset_item_id) {
      return NextResponse.json({ error: '被测对象与题目必填' }, { status: 400 });
    }
    const sourceType: SourceType = ['ai_auto', 'human', 'hybrid', 'public'].includes(body.source_type)
      ? body.source_type
      : 'human';
    const scores: JudgmentScore[] = Array.isArray(body.scores)
      ? body.scores.map((s: { dimension: string; score: number; weight?: number }) => ({
          dimension: String(s.dimension),
          score: Number(s.score),
          weight: Number(s.weight ?? 1),
        }))
      : [];
    if (!scores.length) return NextResponse.json({ error: '至少需要填写一个维度分' }, { status: 400 });
    if (scores.some((s) => !Number.isFinite(s.score) || s.score < 0 || s.score > 100)) {
      return NextResponse.json({ error: '评分需为 0-100 之间的数字' }, { status: 400 });
    }

    const judgment = await createJudgment({
      subject_id: body.subject_id,
      dataset_item_id: body.dataset_item_id,
      source_type: sourceType,
      judge_name: body.judge_name || (sourceType === 'human' ? (auth.user.nickname || '人工评测员') : 'AI 裁判（手工录入）'),
      scores,
      rationale: body.rationale || '',
      output_text: body.output_text || '',
      evidence_url: body.evidence_url || '',
    });
    return NextResponse.json({ ok: true, judgment }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
