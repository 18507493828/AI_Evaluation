import { NextResponse } from 'next/server';
import { createSession, DEV_BLOCK_COOKIE, hashPassword, validateNickname, validatePassword, validatePhone } from '@/lib/auth';
import { countUsers, createUser, findUserByPhone } from '@/lib/repo';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const phone = String(body.phone || '').trim();
    const nickname = String(body.nickname || '').trim();
    const password = String(body.password || '');

    const phoneErr = validatePhone(phone);
    if (phoneErr) return NextResponse.json({ error: phoneErr, field: 'phone' }, { status: 400 });
    const nickErr = validateNickname(nickname);
    if (nickErr) return NextResponse.json({ error: nickErr, field: 'nickname' }, { status: 400 });
    const pwdErr = validatePassword(password);
    if (pwdErr) return NextResponse.json({ error: pwdErr, field: 'password' }, { status: 400 });

    if (await findUserByPhone(phone)) {
      return NextResponse.json({ error: '该手机号已注册，请直接登录', field: 'phone' }, { status: 409 });
    }

    const role = (await countUsers()) === 0 ? 'admin' : 'reviewer';
    const user = await createUser({ phone, nickname, password_hash: hashPassword(password), role });
    await createSession(user.id);
    const res = NextResponse.json(
      { ok: true, user: { id: user.id, phone: user.phone, nickname: user.nickname, role: user.role } },
      { status: 201 }
    );
    res.cookies.set(DEV_BLOCK_COOKIE, '', { path: '/', maxAge: 0 });
    return res;
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : '注册失败' }, { status: 500 });
  }
}
