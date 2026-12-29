import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { appendAudit, getSettings, saveSettings } from '@/lib/repo';
import { DIMENSIONS_BY_TYPE, DIMENSION_LABELS, defaultSettings, type SubjectType } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(await getSettings());
}

/** 保存榜单维度权重（仅管理员），按赛道归一化为合计 1 */
export async function POST(req: Request) {
  const auth = await requireUser(['admin']);
  if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await req.json();
    const incoming = body?.dimension_weights;
    if (!incoming || typeof incoming !== 'object') {
      return NextResponse.json({ error: 'dimension_weights 必填' }, { status: 400 });
    }
    const settings = defaultSettings();
    for (const type of ['llm', 'agent', 'tool'] as SubjectType[]) {
      const src = incoming[type];
      if (!src || typeof src !== 'object') continue;
      const dims = DIMENSIONS_BY_TYPE[type];
      const weights: Record<string, number> = {};
      let sum = 0;
      for (const d of dims) {
        const n = Number(src[d.key]);
        const v = Number.isFinite(n) && n > 0 ? n : 0;
        weights[d.key] = v;
        sum += v;
      }
      if (sum <= 0) continue;
      for (const d of dims) weights[d.key] = Number((weights[d.key] / sum).toFixed(4));
      settings.dimension_weights[type] = weights;
    }
    await saveSettings(settings);
    const weightDesc = (['llm', 'agent', 'tool'] as SubjectType[])
      .map((t) => `${t}: ${DIMENSIONS_BY_TYPE[t].map((d) => `${DIMENSION_LABELS[d.key]}${Math.round((settings.dimension_weights[t][d.key] ?? 0) * 100)}%`).join('/')}`)
      .join('；');
    await appendAudit({ actor: auth.user.nickname, action: '调整榜单配置', detail: weightDesc });
    return NextResponse.json({ ok: true, settings });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
