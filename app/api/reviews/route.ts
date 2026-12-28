import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { createReviewTask, submitReview } from '@/lib/repo';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    if (body.action === 'create') {
      const auth = await requireUser(['admin']);
      if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status });
      await createReviewTask({
        dataset_item_id: body.dataset_item_id,
        left_run_item_id: body.left_run_item_id,
        right_run_item_id: body.right_run_item_id,
      });
      return NextResponse.json({ ok: true }, { status: 201 });
    }
    const auth = await requireUser();
    if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status });
    if (!body.task_id || !['left', 'right', 'tie'].includes(body.winner)) {
      return NextResponse.json({ error: '任务 ID 与判定结果必填' }, { status: 400 });
    }
    await submitReview({
      task_id: body.task_id,
      winner: body.winner,
      reviewer: auth.user.nickname,
      note: body.note || '',
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
