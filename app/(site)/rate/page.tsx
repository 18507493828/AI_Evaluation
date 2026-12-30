import { RateCenter } from '@/components/RateCenter';
import { getCurrentUser } from '@/lib/auth';
import { getSettings, loadDatabase } from '@/lib/repo';

export const dynamic = 'force-dynamic';

export default async function RatePage() {
  const [db, settings, user] = await Promise.all([loadDatabase({ forBoards: true }), getSettings(), getCurrentUser()]);
  return (
    <>
      <div className="section-head" style={{ marginTop: 0 }}>
        <div><h2>参与评测</h2></div>
      </div>
      <RateCenter db={db} settings={settings} userId={user?.id || null} />
    </>
  );
}
