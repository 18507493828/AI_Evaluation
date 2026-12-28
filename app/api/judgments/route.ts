import { NextResponse } from 'next/server';
import { weightedTotalScore } from '@/lib/analytics';
import { requireUser } from '@/lib/auth';
import { createJudgment, loadDatabase, updateJudgment } from '@/lib/repo';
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

    const judgeName = body.judge_name || (sourceType === 'human' ? (auth.user.nickname || '人工评测员') : 'AI 裁判（手工录入）');
    const rationale = body.rationale || '';

    // 同一用户对同一对象同一道题的人工评分：覆盖更新而非累加，防止重复刷分
    if (sourceType === 'human') {
      const judgeId = `u:${auth.user.id}`;
      const db = await loadDatabase();
      const existing = db.judgments.find(
        (j) =>
          j.subject_id === body.subject_id &&
          j.dataset_item_id === body.dataset_item_id &&
          j.source_type === 'human' &&
          j.judge_id === judgeId
      );
      if (existing) {
        await updateJudgment({
          id: existing.id,
          judge_name: judgeName,
          total_score: weightedTotalScore(scores),
          rationale,
          scores,
        });
        return NextResponse.json({ ok: true, updated: true, judgment: { ...existing, judge_name: judgeName, rationale, scores } });
      }
      const judgment = await createJudgment({
        subject_id: body.subject_id,
        dataset_item_id: body.dataset_item_id,
        source_type: sourceType,
        judge_id: judgeId,
        judge_name: judgeName,
        scores,
        rationale,
        output_text: body.output_text || '',
        evidence_url: body.evidence_url || '',
      });
      return NextResponse.json({ ok: true, judgment }, { status: 201 });
    }

    const judgment = await createJudgment({
      subject_id: body.subject_id,
      dataset_item_id: body.dataset_item_id,
      source_type: sourceType,
      judge_name: judgeName,
      scores,
      rationale,
      output_text: body.output_text || '',
      evidence_url: body.evidence_url || '',
    });
    return NextResponse.json({ ok: true, judgment }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
