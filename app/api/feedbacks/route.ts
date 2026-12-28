import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { createFeedback } from '@/lib/repo';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const auth = await requireUser();
  if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await req.json();
    const subjectId = String(body.subject_id || '').trim();
    const pros = String(body.pros || '').trim();
    const cons = String(body.cons || '').trim();

    if (!subjectId) return NextResponse.json({ error: '缺少被测对象' }, { status: 400 });
    if (!pros && !cons) return NextResponse.json({ error: '请至少填写优点或缺点' }, { status: 400 });
    if (pros.length > 1000 || cons.length > 1000) {
      return NextResponse.json({ error: '优点和缺点各不超过 1000 字' }, { status: 400 });
    }

    const feedback = await createFeedback({
      subject_id: subjectId,
      user_id: auth.user.id,
      nickname: auth.user.nickname,
      pros,
      cons,
    });
    return NextResponse.json({ ok: true, feedback }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : '提交失败' }, { status: 500 });
  }
}
