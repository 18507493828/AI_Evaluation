import { AdminBoard } from '@/components/AdminBoard';
import { loadDatabase } from '@/lib/repo';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  const db = await loadDatabase();
  return <AdminBoard db={db} />;
}
