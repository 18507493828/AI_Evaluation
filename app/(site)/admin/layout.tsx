import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/admin');
  if (user.role !== 'admin') {
    return (
      <div className="card" style={{ maxWidth: 560, margin: '40px auto', textAlign: 'center' }}>
        <h2 className="card-title">暂无后台管理权限</h2>
        <Link className="btn btn-primary" href="/review" prefetch={false}>前往开发者测评</Link>
      </div>
    );
  }
  return <>{children}</>;
}
