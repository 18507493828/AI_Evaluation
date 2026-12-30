import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { BUILTIN_ADMIN_PHONE, createSession, DEV_BLOCK_COOKIE, ensureBuiltinAdmin, isDevLoginEnabled } from '@/lib/auth';
import { findUserByPhone } from '@/lib/repo';

export const dynamic = 'force-dynamic';

/** 本地免密登录：仅开发环境或 DEV_AUTO_LOGIN=1 时可用，直接登录内置管理员；主动退出后自动失效 */
export async function POST() {
  if (!isDevLoginEnabled()) {
    return NextResponse.json({ error: '本地免密登录未启用' }, { status: 403 });
  }
  const store = await cookies();
  if (store.get(DEV_BLOCK_COOKIE)?.value === '1') {
    return NextResponse.json({ error: '已退出登录', code: 'dev_login_blocked' }, { status: 403 });
  }
  await ensureBuiltinAdmin();
  const user = await findUserByPhone(BUILTIN_ADMIN_PHONE);
  if (!user) return NextResponse.json({ error: '管理员账号不存在' }, { status: 500 });
  await createSession(user.id);
  return NextResponse.json({ ok: true, user: { id: user.id, phone: user.phone, nickname: user.nickname, role: user.role } });
}
