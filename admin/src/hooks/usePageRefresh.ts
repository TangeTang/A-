import { useEffect, useRef } from 'react';

/** 监听上边栏"刷新"按钮触发的事件，重新加载页面数据 */
export function usePageRefresh(fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const handler = () => ref.current();
    window.addEventListener('page-refresh', handler);
    return () => window.removeEventListener('page-refresh', handler);
  }, []);
}
