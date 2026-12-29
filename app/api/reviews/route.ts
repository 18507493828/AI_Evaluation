import { NextResponse } from 'next/server';
import { weightedTotalScore } from '@/lib/analytics';
import { requireUser } from '@/lib/auth';
import { createJudgment, createReviewTask, loadDatabase, submitReview, updateJudgment } from '@/lib/repo';
import { DIMENSION_LABELS, DIMENSIONS_BY_TYPE, type EvalDatabase, type JudgmentScore, type ReviewTask } from '@/lib/types';

export const dynamic = 'force-dynamic';

const BLIND_DELTA = 4;

/**
 * 盲测胜负折算为开发者测评分：以该对象在该题最新的 AI 测评维度分为基准，
 * 胜方 +BLIND_DELTA、负方 -BLIND_DELTA（平局不变），写为该用户的 human 判分计入榜单。
 * 同一用户对同一对象同一题只保留最近一次盲测结果（judge_id 含题目 ID，覆盖更新）。
 */
async function applyBlindScores(
  db: EvalDatabase,
  task: ReviewTask,
  winner: 'left' | 'right' | 'tie',
  userId: string,
  reviewer: string
): Promise<void> {
  const itemId = task.dataset_item_id;
  const left = db.run_items.find((r) => r.id === task.left_run_item_id);
  const right = db.run_items.find((r) => r.id === task.right_run_item_id);
  if (!left || !right) return;

  const item = db.dataset_items.find((i) => i.id === itemId);
  const sides: Array<[string, number]> =
    winner === 'left'
      ? [[left.subject_id, BLIND_DELTA], [right.subject_id, -BLIND_DELTA]]
      : winner === 'right'
        ? [[right.subject_id, BLIND_DELTA], [left.subject_id, -BLIND_DELTA]]
        : [[left.subject_id, 0], [right.subject_id, 0]];

  const judgeId = `u:${userId}:blind:${itemId}`;
  const judgeName = `开发者盲测 · ${reviewer || '匿名'}`;
  const verdict = winner === 'tie' ? '双方平局' : winner === 'left' ? '方案 A 更优' : '方案 B 更优';

  for (const [subjectId, delta] of sides) {
    const subject = db.subjects.find((s) => s.id === subjectId);
    if (!subject) continue;

    // 基准分：优先取该对象在该题最新的 AI 测评维度分；缺失时取同赛道题库的测评维度均值；
    // 公开榜单只有综合分（扩展指标 weight=0）时，以该综合分折算为赛道主维度分
    const isMeasured = (j: EvalDatabase['judgments'][number]) => j.source_type === 'ai_auto' || j.source_type === 'public';
    const sameSubject = db.judgments
      .filter((j) => j.subject_id === subjectId && isMeasured(j))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const aiOnItem = sameSubject.find((j) => j.dataset_item_id === itemId);
    let baseScores: JudgmentScore[] | undefined;
    let baseLabel = 'AI 测评分';
    if (aiOnItem?.scores?.some((s) => Number(s.weight) > 0)) {
      baseScores = aiOnItem.scores;
      baseLabel = aiOnItem.source_type === 'public' ? '公开榜单分' : 'AI 测评分';
    } else if (item) {
      const pool = sameSubject.filter((j) => {
        const ji = db.dataset_items.find((i) => i.id === j.dataset_item_id);
        return ji?.dataset_id === item.dataset_id && j.scores.some((s) => Number(s.weight) > 0);
      });
      if (pool.length) {
        const dimMap = new Map<string, { sum: number; w: number }>();
        for (const j of pool) {
          for (const s of j.scores) {
            const cur = dimMap.get(s.dimension) || { sum: 0, w: s.weight };
            cur.sum += s.score;
            dimMap.set(s.dimension, cur);
          }
        }
        baseScores = [...dimMap.entries()].map(([dimension, v]) => ({
          dimension,
          score: v.sum / pool.length,
          weight: v.w,
        }));
      }
    }
    if (!baseScores?.length && sameSubject.length) {
      const mainDim = subject.type === 'agent' ? 'completion' : subject.type === 'tool' ? 'coverage' : 'accuracy';
      baseScores = [{ dimension: mainDim, score: Number(sameSubject[0].total_score), weight: 1 }];
      baseLabel = '公开榜单分';
    }
    if (!baseScores?.length) continue;

    const scores: JudgmentScore[] = baseScores.map((s) => ({
      ...s,
      score: Math.max(0, Math.min(100, Math.round((s.score + delta) * 10) / 10)),
    }));
    const rationale = `盲测对比：${verdict}（任务 ${task.id}），在${baseLabel}基础上${delta > 0 ? '上调' : delta < 0 ? '下调' : '持平'}`;
    const existing = db.judgments.find(
      (j) => j.subject_id === subjectId && j.dataset_item_id === itemId && j.source_type === 'human' && j.judge_id === judgeId
    );
    if (existing) {
      await updateJudgment({
        id: existing.id,
        judge_name: judgeName,
        total_score: weightedTotalScore(scores),
        rationale,
        scores,
      });
    } else {
      await createJudgment({
        subject_id: subjectId,
        dataset_item_id: itemId,
        source_type: 'human',
        judge_id: judgeId,
        judge_name: judgeName,
        scores,
        rationale,
      });
    }
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    if (body.action === 'create') {
      const auth = await requireUser(['admin']);
      if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status });
      const db = await loadDatabase();
      const item = db.dataset_items.find((i) => i.id === body.dataset_item_id);
      const left = db.run_items.find((r) => r.id === body.left_run_item_id);
      const right = db.run_items.find((r) => r.id === body.right_run_item_id);
      if (!item || !left || !right) {
        return NextResponse.json({ error: '题目或作答记录不存在' }, { status: 400 });
      }
      if (left.dataset_item_id !== item.id || right.dataset_item_id !== item.id) {
        return NextResponse.json({ error: '两份作答必须来自同一道题' }, { status: 400 });
      }
      if (left.id === right.id || left.subject_id === right.subject_id) {
        return NextResponse.json({ error: '不能选择同一产品的两份作答' }, { status: 400 });
      }
      await createReviewTask({
        dataset_item_id: body.dataset_item_id,
        left_run_item_id: body.left_run_item_id,
        right_run_item_id: body.right_run_item_id,
      });
      return NextResponse.json({ ok: true }, { status: 201 });
    }

    if (body.action === 'dimension') {
      const auth = await requireUser();
      if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status });
      const subjectId = String(body.subject_id || '');
      const dimension = String(body.dimension || '');
      const score = Number(body.score);
      const note = String(body.note || '').trim();
      if (!subjectId || !dimension) return NextResponse.json({ error: '对象与维度必填' }, { status: 400 });
      if (!Number.isFinite(score) || score < 0 || score > 100) {
        return NextResponse.json({ error: '评分需为 0-100 之间的数字' }, { status: 400 });
      }
      const db = await loadDatabase();
      const subject = db.subjects.find((s) => s.id === subjectId);
      if (!subject) return NextResponse.json({ error: '被测对象不存在' }, { status: 404 });
      const dimDef = DIMENSIONS_BY_TYPE[subject.type].find((d) => d.key === dimension);
      if (!dimDef) return NextResponse.json({ error: '该维度不属于当前赛道' }, { status: 400 });
      const dataset = db.datasets.find((d) => d.subject_type === subject.type);
      const item = dataset ? db.dataset_items.find((i) => i.dataset_id === dataset.id) : undefined;
      if (!item) return NextResponse.json({ error: '该赛道缺少题库题目' }, { status: 400 });

      const judgeId = `u:${auth.user.id}:dim:${dimension}`;
      const judgeName = `开发者测评 · ${auth.user.nickname || '匿名'}`;
      const label = DIMENSION_LABELS[dimension] || dimension;
      const rationale = note || `开发者给「${label}」维度打分 ${score} 分`;
      const scores: JudgmentScore[] = [{ dimension, score, weight: dimDef.weight }];
      const existing = db.judgments.find(
        (j) =>
          j.subject_id === subject.id &&
          j.dataset_item_id === item.id &&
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
        return NextResponse.json({ ok: true, updated: true });
      }
      await createJudgment({
        subject_id: subject.id,
        dataset_item_id: item.id,
        source_type: 'human',
        judge_id: judgeId,
        judge_name: judgeName,
        scores,
        rationale,
      });
      return NextResponse.json({ ok: true, updated: false });
    }

    const auth = await requireUser();
    if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status });
    if (!body.task_id || !['left', 'right', 'tie'].includes(body.winner)) {
      return NextResponse.json({ error: '任务 ID 与判定结果必填' }, { status: 400 });
    }
    const db = await loadDatabase();
    const task = db.review_tasks.find((t) => t.id === body.task_id);
    if (!task) return NextResponse.json({ error: '评测任务不存在' }, { status: 404 });
    if (task.status !== 'pending') {
      return NextResponse.json({ error: '该任务已提交过结果' }, { status: 409 });
    }
    await submitReview({
      task_id: body.task_id,
      winner: body.winner,
      reviewer: auth.user.nickname,
      note: body.note || '',
    });
    // 胜负折算为开发者测评分，计入榜单；失败不阻断盲测提交
    try {
      await applyBlindScores(db, task, body.winner, auth.user.id, auth.user.nickname);
    } catch {
      // 忽略：盲测结果已保存，计分可后续补录
    }
    return NextResponse.json({ ok: true, scored: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
