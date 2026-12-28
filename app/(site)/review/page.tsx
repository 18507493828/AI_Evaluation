import { ReviewBoard } from '@/components/ReviewBoard';
import { getCurrentUser } from '@/lib/auth';
import { loadDatabase } from '@/lib/repo';

export const dynamic = 'force-dynamic';

export default async function ReviewPage() {
  const db = await loadDatabase();
  const user = await getCurrentUser();
  return (
    <>
      <div className="section-head" style={{ marginTop: 0 }}>
        <div><h2>人工盲测</h2><p>隐去产品名称，对比两份作答并选出更好的一方，提交后揭晓结果</p></div>
      </div>
      <ReviewBoard db={db} defaultReviewer={user?.nickname || ''} />
    </>
  );
}
