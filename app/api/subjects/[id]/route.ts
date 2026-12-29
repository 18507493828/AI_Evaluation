import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { updateSubjectStatus, appendAudit, loadDatabase } from '@/lib/repo';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || user.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 });
  }
  const { id } = await params;
  const body = await req.json();
  const status = body.status as 'published' | 'draft' | 'offline';
  if (!['published', 'draft', 'offline'].includes(status)) {
    return NextResponse.json({ error: '无效状态' }, { status: 400 });
  }

  const db = await loadDatabase();
  const subject = db.subjects.find((s) => s.id === id);

  await updateSubjectStatus(id, status);
  await appendAudit({
    actor: user.nickname,
    action: status === 'published' ? '上架对象' : status === 'offline' ? '下架对象' : '设为草稿',
    target: subject?.name || id,
  });

  return NextResponse.json({ ok: true });
}
