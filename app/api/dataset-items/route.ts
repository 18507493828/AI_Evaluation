import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { createDatasetItem } from '@/lib/repo';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const auth = await requireUser(['admin']);
  if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await req.json();
    if (!body.dataset_id || !body.title || !body.prompt) {
      return NextResponse.json({ error: '题库、题目标题与题目内容必填' }, { status: 400 });
    }
    await createDatasetItem(body);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
