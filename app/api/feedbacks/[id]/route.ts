import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { updateFeedbackStatus, appendAudit, loadDatabase } from '@/lib/repo';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || user.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 });
  }
  const { id } = await params;
  const body = await req.json();
  const status = body.status as 'pending' | 'approved' | 'rejected';
  if (!['pending', 'approved', 'rejected'].includes(status)) {
    return NextResponse.json({ error: '无效状态' }, { status: 400 });
  }

  const db = await loadDatabase();
  const fb = (db.feedbacks || []).find((f) => f.id === id);
  const subject = fb ? db.subjects.find((s) => s.id === fb.subject_id) : null;

  await updateFeedbackStatus(id, status);
  await appendAudit({
    actor: user.nickname,
    action: status === 'approved' ? '通过反馈' : status === 'rejected' ? '驳回反馈' : '重置反馈',
    target: subject?.name || fb?.subject_id || id,
    detail: fb ? `${fb.pros?.slice(0, 40) || ''} / ${fb.cons?.slice(0, 40) || ''}` : '',
  });

  return NextResponse.json({ ok: true });
}
