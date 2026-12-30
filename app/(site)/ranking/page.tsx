import { Leaderboard } from '@/components/Leaderboard';
import { getSettings, loadDatabase } from '@/lib/repo';
import {
  DIMENSIONS_BY_TYPE,
  type PeriodKey,
  type SourceType,
  type SubjectType,
} from '@/lib/types';

export const dynamic = 'force-dynamic';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function RankingPage({ searchParams }: { searchParams: SearchParams }) {
  const [db, settings, params] = await Promise.all([loadDatabase({ forBoards: true }), getSettings(), searchParams]);
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

  const typeParam = first(params.type);
  const type: SubjectType = typeParam === 'llm' || typeParam === 'tool' ? typeParam : 'agent';

  const sourceParam = first(params.source);
  const source: SourceType | 'all' = sourceParam === 'ai_auto' || sourceParam === 'human' ? sourceParam : 'ai_auto';

  const periodParam = first(params.period);
  const period: PeriodKey = periodParam === '7d' || periodParam === '30d' || periodParam === '90d' ? periodParam : 'all';

  const allowedMetrics = new Set(DIMENSIONS_BY_TYPE[type].map((d) => d.key));
  const metricParam = first(params.metric);
  const metric = metricParam && allowedMetrics.has(metricParam) ? metricParam : DIMENSIONS_BY_TYPE[type][0].key;

  return (
    <>
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <h2>完整榜单</h2>
        </div>
      </div>
      <Leaderboard
        db={db}
        settings={settings}
        initialType={type}
        initialSource={source}
        initialMetric={metric}
        initialPeriod={period}
      />
    </>
  );
}
