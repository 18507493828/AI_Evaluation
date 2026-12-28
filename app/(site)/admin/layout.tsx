import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/admin');
  if (user.role !== 'admin') {
    return (
      <div className="card" style={{ maxWidth: 560, margin: '40px auto', textAlign: 'center' }}>
        <h2 className="card-title">暂无后台管理权限</h2>
        <p className="card-desc">当前账号「{user.nickname}」可以参与人工盲测与评分录入，后台管理仅对管理员开放。</p>
        <a className="btn btn-primary" href="/review">前往人工盲测</a>
      </div>
    );
  }
  return <>{children}</>;
}
