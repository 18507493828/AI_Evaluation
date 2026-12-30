import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { deleteFeedback, appendAudit, loadDatabase } from '@/lib/repo';

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || user.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 });
  }
  const { id } = await params;

  const db = await loadDatabase();
  const fb = (db.feedbacks || []).find((f) => f.id === id);
  const subject = fb ? db.subjects.find((s) => s.id === fb.subject_id) : null;

  await deleteFeedback(id);
  await appendAudit({
    actor: user.nickname,
    action: '删除评论',
    target: subject?.name || fb?.subject_id || id,
    detail: fb ? `${fb.nickname}: ${fb.pros?.slice(0, 40) || ''} / ${fb.cons?.slice(0, 40) || ''}` : '',
  });

  return NextResponse.json({ ok: true });
}
