import { Leaderboard } from '@/components/Leaderboard';
import { getSettings, loadDatabase } from '@/lib/repo';

export const dynamic = 'force-dynamic';

export default async function CommunityPage() {
  const [db, settings] = await Promise.all([loadDatabase({ forBoards: true }), getSettings()]);
  return (
    <>
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <h2>社区实评榜</h2>
        </div>
      </div>
      <Leaderboard db={db} settings={settings} initialSource="human" initialType="agent" />
    </>
  );
}
