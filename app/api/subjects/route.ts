import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { appendAudit, createSubject, loadDatabase } from '@/lib/repo';
import { TYPE_LABELS, type SubjectType } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const auth = await requireUser(['admin']);
  if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await req.json();
    const name = String(body.name || '').trim();
    const type = body.type as SubjectType;
    if (!name) return NextResponse.json({ error: '名称必填' }, { status: 400 });
    if (!['llm', 'agent', 'tool'].includes(type)) return NextResponse.json({ error: '类型必填且只能是 llm / agent / tool' }, { status: 400 });

    const db = await loadDatabase();
    const exists = db.subjects.find((s) => s.name.trim().toLowerCase() === name.toLowerCase());
    if (exists) {
      return NextResponse.json(
        { error: `「${exists.name}」已存在于${TYPE_LABELS[exists.type]}赛道，请勿重复添加` },
        { status: 409 }
      );
    }

    const subject = await createSubject({
      ...body,
      name,
      type,
      tags: Array.isArray(body.tags) ? body.tags : String(body.tags || '').split(/[,，]/).map((s: string) => s.trim()).filter(Boolean),
    });
    await appendAudit({ actor: auth.user.nickname, action: '创建对象', target: name, detail: `赛道 ${TYPE_LABELS[type]}` });
    return NextResponse.json({ ok: true, subject }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
