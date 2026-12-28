import { redirect } from 'next/navigation';
import { ReviewBoard } from '@/components/ReviewBoard';
import { getCurrentUser } from '@/lib/auth';
import { loadDatabase } from '@/lib/repo';

export const dynamic = 'force-dynamic';

export default async function ReviewPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/review');
  const db = await loadDatabase();
  return (
    <>
      <div className="section-head" style={{ marginTop: 0 }}>
        <div><h2>开发者测评</h2></div>
      </div>
      <ReviewBoard db={db} defaultReviewer={user.nickname} />
    </>
  );
}
