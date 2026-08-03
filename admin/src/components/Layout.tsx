import { useState, useCallback } from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  Package,
  CreditCard,
  Menu,
  X,
  LogOut,
  Users,
  Coins,
  ClipboardList,
  LogIn,
  FileCode2,
  Blocks,
  KeyRound,
  RefreshCw,
  Database,
} from 'lucide-react';
import { useAuth } from '../auth';
import ChangePasswordModal from './ChangePasswordModal';
import { LEVEL_LABELS } from '../types';
import { PageHeaderProvider, type PageHeader } from './page-header';

export default function Layout({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [pageHeader, setPageHeader] = useState<PageHeader | null>(null);
  const setHeader = useCallback((h: PageHeader | null) => setPageHeader(h), []);
  const { admin, logout } = useAuth();

  const level = admin?.level || 3;

  const navItems = [
    { to: '/', label: '仪表盘', icon: LayoutDashboard, minLevel: 3 },
    { to: '/apps', label: '应用管理', icon: Package, minLevel: 3 },
    { to: '/cards', label: '卡密管理', icon: CreditCard, minLevel: 3 },
    { to: '/accounts', label: '代理管理', icon: Users, minLevel: 1 },
    { to: '/points', label: '积分流水', icon: Coins, minLevel: 1 },
    { to: '/logs/operations', label: '操作日志', icon: ClipboardList, minLevel: 2 },
    { to: '/logs/logins', label: '登录日志', icon: LogIn, minLevel: 2 },
    { to: '/docs', label: 'API文档', icon: FileCode2, minLevel: 3 },
    { to: '/examples', label: '对接示例', icon: Blocks, minLevel: 3 },
    { to: '/cloud-functions', label: '云函数', icon: KeyRound, minLevel: 1 },
    { to: '/user-configs', label: '用户配置', icon: Database, minLevel: 2 },
  ].filter((item) => level <= item.minLevel);

  return (
    <PageHeaderProvider value={{ setHeader }}>
    <div className="flex h-screen bg-gray-50">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar：上方功能菜单 + 底部个人信息 */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 flex w-64 flex-col bg-sidebar transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Logo */}
        <div className="flex h-16 items-center justify-between px-6">
          <span className="flex items-center gap-2.5">
            <img src="/favicon.svg" alt="A盾" className="h-10 w-10" />
            <span className="text-lg font-bold text-white tracking-wide">A盾密管</span>
          </span>
          <button
            onClick={() => setSidebarOpen(false)}
            className="text-sidebar-text hover:text-white lg:hidden"
          >
            <X size={20} />
          </button>
        </div>

        {/* 上方：功能菜单 */}
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-sidebar-active text-sidebar-text-active'
                    : 'text-sidebar-text hover:bg-sidebar-hover hover:text-sidebar-text-active'
                }`
              }
            >
              <item.icon size={20} />
              {item.label}
            </NavLink>
          ))}
        </nav>

        {/* 下方：个人信息区 */}
        <div className="border-t border-gray-700/50 p-3">
          <div className="flex items-center gap-3 rounded-lg bg-sidebar-hover/70 px-3 py-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-white">
              {(admin?.username || '?').slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-sidebar-text-active">
                {admin?.username}
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-sidebar-text">
                <span className="rounded bg-sidebar-active px-1.5 py-px text-[10px] font-medium text-sidebar-text-active">
                  {LEVEL_LABELS[level]}
                </span>
                <span className="flex items-center gap-0.5">
                  <Coins size={11} />
                  {admin?.points ?? 0}
                </span>
              </p>
            </div>
          </div>

          <div className="mt-2 space-y-1">
            <button
              onClick={() => setPwdOpen(true)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-sidebar-text transition-colors hover:bg-sidebar-hover hover:text-sidebar-text-active"
            >
              <KeyRound size={20} />
              修改密码
            </button>
            <button
              onClick={logout}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-red-400 transition-colors hover:bg-red-500/10 hover:text-red-300"
            >
              <LogOut size={20} />
              退出登录
            </button>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* 固定的上边栏：页面标题 + 右侧操作区 + 刷新（小屏自动换行） */}
        <header className="flex min-h-16 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-gray-200 bg-white px-4 py-2.5 lg:h-16 lg:flex-nowrap lg:gap-3 lg:px-6 lg:py-0">
          <button
            onClick={() => setSidebarOpen(true)}
            className="text-gray-500 hover:text-gray-700 lg:hidden"
          >
            <Menu size={24} />
          </button>

          {pageHeader && (
            <div className="min-w-0 flex-1 lg:flex-none">
              <h1 className="truncate text-base font-bold text-gray-900 lg:text-lg">{pageHeader.title}</h1>
              {pageHeader.subtitle && (
                <p className="hidden truncate text-xs text-gray-400 sm:block">{pageHeader.subtitle}</p>
              )}
            </div>
          )}

          <div className="hidden flex-1 lg:block" />

          {pageHeader?.right && (
            <div className="ml-auto flex shrink-0 items-center lg:ml-0">
              {pageHeader.right}
            </div>
          )}

          <button
            onClick={() => window.dispatchEvent(new CustomEvent('page-refresh'))}
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50 lg:gap-2 lg:px-3.5"
            title="刷新当前页面数据"
          >
            <RefreshCw size={15} />
            <span className="hidden sm:inline">刷新</span>
          </button>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-auto p-4 lg:p-6">{children}</main>
      </div>

      <ChangePasswordModal open={pwdOpen} onClose={() => setPwdOpen(false)} />
    </div>
    </PageHeaderProvider>
  );
}
