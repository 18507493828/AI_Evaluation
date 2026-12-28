import { AdminBoard } from '@/components/AdminBoard';
import { getSettings, loadDatabase } from '@/lib/repo';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  const [db, settings] = await Promise.all([loadDatabase(), getSettings()]);
  return <AdminBoard db={db} settings={settings} />;
}
