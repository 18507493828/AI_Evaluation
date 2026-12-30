import { NextResponse } from 'next/server';
import { createSession, DEV_BLOCK_COOKIE, ensureBuiltinAdmin, PHONE_REGEX, validatePassword, verifyPassword } from '@/lib/auth';
import { findUserByPhone, findUsersByNickname } from '@/lib/repo';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const account = String(body.phone || body.account || '').trim();
    const password = String(body.password || '');

    if (!account) return NextResponse.json({ error: '请输入手机号', field: 'phone' }, { status: 400 });
    const pwdErr = validatePassword(password);
    if (pwdErr) return NextResponse.json({ error: pwdErr, field: 'password' }, { status: 400 });

    await ensureBuiltinAdmin();

    let user;
    if (PHONE_REGEX.test(account)) {
      user = await findUserByPhone(account);
    } else {
      // 仅管理员允许用昵称登录（内置管理员 admin），普通用户必须用手机号
      const matches = await findUsersByNickname(account);
      user = matches.find((u) => u.role === 'admin');
      if (!user) {
        return NextResponse.json({ error: '请使用手机号登录', field: 'phone' }, { status: 400 });
      }
    }
    if (!user || !verifyPassword(password, user.password_hash)) {
      return NextResponse.json({ error: '账号或密码不正确' }, { status: 401 });
    }
    await createSession(user.id);
    const res = NextResponse.json({ ok: true, user: { id: user.id, phone: user.phone, nickname: user.nickname, role: user.role } });
    res.cookies.set(DEV_BLOCK_COOKIE, '', { path: '/', maxAge: 0 });
    return res;
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : '登录失败' }, { status: 500 });
  }
}
