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
          <span>AI 测评站 · 用同一套标准，看清每款 AI 产品的真实表现</span>
          <span>Agent · 大模型 · 开源工具</span>
        </div>
      </footer>
    </>
  );
}
