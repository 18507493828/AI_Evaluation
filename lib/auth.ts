import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { createSessionRecord, createUser, deleteSessionRecord, findSessionUser, findUserByPhone, findUsersByNickname } from './repo';
import type { AuthUser } from './types';

export { PHONE_REGEX, PASSWORD_REGEX, NICKNAME_MIN, NICKNAME_MAX } from './auth-client';
import { NICKNAME_MAX, NICKNAME_MIN, PASSWORD_REGEX, PHONE_REGEX } from './auth-client';

const COOKIE_NAME = 'ai_eval_session';
const SESSION_DAYS = 7;

/** 本地免密登录：仅 next dev 或显式设置 DEV_AUTO_LOGIN=1 时启用，生产环境始终关闭 */
export function isDevLoginEnabled(): boolean {
  return process.env.NODE_ENV === 'development' || process.env.DEV_AUTO_LOGIN === '1';
}

/** 主动退出登录后写入的标记：存在期间禁止自动免密登录，手动登录成功后清除 */
export const DEV_BLOCK_COOKIE = 'ai_eval_dev_block';
export const DEV_BLOCK_MAX_AGE = 30 * 24 * 3600;

export function validatePhone(phone: string): string | null {
  if (!PHONE_REGEX.test(phone.trim())) return '手机号需为 11 位中国大陆号码（1 开头，第二位 3-9）';
  return null;
}

export function validatePassword(password: string): string | null {
  if (!PASSWORD_REGEX.test(password)) return '密码需 8-20 位，且同时包含字母和数字（仅允许字母与数字）';
  return null;
}

export function validateNickname(nickname: string): string | null {
  const n = nickname.trim();
  if (n.length < NICKNAME_MIN || n.length > NICKNAME_MAX) return '昵称需 2-20 个字符';
  return null;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expected] = stored.split(':');
  if (!salt || !expected) return false;
  const actual = scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expected, 'hex');
  if (actual.length !== expectedBuf.length) return false;
  return timingSafeEqual(actual, expectedBuf);
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function formatDate(date: Date): string {
  return date.toISOString().replace('T', ' ').slice(0, 23);
}

export async function createSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 3600 * 1000);
  await createSessionRecord(hashToken(token), userId, formatDate(expiresAt));
  const store = await cookies();
  store.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 24 * 3600,
  });
}

/** React cache：同一请求内 layout 与页面重复调用时只查一次会话 */
export const getCurrentUser = cache(async (): Promise<AuthUser | null> => {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (!token) return null;
  return findSessionUser(hashToken(token));
});

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (token) await deleteSessionRecord(hashToken(token));
  store.delete(COOKIE_NAME);
}

export async function requireUser(roles?: Array<AuthUser['role']>): Promise<{
  user: AuthUser | null;
  error: string | null;
  status: number;
}> {
  const user = await getCurrentUser();
  if (!user) return { user: null, error: '请先登录', status: 401 };
  if (roles && !roles.includes(user.role)) return { user: null, error: '无权限执行该操作', status: 403 };
  return { user, error: null, status: 200 };
}

export const BUILTIN_ADMIN_PHONE = '13800000000';
export const BUILTIN_ADMIN_NICKNAME = 'admin';
export const BUILTIN_ADMIN_PASSWORD = 'admin123456';

/** 首次访问时初始化内置管理员：昵称 admin / 密码 admin123456，可用昵称 admin 或手机号 13800000000 登录（普通用户仅可用手机号登录） */
export async function ensureBuiltinAdmin(): Promise<void> {
  const byPhone = await findUserByPhone(BUILTIN_ADMIN_PHONE);
  const byNick = await findUsersByNickname(BUILTIN_ADMIN_NICKNAME);
  if (byPhone || byNick.some((u) => u.role === 'admin')) return;
  await createUser({
    phone: BUILTIN_ADMIN_PHONE,
    nickname: BUILTIN_ADMIN_NICKNAME,
    password_hash: hashPassword(BUILTIN_ADMIN_PASSWORD),
    role: 'admin',
  });
}
