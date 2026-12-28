import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { enrichSubjectInfo } from '@/lib/engine';
import { TYPE_LABELS, type SubjectType } from '@/lib/types';

export const dynamic = 'force-dynamic';

/** 新建对象时调用：让模型检索公开资料，返回可回填的基础信息 */
export async function POST(req: Request) {
  const auth = await requireUser(['admin']);
  if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await req.json();
    const name = String(body.name || '').trim();
    const type = body.type as SubjectType;
    if (!name) return NextResponse.json({ error: '产品名称必填' }, { status: 400 });
    if (!['llm', 'agent', 'tool'].includes(type)) return NextResponse.json({ error: '类型不正确' }, { status: 400 });

    const info = await enrichSubjectInfo(name, type);
    return NextResponse.json({ ok: true, typeLabel: TYPE_LABELS[type], ...info });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
