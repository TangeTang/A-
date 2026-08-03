import { createContext, useContext, useEffect, useRef } from 'react';

export interface PageHeader {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** 页面特有的右上角操作区（如按钮、更新时间） */
  right?: React.ReactNode;
}

interface Ctx {
  setHeader: (h: PageHeader | null) => void;
}

const PageHeaderContext = createContext<Ctx>({ setHeader: () => {} });

/**
 * 页面组件调用，将标题/副标题/操作区注册到固定的上边栏。
 *
 * - 仅在挂载/卸载时同步上边栏，避免每次渲染触发父组件重渲染导致无限循环；
 * - deps 中列出的状态变化时（如选中数量、更新时间）会重新同步上边栏内容；
 * - 内部通过 ref 读取最新的 header，保证回调闭包不过期。
 */
export function usePageHeader(h: PageHeader | null, deps: readonly unknown[] = []) {
  const { setHeader } = useContext(PageHeaderContext);
  const hRef = useRef(h);
  hRef.current = h;

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    setHeader(hRef.current);
    return () => setHeader(null);
  }, [setHeader, ...deps]);

  return null;
}

export const PageHeaderProvider = PageHeaderContext.Provider;
