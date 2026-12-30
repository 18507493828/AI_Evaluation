'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { AuthUser } from '@/lib/types';

const links: Array<{ href: string; label: string; adminOnly?: boolean; exact?: boolean }> = [
  { href: '/', label: '榜单首页', exact: true },
  { href: '/rate', label: '参与评测' },
  { href: '/method', label: '测评方法' },
  { href: '/admin', label: '后台管理', adminOnly: true },
];

/** 悬停/聚焦（用户即将点击）时才完整预取动态路由，命中 300s 客户端缓存，点击秒开不显示 loading */
function IntentLink({
  href,
  className,
  children,
  onClick,
}: {
  href: string;
  className?: string;
  children: ReactNode;
  onClick?: () => void;
}) {
  const [active, setActive] = useState(false);
  return (
    <Link
      href={href}
      className={className}
      prefetch={active ? true : false}
      onMouseEnter={() => setActive(true)}
      onTouchStart={() => setActive(true)}
      onFocus={() => setActive(true)}
      onClick={onClick}
    >
      {children}
    </Link>
  );
}

export function Nav({ user, devLogin = false }: { user: AuthUser | null; devLogin?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const isAdmin = user?.role === 'admin';
  const visible = links.filter((l) => !l.adminOnly || isAdmin);
  const isActive = (l: (typeof links)[number]) => (l.exact ? pathname === l.href : pathname === l.href || pathname.startsWith(`${l.href}/`));

  const measure = useCallback(() => {
    const nav = navRef.current;
    if (!nav) return;
    const active = nav.querySelector<HTMLElement>('.nav-link.active');
    if (!active) {
      setIndicator(null);
      return;
    }
    // 与原下划线样式一致：左右各留 13px 内边距
    const next = { left: active.offsetLeft + 13, width: Math.max(0, active.offsetWidth - 26) };
    setIndicator((prev) => (prev && prev.left === next.left && prev.width === next.width ? prev : next));
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    const nav = navRef.current;
    const observer = typeof ResizeObserver !== 'undefined' && nav ? new ResizeObserver(measure) : null;
    if (observer && nav) observer.observe(nav);
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [measure, pathname, visible.length]);

  // 本地开发环境：未登录时自动免密登录（登录态 7 天，远超 24 小时）
  useEffect(() => {
    if (!devLogin || user) return;
    let cancelled = false;
    fetch('/api/auth/dev-login', { method: 'POST' })
      .then((res) => {
        if (res.ok && !cancelled) router.refresh();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [devLogin, user, router]);

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.refresh();
  };

  return (
    <>
      <nav className="nav" ref={navRef}>
        {visible.map((l) => (
          <IntentLink key={l.href} href={l.href} className={`nav-link ${isActive(l) ? 'active' : ''}`}>
            {l.label}
          </IntentLink>
        ))}
        {indicator && (
          <span
            className="nav-indicator"
            aria-hidden="true"
            style={{ transform: `translateX(${indicator.left}px)`, width: indicator.width }}
          />
        )}
        {user ? (
          <span className="nav-user">
            <span className="nav-nick">{user.nickname}</span>
            <button className="nav-logout" onClick={logout}>退出</button>
          </span>
        ) : (
          <Link href={`/login?next=${encodeURIComponent(pathname)}`} className="nav-login" prefetch={false}>登录 / 注册</Link>
        )}
      </nav>

      <div className="mobile-nav">
        <button
          className="menu-toggle"
          aria-label={open ? '关闭菜单' : '打开菜单'}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <span /><span /><span />
        </button>
        {open && (
          <div className="menu-panel">
            {visible.map((l) => (
              <IntentLink key={l.href} href={l.href} className={`menu-link ${isActive(l) ? 'active' : ''}`} onClick={() => setOpen(false)}>
                {l.label}
              </IntentLink>
            ))}
            <div className="menu-user">
              {user ? (
                <>
                  <span className="nav-nick">{user.nickname}</span>
                  <button className="nav-logout" onClick={logout}>退出</button>
                </>
              ) : (
                <>
                  <Link href={`/login?next=${encodeURIComponent(pathname)}`} className="nav-login" prefetch={false} onClick={() => setOpen(false)}>登录 / 注册</Link>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
