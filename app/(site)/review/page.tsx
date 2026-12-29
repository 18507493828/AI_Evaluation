import { redirect } from 'next/navigation';
import { ReviewArena, type ArenaSubject } from '@/components/ReviewArena';
import { getCurrentUser } from '@/lib/auth';
import { queryRows } from '@/lib/db';
import { loadDatabase } from '@/lib/repo';
import { DIMENSION_LABELS, DIMENSIONS_BY_TYPE, type SubjectType } from '@/lib/types';

export const dynamic = 'force-dynamic';

interface DimReviewRow {
  subject_id: string;
  dimension: string;
  ai_score: number | null;
  ai_text: string | null;
}

export default async function ReviewPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/review');
  const [db, dimReviews] = await Promise.all([
    loadDatabase(),
    queryRows<DimReviewRow>('SELECT subject_id, dimension, ai_score, ai_text FROM dimension_review'),
  ]);

  const reviewMap = new Map<string, Map<string, DimReviewRow>>();
  for (const r of dimReviews) {
    if (!reviewMap.has(r.subject_id)) reviewMap.set(r.subject_id, new Map());
    reviewMap.get(r.subject_id)!.set(r.dimension, r);
  }

  const subjects: ArenaSubject[] = db.subjects.map((s) => {
    const type = s.type as SubjectType;
    const dims = DIMENSIONS_BY_TYPE[type] || [];
    const aiJudgments = db.judgments.filter((j) => j.subject_id === s.id && j.source_type === 'ai_auto');
    const overall = aiJudgments.length
      ? aiJudgments.reduce((a, j) => a + j.total_score, 0) / aiJudgments.length
      : 0;

    const list = dims.map((d) => {
      const vals = aiJudgments.flatMap((j) => j.scores.filter((sc) => sc.dimension === d.key).map((sc) => sc.score));
      const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      const review = reviewMap.get(s.id)?.get(d.key);
      return {
        key: d.key,
        label: DIMENSION_LABELS[d.key] || d.key,
        score: Number((review?.ai_score != null ? Number(review.ai_score) : avg).toFixed(1)),
        aiText: review?.ai_text || '',
      };
    });

    const my: Record<string, { score: number; note: string }> = {};
    for (const j of db.judgments) {
      if (j.subject_id !== s.id || j.source_type !== 'human') continue;
      if (!j.judge_id.startsWith(`u:${user.id}:dim:`)) continue;
      const dim = j.judge_id.slice(`u:${user.id}:dim:`.length);
      const sc = j.scores.find((x) => x.dimension === dim) || j.scores[0];
      if (!sc) continue;
      my[dim] = { score: Number(sc.score), note: j.rationale || '' };
    }

    return { id: s.id, name: s.name, vendor: s.vendor, type, overall, dims: list, my };
  });

  const order: SubjectType[] = ['llm', 'agent', 'tool'];
  subjects.sort((a, b) => {
    const byType = order.indexOf(a.type) - order.indexOf(b.type);
    return byType !== 0 ? byType : b.overall - a.overall;
  });

  return (
    <>
      <div className="section-head" style={{ marginTop: 0 }}>
        <div><h2>我要评测</h2></div>
      </div>
      <ReviewArena subjects={subjects} />
    </>
  );
}
