import { Nav } from '@/components/Nav';
import { BackgroundRevalidate } from '@/components/BackgroundRevalidate';
import { RouteTransition } from '@/components/RouteTransition';
import { getCurrentUser, isDevLoginEnabled } from '@/lib/auth';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="brand" prefetch={false}>
            <span className="brand-mark">AI</span>
            <span>
              AI 测评站
              <span className="brand-sub">Agent · 大模型 · 开源工具</span>
            </span>
          </Link>
          <Nav user={user} devLogin={isDevLoginEnabled()} />
        </div>
      </header>
      <RouteTransition>{children}</RouteTransition>
      <BackgroundRevalidate />
      <footer className="footer">
        <div className="footer-inner">
          <span>AI 测评站</span>
          <span className="footer-links">
            <Link href="/ranking" prefetch={false}>完整榜单</Link>
            <Link href="/community" prefetch={false}>社区实评</Link>
            <Link href="/compare" prefetch={false}>对象对比</Link>
            <Link href="/reports" prefetch={false}>分析报告</Link>
          </span>
        </div>
      </footer>
    </>
  );
}
