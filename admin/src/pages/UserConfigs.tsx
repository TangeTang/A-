import { useState, useEffect, useCallback } from 'react';
import { Search, Eye, Trash2, X, RefreshCw } from 'lucide-react';
import { usePageHeader } from '../components/page-header';
import { getUserConfigs, getUserConfig, deleteUserConfig } from '../api';
import type { UserConfigItem, UserConfigDetail } from '../types';

function formatTime(s: string | null) {
  if (!s) return <span className="text-gray-400">-</span>;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return <span className="text-gray-400">{s}</span>;
  return d.toLocaleString('zh-CN', { hour12: false });
}

export default function UserConfigs() {
  usePageHeader({
    title: '用户配置',
    subtitle: '按键精灵云端配置 · 按用户/项目/序号存取',
  });

  const [data, setData] = useState<UserConfigItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [keyword, setKeyword] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // 详情
  const [detail, setDetail] = useState<UserConfigDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // 删除
  const [deleting, setDeleting] = useState<UserConfigItem | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const load = useCallback(async (p: number, kw: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await getUserConfigs(p, pageSize, kw);
      setData(res.data);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [pageSize]);

  useEffect(() => {
    load(page, keyword);
  }, [page, keyword, load]);

  const openDetail = async (item: UserConfigItem) => {
    setDetailLoading(true);
    setDetail(null);
    try {
      const d = await getUserConfig(item.userId, item.projectName, item.configIndex);
      setDetail(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : '查看失败');
    } finally {
      setDetailLoading(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    setError('');
    setSuccess('');
    try {
      await deleteUserConfig(deleting.userId, deleting.projectName, deleting.configIndex);
      setSuccess(`已删除 ${deleting.userId} / ${deleting.projectName || '(旧格式)'} / ${deleting.configIndex}`);
      setDeleting(null);
      load(page, keyword);
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setDeleteLoading(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4">
      {/* 工具栏 */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-auto">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setPage(1);
                setKeyword(searchInput.trim());
              }
            }}
            placeholder="搜索用户 / 项目 / 序号，回车确认"
            className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary-light sm:w-72"
          />
        </div>
        <button
          onClick={() => {
            setPage(1);
            setKeyword(searchInput.trim());
          }}
          className="flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover"
        >
          <Search size={15} />
          搜索
        </button>
        {keyword && (
          <button
            onClick={() => {
              setKeyword('');
              setSearchInput('');
              setPage(1);
            }}
            className="rounded-lg border border-gray-200 px-3.5 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50"
          >
            清除筛选
          </button>
        )}
        <span className="ml-auto text-sm text-gray-500">共 {total} 条配置</span>
      </div>

      {/* 提示条 */}
      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span className="flex-1">{error}</span>
          <button onClick={() => setError('')} className="text-red-400 hover:text-red-600">
            <X size={15} />
          </button>
        </div>
      )}
      {success && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          <span className="flex-1">{success}</span>
          <button onClick={() => setSuccess('')} className="text-emerald-400 hover:text-emerald-600">
            <X size={15} />
          </button>
        </div>
      )}

      {/* 表格 */}
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="overflow-x-auto">
        <table className="w-full min-w-max text-left text-sm">
          <thead>
            <tr className="border-b border-gray-100 bg-gray-50 text-xs text-gray-500">
              <th className="px-4 py-3 font-medium">用户</th>
              <th className="px-4 py-3 font-medium">项目</th>
              <th className="px-4 py-3 font-medium">序号</th>
              <th className="px-4 py-3 font-medium">格式</th>
              <th className="px-4 py-3 font-medium">更新时间</th>
              <th className="px-4 py-3 text-right font-medium">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-gray-400">加载中...</td>
              </tr>
            ) : data.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-gray-400">
                  {keyword ? '没有匹配的配置' : '暂无配置'}
                </td>
              </tr>
            ) : (
              data.map((item) => (
                <tr key={`${item.userId}__${item.projectName}__${item.configIndex}`} className="hover:bg-gray-50/60">
                  <td className="px-4 py-3 font-mono text-sm text-gray-900">{item.userId}</td>
                  <td className="px-4 py-3 font-mono text-sm text-gray-700">
                    {item.projectName || <span className="text-gray-400">-</span>}
                  </td>
                  <td className="px-4 py-3 font-mono text-sm text-gray-700">{item.configIndex}</td>
                  <td className="px-4 py-3">
                    {item.legacy ? (
                      <span className="inline-block rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-500">旧格式</span>
                    ) : (
                      <span className="inline-block rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-medium text-blue-700">标准</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">{formatTime(item.updatedAt)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        onClick={() => openDetail(item)}
                        title="查看配置"
                        className="rounded-md p-1.5 text-gray-500 transition-colors hover:bg-blue-50 hover:text-blue-600"
                      >
                        <Eye size={16} />
                      </button>
                      <button
                        onClick={() => setDeleting(item)}
                        title="删除配置"
                        className="rounded-md p-1.5 text-gray-500 transition-colors hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        </div>
      </div>

      {/* 分页 */}
      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-2">
          <button
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
            className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-600 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            上一页
          </button>
          <span className="text-sm text-gray-500">
            {page} / {totalPages}
          </span>
          <button
            disabled={page >= totalPages}
            onClick={() => setPage(page + 1)}
            className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-600 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            下一页
          </button>
        </div>
      )}

      {/* 详情弹窗 */}
      {detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setDetail(null)}>
          <div
            className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-gray-100 px-5 py-4">
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-bold text-gray-900">配置详情</h3>
                <p className="mt-0.5 truncate font-mono text-xs text-gray-500">
                  {detail.userId} / {detail.projectName || '(旧格式)'} / {detail.configIndex}
                </p>
              </div>
              <button onClick={() => setDetail(null)} className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600">
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-5">
              {detailLoading ? (
                <p className="py-8 text-center text-sm text-gray-400">加载中...</p>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                    <span>更新时间：{formatTime(detail.updatedAt)}</span>
                    {detail.legacy && (
                      <span className="rounded-full bg-gray-100 px-2 py-0.5 font-medium text-gray-500">旧格式文件</span>
                    )}
                  </div>
                  <pre className="overflow-x-auto rounded-xl bg-gray-900 p-4 text-xs leading-relaxed text-gray-100">
                    {JSON.stringify(detail.config, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 删除确认弹窗 */}
      {deleting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !deleteLoading && setDeleting(null)}>
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-gray-900">删除配置</h3>
            <p className="mt-2 text-sm leading-relaxed text-gray-600">
              确定删除该配置吗？删除后按键精灵将无法再读取：
              <code className="mt-1 block rounded bg-gray-100 px-2 py-1 font-mono text-xs text-gray-800">
                {deleting.userId} / {deleting.projectName || '(旧格式)'} / {deleting.configIndex}
              </code>
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setDeleting(null)}
                disabled={deleteLoading}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-40"
              >
                取消
              </button>
              <button
                onClick={confirmDelete}
                disabled={deleteLoading}
                className="flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-40"
              >
                {deleteLoading && <RefreshCw size={14} className="animate-spin" />}
                删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
