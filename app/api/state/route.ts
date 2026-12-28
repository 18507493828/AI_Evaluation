import { NextResponse } from 'next/server';
import { getMode, loadDatabase } from '@/lib/repo';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const db = await loadDatabase();
    // users/sessions 含密码哈希与会话令牌哈希，绝不下发给客户端
    const { users: _users, sessions: _sessions, ...rest } = db;
    return NextResponse.json({ mode: getMode(), isDemo: getMode() === 'demo', ...rest });
  } catch (err) {
    return NextResponse.json(
      { error: '数据加载失败', detail: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
