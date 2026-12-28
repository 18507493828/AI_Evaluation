import { NextResponse } from 'next/server';
import { getMode, loadDatabase } from '@/lib/repo';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const db = await loadDatabase();
    return NextResponse.json({ mode: getMode(), isDemo: getMode() === 'demo', ...db });
  } catch (err) {
    return NextResponse.json(
      { error: '数据加载失败', detail: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
