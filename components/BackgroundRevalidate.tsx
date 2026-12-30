'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';

const MIN_INTERVAL = 120_000;

/**
 * 缓存先行 + 后台静默刷新：
 * 页面切换走客户端路由缓存秒开；当标签页重新可见且距上次刷新超过 2 分钟时，
 * 用 router.refresh() 在后台重取服务端数据（不触发 loading 骨架屏），原地更新内容。
 */
export function BackgroundRevalidate() {
  const router = useRouter();
  const lastRefresh = useRef(Date.now());

  useEffect(() => {
    const maybeRefresh = () => {
      const now = Date.now();
      if (now - lastRefresh.current < MIN_INTERVAL) return;
      lastRefresh.current = now;
      router.refresh();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') maybeRefresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [router]);

  return null;
}
