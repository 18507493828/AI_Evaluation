import { CompareBoard } from '@/components/CompareBoard';
import { loadDatabase } from '@/lib/repo';

export const dynamic = 'force-dynamic';

export default async function ComparePage() {
  const db = await loadDatabase();
  return (
    <>
      <div className="section-head" style={{ marginTop: 0 }}>
        <div><h2>对象对比</h2><p>选择同一赛道的两个产品，逐维度对照表现</p></div>
      </div>
      <CompareBoard db={db} />
    </>
  );
}
