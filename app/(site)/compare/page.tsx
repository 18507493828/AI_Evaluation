import { CompareBoard } from '@/components/CompareBoard';
import { getSettings, loadDatabase } from '@/lib/repo';

export const dynamic = 'force-dynamic';

export default async function ComparePage() {
  const [db, settings] = await Promise.all([loadDatabase({ forBoards: true }), getSettings()]);
  return (
    <>
      <div className="section-head" style={{ marginTop: 0 }}>
        <div><h2>对象对比</h2></div>
      </div>
      <CompareBoard db={db} settings={settings} />
    </>
  );
}
