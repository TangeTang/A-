import { useEffect, useState } from 'react';
import { Coins, AlertCircle, Search, RotateCcw } from 'lucide-react';
import { getPointLogs, type PointLogFilters } from '../api';
import type { PointLog } from '../types';
import Pagination from '../components/Pagination';
import { usePageHeader } from '../components/page-header';
import { usePageRefresh } from '../hooks/usePageRefresh';

const EMPTY_FILTERS: PointLogFilters = { username: '', type: '', from: '', to: '' };

const TYPE_MAP: Record<string, { label: string; className: string }> = {
  recharge: { label: '充值', className: 'bg-green-100 text-green-700' },
  adjust: { label: '扣减', className: 'bg-orange-100 text-orange-700' },
  consume: { label: '开卡消耗', className: 'bg-blue-100 text-blue-700' },
};

export default function Points() {
  const [data, setData] = useState<PointLog[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [draftFilters, setDraftFilters] = useState<PointLogFilters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<PointLogFilters>(EMPTY_FILTERS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getPointLogs(page, pageSize, filters);
      setData(res.data || []);
      setTotal(res.total || 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [page, pageSize, filters]);

  usePageRefresh(load);

  usePageHeader({
    title: '积分流水',
    subtitle: '代理积分充值与开卡消耗记录',
  });

  const handleSearch = () => {
    setPage(1);
    setFilters({ ...draftFilters });
  };

  const handleReset = () => {
    setDraftFilters(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setPage(1);
  };

  const inputClass =
    'block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20';
  const labelClass = 'mb-1 block text-xs font-medium text-gray-500';

  return (
    <div className="space-y-6 pb-16">
      {/* Filter bar */}
      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className={labelClass}>账号</label>
            <input
              value={draftFilters.username}
              onChange={(e) => setDraftFilters({ ...draftFilters, username: e.target.value })}
              placeholder="账号关键词"
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>流水类型</label>
            <select
              value={draftFilters.type}
              onChange={(e) => setDraftFilters({ ...draftFilters, type: e.target.value })}
              className={inputClass}
            >
              <option value="">全部</option>
              {Object.entries(TYPE_MAP).map(([value, item]) => (
                <option key={value} value={value}>{item.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>起始日期</label>
            <input
              type="date"
              value={draftFilters.from}
              onChange={(e) => setDraftFilters({ ...draftFilters, from: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>截止日期</label>
            <input
              type="date"
              value={draftFilters.to}
              onChange={(e) => setDraftFilters({ ...draftFilters, to: e.target.value })}
              className={inputClass}
            />
          </div>
          <div className="flex items-end gap-2">
            <button
              onClick={handleSearch}
              className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover"
            >
              <Search size={16} />
              查询
            </button>
            <button
              onClick={handleReset}
              className="flex items-center gap-2 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50"
            >
              <RotateCcw size={14} />
              重置
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle size={20} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-medium">加载失败</p>
            <p>{error}</p>
          </div>
          <button onClick={load} className="ml-auto shrink-0 rounded px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-100">
            重试
          </button>
        </div>
      )}

      {loading && (
        <div className="rounded-xl border border-gray-200 bg-white">
          <div className="animate-pulse space-y-4 p-6">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex gap-4">
                <div className="h-4 w-20 rounded bg-gray-200" />
                <div className="h-4 w-16 rounded bg-gray-200" />
                <div className="h-4 w-16 rounded bg-gray-200" />
                <div className="h-4 w-32 rounded bg-gray-200" />
                <div className="h-4 w-24 rounded bg-gray-200" />
              </div>
            ))}
          </div>
        </div>
      )}

      {!loading && !error && data.length === 0 && (
        <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-200 bg-white py-16 text-center">
          <Coins className="h-12 w-12 text-gray-300" />
          <h3 className="mt-4 text-lg font-medium text-gray-500">暂无积分流水</h3>
          <p className="mt-1 text-sm text-gray-400">代理开卡或充值后将产生流水记录</p>
        </div>
      )}

      {!loading && !error && data.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-left text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50">
                  <th className="px-4 py-3 font-medium text-gray-500">ID</th>
                  <th className="px-4 py-3 font-medium text-gray-500">账号</th>
                  <th className="px-4 py-3 font-medium text-gray-500">类型</th>
                  <th className="px-4 py-3 font-medium text-gray-500">变动</th>
                  <th className="px-4 py-3 font-medium text-gray-500">余额</th>
                  <th className="px-4 py-3 font-medium text-gray-500">备注</th>
                  <th className="px-4 py-3 font-medium text-gray-500">操作人</th>
                  <th className="px-4 py-3 font-medium text-gray-500">时间</th>
                </tr>
              </thead>
              <tbody>
                {data.map((log) => {
                  const typeItem = TYPE_MAP[log.type] || { label: log.type, className: 'bg-gray-100 text-gray-700' };
                  return (
                    <tr key={log.id} className="border-b border-gray-100 transition-colors hover:bg-gray-50">
                      <td className="px-4 py-3 text-gray-500">{log.id}</td>
                      <td className="px-4 py-3 font-medium text-gray-900">{log.username}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${typeItem.className}`}>
                          {typeItem.label}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`font-medium ${log.points > 0 ? 'text-green-600' : 'text-red-600'}`}>
                          {log.points > 0 ? '+' : ''}{log.points}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-700">{log.balanceAfter}</td>
                      <td className="px-4 py-3 text-gray-600">
                        <span className="block max-w-[200px] truncate" title={log.remark || ''}>
                          {log.remark || <span className="text-gray-400">-</span>}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-600">{log.operatorName || <span className="text-gray-400">-</span>}</td>
                      <td className="px-4 py-3 text-gray-600 whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString('zh-CN')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            onPageChange={setPage}
            onPageSizeChange={(s) => { setPageSize(s); setPage(1); }}
          />
        </div>
      )}
    </div>
  );
}
