'use client';

import { usePathname } from 'next/navigation';

/** 路由切换时给内容做一次轻量淡入，避免 RSC 替换瞬间的生硬跳变 */
export function RouteTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <main className="container route-enter" key={pathname}>
      {children}
    </main>
  );
}
