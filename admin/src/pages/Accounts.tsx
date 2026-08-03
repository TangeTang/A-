import { useEffect, useState } from 'react';
import {
  Users,
  Plus,
  AlertCircle,
  X,
  CheckCircle,
  Search,
  RotateCcw,
  Coins,
  UserPlus,
  Power,
  PowerOff,
} from 'lucide-react';
import {
  getAccounts,
  createAccount,
  adjustPoints,
  updateAccountStatus,
  type AccountFilters,
} from '../api';
import type { AdminUser } from '../types';
import { LEVEL_LABELS } from '../types';
import Pagination from '../components/Pagination';
import { useAuth } from '../auth';
import { usePageHeader } from '../components/page-header';
import { usePageRefresh } from '../hooks/usePageRefresh';

const EMPTY_FILTERS: AccountFilters = { level: '', keyword: '' };

const levelColor: Record<number, string> = {
  1: 'bg-purple-100 text-purple-700',
  2: 'bg-blue-100 text-blue-700',
  3: 'bg-amber-100 text-amber-700',
};

export default function Accounts() {
  const { admin: me, refresh } = useAuth();
  const [data, setData] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [draftFilters, setDraftFilters] = useState<AccountFilters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<AccountFilters>(EMPTY_FILTERS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ username: '', password: '', level: 3 as 2 | 3, remark: '' });
  const [creating, setCreating] = useState(false);

  const [pointsTarget, setPointsTarget] = useState<AdminUser | null>(null);
  const [pointsValue, setPointsValue] = useState('');
  const [pointsRemark, setPointsRemark] = useState('');
  const [pointsSaving, setPointsSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getAccounts(page, pageSize, filters);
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

  const handleSearch = () => {
    setPage(1);
    setFilters({ ...draftFilters });
  };

  const handleReset = () => {
    setDraftFilters(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setPage(1);
  };

  const handleCreate = async () => {
    setSaveError('');
    if (!createForm.username.trim() || createForm.username.trim().length < 3) {
      setSaveError('账号至少 3 个字符');
      return;
    }
    if (!createForm.password || createForm.password.length < 6) {
      setSaveError('密码至少 6 位');
      return;
    }
    setCreating(true);
    try {
      await createAccount({
        username: createForm.username.trim(),
        password: createForm.password,
        level: createForm.level,
        remark: createForm.remark.trim() || undefined,
      });
      setSaveSuccess(`账号 ${createForm.username.trim()} 创建成功，首次登录需修改密码`);
      setCreateOpen(false);
      setCreateForm({ username: '', password: '', level: 3, remark: '' });
      setPage(1);
      load();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '创建失败');
    } finally {
      setCreating(false);
    }
  };

  const handleAdjustPoints = async () => {
    if (!pointsTarget) return;
    setSaveError('');
    const points = parseFloat(pointsValue);
    if (!Number.isFinite(points) || points === 0) {
      setSaveError('请输入非零数字积分（支持小数，正数增加，负数扣减）');
      return;
    }
    if (Math.round(points * 100) !== points * 100) {
      setSaveError('积分最多支持两位小数');
      return;
    }
    setPointsSaving(true);
    try {
      await adjustPoints(pointsTarget.id, points, pointsRemark.trim() || undefined);
      setSaveSuccess(`已为 ${pointsTarget.username} 调整积分 ${points > 0 ? '+' : ''}${points}`);
      setPointsTarget(null);
      setPointsValue('');
      setPointsRemark('');
      load();
      refresh();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setPointsSaving(false);
    }
  };

  const handleToggleStatus = async (account: AdminUser) => {
    setSaveError('');
    const action = account.status === 1 ? '禁用' : '启用';
    if (!confirm(`确定要${action}账号 ${account.username} 吗？`)) return;
    try {
      await updateAccountStatus(account.id, account.status === 1 ? 0 : 1);
      setSaveSuccess(`账号 ${account.username} 已${action}`);
      load();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '操作失败');
    }
  };

  const inputClass =
    'block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20';
  const labelClass = 'mb-1 block text-xs font-medium text-gray-500';

  usePageHeader({
    title: '代理管理',
    subtitle: '平台主可开通管理员/代理账号，并为代理充值积分',
    right: (
      <button
        onClick={() => { setCreateOpen(true); setSaveError(''); }}
        className="flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover"
      >
        <Plus size={16} />
        开通账号
      </button>
    ),
  });

  return (
    <div className="space-y-6 pb-16">
      {/* Filter bar */}
      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className={labelClass}>账号等级</label>
            <select
              value={draftFilters.level}
              onChange={(e) => setDraftFilters({ ...draftFilters, level: e.target.value })}
              className={inputClass}
            >
              <option value="">全部等级</option>
              <option value="1">平台主</option>
              <option value="2">管理员</option>
              <option value="3">代理</option>
            </select>
          </div>
          <div>
            <label className={labelClass}>账号关键词</label>
            <input
              value={draftFilters.keyword}
              onChange={(e) => setDraftFilters({ ...draftFilters, keyword: e.target.value })}
              placeholder="搜索账号名"
              className={inputClass}
            />
          </div>
        </div>
        <div className="mt-3 flex gap-2">
          <button
            onClick={handleSearch}
            className="flex items-center gap-2 rounded-lg bg-primary px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover"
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

      {saveSuccess && (
        <div className="flex items-start gap-3 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-700">
          <CheckCircle size={20} className="mt-0.5 shrink-0" />
          <span>{saveSuccess}</span>
          <button onClick={() => setSaveSuccess('')} className="ml-auto shrink-0">
            <X size={16} />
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
                <div className="h-4 w-24 rounded bg-gray-200" />
                <div className="h-4 w-24 rounded bg-gray-200" />
              </div>
            ))}
          </div>
        </div>
      )}

      {!loading && !error && data.length === 0 && (
        <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-200 bg-white py-16 text-center">
          <Users className="h-12 w-12 text-gray-300" />
          <h3 className="mt-4 text-lg font-medium text-gray-500">暂无账号</h3>
          <p className="mt-1 text-sm text-gray-400">点击右上角按钮开通账号</p>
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
                  <th className="px-4 py-3 font-medium text-gray-500">等级</th>
                  <th className="px-4 py-3 font-medium text-gray-500">积分</th>
                  <th className="px-4 py-3 font-medium text-gray-500">状态</th>
                  <th className="px-4 py-3 font-medium text-gray-500">最后登录</th>
                  <th className="px-4 py-3 font-medium text-gray-500">备注</th>
                  <th className="px-4 py-3 font-medium text-gray-500">操作</th>
                </tr>
              </thead>
              <tbody>
                {data.map((account) => (
                  <tr key={account.id} className="border-b border-gray-100 transition-colors hover:bg-gray-50">
                    <td className="px-4 py-3 text-gray-500">{account.id}</td>
                    <td className="px-4 py-3">
                      <span className="font-medium text-gray-900">{account.username}</span>
                      {me && account.id === me.id && (
                        <span className="ml-2 rounded bg-primary-light px-1.5 py-0.5 text-xs text-primary">当前</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${levelColor[account.level] || 'bg-gray-100 text-gray-700'}`}>
                        {LEVEL_LABELS[account.level]}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-1 font-medium text-gray-900">
                        <Coins size={14} className="text-amber-500" />
                        {account.points}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        account.status === 1 ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                      }`}>
                        {account.status === 1 ? '正常' : '已禁用'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {account.lastLoginAt
                        ? new Date(account.lastLoginAt).toLocaleString('zh-CN')
                        : <span className="text-gray-400">从未登录</span>}
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      <span className="block max-w-[160px] truncate" title={account.remark || ''}>
                        {account.remark || <span className="text-gray-400">-</span>}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1 whitespace-nowrap">
                        <button
                          onClick={() => { setPointsTarget(account); setPointsValue(''); setPointsRemark(''); setSaveError(''); }}
                          className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-primary-light transition-colors"
                        >
                          <Coins size={14} />
                          调整积分
                        </button>
                        {me && account.id !== me.id && account.level !== 1 && (
                          <button
                            onClick={() => handleToggleStatus(account)}
                            className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                              account.status === 1
                                ? 'text-red-600 hover:bg-red-50'
                                : 'text-green-600 hover:bg-green-50'
                            }`}
                          >
                            {account.status === 1 ? <PowerOff size={14} /> : <Power size={14} />}
                            {account.status === 1 ? '禁用' : '启用'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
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

      {/* Create modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900">
                <UserPlus size={18} className="text-primary" />
                开通账号
              </h2>
              <button onClick={() => setCreateOpen(false)} className="text-gray-400 hover:text-gray-600">
                <X size={20} />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className={labelClass}>账号</label>
                <input
                  value={createForm.username}
                  onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })}
                  placeholder="至少 3 个字符"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>初始密码</label>
                <input
                  type="text"
                  value={createForm.password}
                  onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                  placeholder="至少 6 位，首次登录需修改"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>账号等级</label>
                <select
                  value={createForm.level}
                  onChange={(e) => setCreateForm({ ...createForm, level: Number(e.target.value) as 2 | 3 })}
                  className={inputClass}
                >
                  <option value="2">管理员（可管理应用/卡密/查看日志）</option>
                  <option value="3">代理（按积分开卡，只能看自己的卡）</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>备注（可选）</label>
                <input
                  value={createForm.remark}
                  onChange={(e) => setCreateForm({ ...createForm, remark: e.target.value })}
                  placeholder="备注信息"
                  className={inputClass}
                />
              </div>
              {saveError && (
                <div className="flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                  <AlertCircle size={16} className="mt-0.5 shrink-0" />
                  <span>{saveError}</span>
                </div>
              )}
              <div className="flex gap-3 pt-1">
                <button
                  onClick={() => setCreateOpen(false)}
                  className="flex-1 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  取消
                </button>
                <button
                  onClick={handleCreate}
                  disabled={creating}
                  className="flex-1 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover disabled:opacity-60"
                >
                  {creating ? '创建中...' : '创建账号'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Adjust points modal */}
      {pointsTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900">
                <Coins size={18} className="text-amber-500" />
                调整积分
              </h2>
              <button onClick={() => setPointsTarget(null)} className="text-gray-400 hover:text-gray-600">
                <X size={20} />
              </button>
            </div>
            <div className="mb-4 rounded-lg bg-gray-50 p-3 text-sm">
              <span className="text-gray-500">账号：</span>
              <span className="font-medium text-gray-900">{pointsTarget.username}</span>
              <span className="mx-2 text-gray-300">|</span>
              <span className="text-gray-500">当前积分：</span>
              <span className="font-medium text-amber-600">{pointsTarget.points}</span>
            </div>
            <div className="space-y-4">
              <div>
                <label className={labelClass}>调整数量</label>
                <input
                  type="number"
                  step="0.01"
                  value={pointsValue}
                  onChange={(e) => setPointsValue(e.target.value)}
                  placeholder="正数增加，负数扣减（支持小数）"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>备注（可选）</label>
                <input
                  value={pointsRemark}
                  onChange={(e) => setPointsRemark(e.target.value)}
                  placeholder="如：充值/扣回"
                  className={inputClass}
                />
              </div>
              {saveError && (
                <div className="flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                  <AlertCircle size={16} className="mt-0.5 shrink-0" />
                  <span>{saveError}</span>
                </div>
              )}
              <div className="flex gap-3 pt-1">
                <button
                  onClick={() => setPointsTarget(null)}
                  className="flex-1 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  取消
                </button>
                <button
                  onClick={handleAdjustPoints}
                  disabled={pointsSaving}
                  className="flex-1 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover disabled:opacity-60"
                >
                  {pointsSaving ? '处理中...' : '确认调整'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
