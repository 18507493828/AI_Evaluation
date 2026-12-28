import { Nav } from '@/components/Nav';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <a href="/" className="brand">
            <span className="brand-mark">AI</span>
            <span>
              AI 测评站
              <span className="brand-sub">Agent · 大模型 · 开源工具</span>
            </span>
          </a>
          <Nav user={user} />
        </div>
      </header>
      <main className="container">{children}</main>
      <footer className="footer">
        <div className="footer-inner">
          <span>AI 测评站</span>
          <span className="footer-links">
            <a href="/ranking">完整榜单</a>
            <a href="/community">社区实评</a>
            <a href="/compare">对象对比</a>
            <a href="/reports">分析报告</a>
          </span>
        </div>
      </footer>
    </>
  );
}
