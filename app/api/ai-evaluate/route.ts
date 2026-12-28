import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { aiEvaluateItem, judgeModelName } from '@/lib/engine';
import { clearAutoEvalJudgments, createJudgment, loadDatabase } from '@/lib/repo';
import { TYPE_LABELS } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * AI 初评：用裁判模型对某个对象逐题重跑 AI 测评，写入 ai_auto 判分。
 * 大模型赛道以公开指数为准，不支持 AI 重跑。
 */
export async function POST(req: Request) {
  const auth = await requireUser(['admin']);
  if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await req.json();
    const subjectId = String(body.subject_id || '');
    const db = await loadDatabase();
    const subject = db.subjects.find((s) => s.id === subjectId);
    if (!subject) return NextResponse.json({ error: '被测对象不存在' }, { status: 404 });
    if (subject.type === 'llm') {
      return NextResponse.json({ error: '大模型赛道以公开智能指数为准，不支持 AI 重跑' }, { status: 400 });
    }
    const model = judgeModelName();
    if (!model) {
      return NextResponse.json({ error: '未配置裁判模型（JUDGE_API_BASE / JUDGE_API_KEY / JUDGE_MODEL）' }, { status: 400 });
    }

    const dataset = db.datasets.find((d) => d.subject_type === subject.type);
    const items = db.dataset_items.filter((i) => i.dataset_id === dataset?.id);
    if (!items.length) return NextResponse.json({ error: '该赛道暂无题目' }, { status: 400 });

    const profile = {
      name: subject.name,
      vendor: subject.vendor,
      version: subject.version,
      tagline: subject.tagline,
      description: subject.description,
      type: subject.type,
    };
    const judgeName = `AI 测评 · ${model}`;
    const judgeId = `ai-eval:${model}`;

    // 以最新一次 AI 测评为准：先清除该对象历史 AI 重跑判分，再逐题写入新结果
    await clearAutoEvalJudgments(subject.id);

    let done = 0;
    const failures: string[] = [];
    for (const item of items) {
      try {
        const result = await aiEvaluateItem(profile, item);
        await createJudgment({
          subject_id: subject.id,
          dataset_item_id: item.id,
          source_type: 'ai_auto',
          judge_id: judgeId,
          judge_name: judgeName,
          scores: result.scores,
          rationale: result.rationale,
        });
        done += 1;
      } catch (e) {
        failures.push(`${item.title}：${e instanceof Error ? e.message : String(e)}`);
      }
    }

    return NextResponse.json({
      ok: true,
      evaluated: done,
      total: items.length,
      failures,
      message: `「${subject.name}」完成 ${done}/${items.length} 题 AI 测评${failures.length ? `，${failures.length} 题失败` : ''}`,
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
