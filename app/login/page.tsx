import { redirect } from 'next/navigation';
import { AuthForm } from '@/components/AuthForm';
import { ensureBuiltinAdmin, getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const nextUrl = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
  await ensureBuiltinAdmin();
  const user = await getCurrentUser();
  if (user) redirect(nextUrl);
  return (
    <div className="auth-page">
      <div className="auth-brand">
        <span className="brand-mark">AI</span>
        <span>
          AI 测评站
          <span className="brand-sub">Agent · 大模型 · 开源工具</span>
        </span>
      </div>
      <AuthForm nextUrl={nextUrl} />
    </div>
  );
}
