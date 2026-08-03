import { useEffect, useState, useMemo } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  flexRender,
  createColumnHelper,
  type RowData,
} from '@tanstack/react-table';

// 列元信息扩展：hideOnMobile 标记的列在手机端（<md）隐藏，仅桌面端显示
declare module '@tanstack/react-table' {
  interface ColumnMeta<TData extends RowData, TValue> {
    hideOnMobile?: boolean;
  }
}
import {
  Package,
  Plus,
  AlertCircle,
  X,
  CheckCircle,
  QrCode,
  Copy,
  Settings,
  Trash2,
  Search,
  RotateCcw,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { getApps, createApp, updateApp, deleteApp, resetAppSecret, type AppFilters, type AppPayload } from '../api';
import type { App } from '../types';
import { useAuth } from '../auth';
import { usePageHeader } from '../components/page-header';
import { usePageRefresh } from '../hooks/usePageRefresh';

const columnHelper = createColumnHelper<App>();

interface AppFormState {
  name: string;
  platform: string;
  status: number;
  remark: string;
  availableStartDate: string;
  availableEndDate: string;
  verifyCode: string;
  limitOnline: boolean;
  onlineLimit: string;
  trialEnabled: boolean;
  trialHours: string;
  trialAllowFree: boolean;
  minVersion: string;
  announcement: string;
  signMode: 'dual' | 'compatible' | 'forced';
  kickOldDevice: boolean;
  dayPoints: string;
  weekPoints: string;
  monthPoints: string;
  quarterPoints: string;
  halfYearPoints: string;
  yearPoints: string;
  permanentPoints: string;
}

const EMPTY_FILTERS: AppFilters = {
  platform: '',
  name: '',
  status: '',
  remark: '',
  availableStartFrom: '',
  availableStartTo: '',
  availableEndFrom: '',
  availableEndTo: '',
};

const EMPTY_FORM: AppFormState = {
  name: '',
  platform: '',
  status: 1,
  remark: '',
  availableStartDate: '',
  availableEndDate: '',
  verifyCode: '',
  limitOnline: false,
  onlineLimit: '',
  trialEnabled: false,
  trialHours: '',
  trialAllowFree: false,
  minVersion: '',
  announcement: '',
  signMode: 'dual',
  kickOldDevice: false,
  dayPoints: '',
  weekPoints: '',
  monthPoints: '',
  quarterPoints: '',
  halfYearPoints: '',
  yearPoints: '',
  permanentPoints: '',
};

const SIGN_MODES: { value: AppFormState['signMode']; label: string; desc: string }[] = [
  { value: 'dual', label: '双模式兼容', desc: '推荐，自动识别客户端（签名/明文均可）' },
  { value: 'compatible', label: '兼容模式', desc: '同时支持签名与明文两种方式' },
  { value: 'forced', label: '强制签名', desc: '只接受签名方式，明文密钥请求会被拒绝' },
];

function getPageItems(current: number, total: number): (number | '…')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set<number>(
    [1, total, current - 2, current - 1, current, current + 1, current + 2].filter(
      (p) => p >= 1 && p <= total
    )
  );
  const sorted = [...pages].sort((a, b) => a - b);
  const result: (number | '…')[] = [];
  let prev = 0;
  for (const p of sorted) {
    if (prev && p - prev > 1) result.push('…');
    result.push(p);
    prev = p;
  }
  return result;
}

function formatDate(v: string | null | undefined): string {
  if (!v) return '';
  return new Date(v).toLocaleDateString('zh-CN');
}

export default function Apps() {
  const [data, setData] = useState<App[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [jumpPage, setJumpPage] = useState('');
  const [draftFilters, setDraftFilters] = useState<AppFilters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<AppFilters>(EMPTY_FILTERS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<App | null>(null);
  const [form, setForm] = useState<AppFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [createdResult, setCreatedResult] = useState<{ name: string; appId: string; appSecret: string } | null>(null);
  const [resetResult, setResetResult] = useState<{ name: string; appId: string; appSecret: string } | null>(null);
  const [qrApp, setQrApp] = useState<App | null>(null);
  const { admin } = useAuth();
  const isManager = (admin?.level ?? 3) <= 2;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getApps(page, pageSize, filters);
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

  const updateDraft = (key: keyof AppFilters, value: string) => {
    setDraftFilters((prev) => ({ ...prev, [key]: value }));
  };

  const handleSearch = () => {
    setPage(1);
    setFilters({ ...draftFilters });
  };

  const handleReset = () => {
    setDraftFilters(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setPage(1);
  };

  const hasFilters = Object.values(filters).some((v) => v);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setSaveError('');
    setModalOpen(true);
  };

  const openEdit = (app: App) => {
    setEditing(app);
    setForm({
      name: app.name,
      platform: app.platform || '',
      status: app.status,
      remark: app.remark || '',
      availableStartDate: app.availableStartDate ? app.availableStartDate.slice(0, 10) : '',
      availableEndDate: app.availableEndDate ? app.availableEndDate.slice(0, 10) : '',
      verifyCode: app.verifyCode || '',
      limitOnline: Boolean(app.limitOnline),
      onlineLimit: String(app.onlineLimit || ''),
      trialEnabled: Boolean(app.trialEnabled),
      trialHours: String(app.trialHours || ''),
      trialAllowFree: Boolean(app.trialAllowFree),
      minVersion: app.minVersion || '',
      announcement: app.announcement || '',
      signMode: app.signMode || 'dual',
      kickOldDevice: Boolean(app.kickOldDevice),
      dayPoints: String(app.dayPoints ?? ''),
      weekPoints: String(app.weekPoints ?? ''),
      monthPoints: String(app.monthPoints ?? ''),
      quarterPoints: String(app.quarterPoints ?? ''),
      halfYearPoints: String(app.halfYearPoints ?? ''),
      yearPoints: String(app.yearPoints ?? ''),
      permanentPoints: String(app.permanentPoints ?? ''),
    });
    setSaveError('');
    setModalOpen(true);
  };

  const buildPayload = (): AppPayload => ({
    name: form.name.trim(),
    platform: form.platform.trim() || undefined,
    status: form.status,
    remark: form.remark.trim() || undefined,
    availableStartDate: form.availableStartDate || null,
    availableEndDate: form.availableEndDate || null,
    limitOnline: form.limitOnline,
    onlineLimit: form.limitOnline ? Number(form.onlineLimit) || 0 : 0,
    verifyCode: form.verifyCode.trim() || undefined,
    trialEnabled: form.trialEnabled,
    trialHours: form.trialEnabled ? Number(form.trialHours) || 0 : 0,
    trialAllowFree: form.trialAllowFree,
    minVersion: form.minVersion.trim() || undefined,
    announcement: form.announcement.trim() || undefined,
    signMode: form.signMode,
    kickOldDevice: form.kickOldDevice,
    dayPoints: form.dayPoints ? Number(form.dayPoints) || 0 : 0,
    weekPoints: form.weekPoints ? Number(form.weekPoints) || 0 : 0,
    monthPoints: form.monthPoints ? Number(form.monthPoints) || 0 : 0,
    quarterPoints: form.quarterPoints ? Number(form.quarterPoints) || 0 : 0,
    halfYearPoints: form.halfYearPoints ? Number(form.halfYearPoints) || 0 : 0,
    yearPoints: form.yearPoints ? Number(form.yearPoints) || 0 : 0,
    permanentPoints: form.permanentPoints ? Number(form.permanentPoints) || 0 : 0,
  });

  const handleSave = async () => {
    setSaveError('');
    if (!form.name.trim()) {
      setSaveError('软件名称不能为空');
      return;
    }
    if (form.availableStartDate && form.availableEndDate && form.availableStartDate > form.availableEndDate) {
      setSaveError('应用可用起始日期不能晚于截止日期');
      return;
    }
    setSaving(true);
    try {
      const payload = buildPayload();
      if (editing) {
        await updateApp(editing.id, payload);
        setSaveSuccess('应用保存成功');
        setModalOpen(false);
      } else {
        const res = await createApp(payload);
        setCreatedResult({ name: res.name, appId: res.appId, appSecret: res.appSecret });
        setSaveSuccess('应用创建成功');
        setModalOpen(false);
      }
      setPage(1);
      load();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (app: App) => {
    if (!confirm(`确定要删除应用"${app.name}"吗？删除后其卡密将无法使用。`)) return;
    try {
      await deleteApp(app.id);
      setSaveSuccess('应用已删除');
      load();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleResetSecret = async (app: App) => {
    if (!confirm(`确定要重置应用"${app.name}"的 AppSecret 吗？重置后旧密钥立即失效，客户端需更新为新密钥。`)) return;
    try {
      const res = await resetAppSecret(app.id);
      setResetResult({ name: app.name, appId: app.appId, appSecret: res.appSecret });
      setSaveSuccess('密钥已重置，签名鉴权已启用');
      load();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '重置失败');
    }
  };

  const copyToClipboard = async (text: string) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        setSaveSuccess('已复制到剪贴板');
        return;
      }
      // HTTP（非安全上下文）兜底：临时 textarea + execCommand
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (!ok) throw new Error('复制命令执行失败');
      setSaveSuccess('已复制到剪贴板');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '复制失败');
    }
  };

  const columns = useMemo(
    () => [
      columnHelper.accessor('platform', {
        header: '发布平台',
        meta: { hideOnMobile: true },
        cell: (info) => info.getValue() || <span className="text-gray-400">-</span>,
      }),
      columnHelper.accessor('name', {
        header: '应用名称',
        cell: (info) => <span className="font-medium text-gray-900">{info.getValue()}</span>,
      }),
      columnHelper.accessor('status', {
        header: '应用状态',
        cell: (info) => {
          const s = info.getValue();
          return (
            <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${
              s === 1 ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
            }`}>
              {s === 1 ? '可用' : '禁用'}
            </span>
          );
        },
      }),
      columnHelper.accessor('availableStartDate', {
        header: '应用可用日期',
        cell: (info) => {
          const row = info.row.original;
          if (!row.availableStartDate && !row.availableEndDate) return <span className="text-gray-400">不限</span>;
          return (
            <span className="text-sm text-gray-600 whitespace-nowrap">
              {formatDate(row.availableStartDate) || '?'} ~ {formatDate(row.availableEndDate) || '不限'}
            </span>
          );
        },
      }),
      columnHelper.accessor('verifyCode', {
        header: '收费验证代码',
        meta: { hideOnMobile: true },
        cell: (info) => info.getValue() || <span className="text-gray-400">-</span>,
      }),
      columnHelper.accessor('limitOnline', {
        header: '是否限制在线数',
        meta: { hideOnMobile: true },
        cell: (info) => (
          <span className="text-sm text-gray-700">{info.getValue() ? '是' : '否'}</span>
        ),
      }),
      columnHelper.accessor('onlineLimit', {
        header: '在线用户上限',
        meta: { hideOnMobile: true },
        cell: (info) => {
          const row = info.row.original;
          return <span className="text-sm text-gray-700">{row.limitOnline ? row.onlineLimit : '不限'}</span>;
        },
      }),
      columnHelper.accessor('signEnabled', {
        header: '签名鉴权',
        cell: (info) =>
          info.getValue() ? (
            <span className="inline-block rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700">已启用</span>
          ) : (
            <span className="inline-block rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-500" title="在编辑弹窗中点击「重置密钥」后启用签名鉴权">未启用</span>
          ),
      }),
      columnHelper.accessor('remark', {
        header: '应用备注',
        meta: { hideOnMobile: true },
        cell: (info) => (
          <span className="block max-w-[160px] truncate text-sm text-gray-600" title={info.getValue() || ''}>
            {info.getValue() || <span className="text-gray-400">-</span>}
          </span>
        ),
      }),
      columnHelper.display({
        id: 'qr',
        header: '工具二维码',
        cell: (info) => (
          <button
            onClick={() => setQrApp(info.row.original)}
            className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-primary transition-colors"
            title="查看工具二维码"
          >
            <QrCode size={16} />
          </button>
        ),
      }),
      columnHelper.display({
        id: 'actions',
        header: '操作',
        cell: (info) => {
          const app = info.row.original;
          return (
            <div className="flex items-center gap-1 whitespace-nowrap">
              {isManager && (
                <button
                  onClick={() => openEdit(app)}
                  className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-primary-light transition-colors"
                >
                  <Settings size={14} />
                  设置
                </button>
              )}
              {isManager && (
                <button
                  onClick={() => handleDelete(app)}
                  className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 transition-colors"
                >
                  <Trash2 size={14} />
                  删除
                </button>
              )}
            </div>
          );
        },
      }),
    ],
    [isManager]
  );

  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const pageItems = getPageItems(page, totalPages);
  const inputClass = 'block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20';
  const labelClass = 'mb-1 block text-xs font-medium text-gray-500';

  const handleJump = () => {
    const p = parseInt(jumpPage, 10);
    if (Number.isFinite(p) && p >= 1 && p <= totalPages) {
      setPage(p);
      setJumpPage('');
    }
  };

  usePageHeader({
    title: '应用管理',
    subtitle: '管理应用与代理积分价',
    right: isManager && (
      <button
        onClick={openCreate}
        className="flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover"
      >
        <Plus size={16} />
        添加应用
      </button>
    ),
  });

  return (
    <div className="space-y-6 pb-16">
      {/* Filter bar */}
      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className={labelClass}>发布平台</label>
            <input
              value={draftFilters.platform}
              onChange={(e) => updateDraft('platform', e.target.value)}
              placeholder="请输入发布平台"
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>应用名称</label>
            <input
              value={draftFilters.name}
              onChange={(e) => updateDraft('name', e.target.value)}
              placeholder="请输入应用名称"
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>是否启用</label>
            <select
              value={draftFilters.status}
              onChange={(e) => updateDraft('status', e.target.value)}
              className={inputClass}
            >
              <option value="">全部</option>
              <option value="1">是</option>
              <option value="0">否</option>
            </select>
          </div>
          <div>
            <label className={labelClass}>应用备注</label>
            <input
              value={draftFilters.remark}
              onChange={(e) => updateDraft('remark', e.target.value)}
              placeholder="请输入应用备注"
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>应用可用起始日期</label>
            <div className="grid gap-1 sm:flex sm:items-center sm:gap-1">
              <input
                type="date"
                value={draftFilters.availableStartFrom}
                onChange={(e) => updateDraft('availableStartFrom', e.target.value)}
                className={inputClass}
              />
              <span className="text-center text-xs text-gray-400 sm:shrink-0">至</span>
              <input
                type="date"
                value={draftFilters.availableStartTo}
                onChange={(e) => updateDraft('availableStartTo', e.target.value)}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className={labelClass}>应用可用截止日期</label>
            <div className="grid gap-1 sm:flex sm:items-center sm:gap-1">
              <input
                type="date"
                value={draftFilters.availableEndFrom}
                onChange={(e) => updateDraft('availableEndFrom', e.target.value)}
                className={inputClass}
              />
              <span className="text-center text-xs text-gray-400 sm:shrink-0">至</span>
              <input
                type="date"
                value={draftFilters.availableEndTo}
                onChange={(e) => updateDraft('availableEndTo', e.target.value)}
                className={inputClass}
              />
            </div>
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

      {/* Error */}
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

      {/* Success */}
      {saveSuccess && (
        <div className="flex items-start gap-3 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-700">
          <CheckCircle size={20} className="mt-0.5 shrink-0" />
          <span>{saveSuccess}</span>
          <button onClick={() => setSaveSuccess('')} className="ml-auto shrink-0">
            <X size={16} />
          </button>
        </div>
      )}

      {/* Skeleton */}
      {loading && (
        <div className="rounded-xl border border-gray-200 bg-white">
          <div className="animate-pulse p-6 space-y-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex gap-4">
                <div className="h-4 w-16 rounded bg-gray-200" />
                <div className="h-4 w-20 rounded bg-gray-200" />
                <div className="h-4 w-16 rounded bg-gray-200" />
                <div className="h-4 w-24 rounded bg-gray-200" />
                <div className="h-4 w-20 rounded bg-gray-200" />
                <div className="h-4 w-16 rounded bg-gray-200" />
                <div className="h-4 w-16 rounded bg-gray-200" />
                <div className="h-4 w-24 rounded bg-gray-200" />
                <div className="h-4 w-8 rounded bg-gray-200" />
                <div className="h-4 w-24 rounded bg-gray-200" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Empty */}
      {!loading && !error && data.length === 0 && (
        <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-200 bg-white py-16 text-center">
          <Package className="h-12 w-12 text-gray-300" />
          <h3 className="mt-4 text-lg font-medium text-gray-500">
            {hasFilters ? '未找到匹配的应用' : '暂无应用'}
          </h3>
          <p className="mt-1 text-sm text-gray-400">
            {hasFilters ? '尝试修改筛选条件' : '点击右上角按钮添加应用'}
          </p>
        </div>
      )}

      {/* Table */}
      {!loading && !error && data.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-left text-sm">
              <thead>
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr key={headerGroup.id} className="border-b border-gray-100 bg-gray-50">
                    {headerGroup.headers.map((header) => (
                      <th
                        key={header.id}
                        className={`px-4 py-3 font-medium text-gray-500 whitespace-nowrap ${
                          header.column.columnDef.meta?.hideOnMobile ? 'hidden md:table-cell' : ''
                        }`}
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map((row) => (
                  <tr key={row.id} className="border-b border-gray-100 transition-colors hover:bg-gray-50">
                    {row.getVisibleCells().map((cell) => (
                      <td
                        key={cell.id}
                        className={`px-4 py-3 text-gray-700 ${
                          cell.column.columnDef.meta?.hideOnMobile ? 'hidden md:table-cell' : ''
                        }`}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-gray-100 bg-white px-4 py-3 text-sm text-gray-500 shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
            <span>共 {total} 条</span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="rounded-lg border border-gray-200 px-3 py-1.5 disabled:opacity-40 hover:bg-gray-50"
              >
                上一页
              </button>
              <span className="px-2 text-xs tabular-nums sm:hidden">{page} / {totalPages}</span>
              <div className="hidden items-center gap-1 sm:flex">
                {pageItems.map((item, idx) =>
                  item === '…' ? (
                    <span key={`dots-${idx}`} className="px-1">…</span>
                  ) : (
                    <button
                      key={item}
                      onClick={() => setPage(item)}
                      className={`min-w-[32px] rounded-lg border px-2 py-1.5 text-center transition-colors ${
                        item === page
                          ? 'border-primary bg-primary text-white'
                          : 'border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      {item}
                    </button>
                  )
                )}
              </div>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                className="rounded-lg border border-gray-200 px-3 py-1.5 disabled:opacity-40 hover:bg-gray-50"
              >
                下一页
              </button>
            </div>
            <div className="hidden items-center gap-2 sm:flex">
              <select
                value={pageSize}
                onChange={(e) => { setPageSize(parseInt(e.target.value, 10)); setPage(1); }}
                className="rounded-lg border border-gray-200 px-2 py-1.5 text-sm"
              >
                {[10, 20, 50, 100].map((n) => (
                  <option key={n} value={n}>{n} 条/页</option>
                ))}
              </select>
              <div className="flex items-center gap-1">
                <span>到第</span>
                <input
                  value={jumpPage}
                  onChange={(e) => setJumpPage(e.target.value.replace(/\D/g, ''))}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleJump(); }}
                  className="w-14 rounded-lg border border-gray-200 px-2 py-1.5 text-center text-sm"
                />
                <span>页</span>
                <button
                  onClick={handleJump}
                  className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm hover:bg-gray-50"
                >
                  确定
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create/Edit modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-2xl max-h-[92vh] overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="max-h-[92vh] overflow-y-auto p-6">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900">{editing ? '编辑软件' : '添加应用'}</h2>
              <button onClick={() => setModalOpen(false)} className="text-gray-400 hover:text-gray-600">
                <X size={20} />
              </button>
            </div>

            <div className="space-y-6">
              {/* 基本信息 */}
              <div>
                <h3 className="mb-3 border-b border-gray-100 pb-2 text-sm font-semibold text-gray-700">基本信息</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className={labelClass}>发布平台</label>
                    <input
                      value={form.platform}
                      onChange={(e) => setForm({ ...form, platform: e.target.value })}
                      placeholder="例如：小精灵"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>软件名称</label>
                    <input
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="请输入软件名称"
                      className={inputClass}
                    />
                  </div>
                  {editing && (
                    <div>
                      <label className={labelClass}>App标识</label>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 rounded-lg bg-gray-50 border border-gray-200 px-3 py-2 text-sm font-mono">
                          {editing.appId}
                        </code>
                        <button
                          onClick={() => copyToClipboard(editing.appId)}
                          className="rounded-lg border border-gray-300 p-2 text-gray-500 hover:bg-gray-50"
                          title="复制"
                        >
                          <Copy size={16} />
                        </button>
                      </div>
                      <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-700">
                        <span className="font-medium">签名鉴权：{editing.signEnabled ? '已启用' : '未启用'}</span>
                        {!editing.signEnabled && (
                          <span> — 重置密钥后自动启用（HMAC 签名验签需要明文密钥）</span>
                        )}
                        <button
                          onClick={() => handleResetSecret(editing)}
                          className="mt-2 flex items-center gap-1 rounded-md bg-amber-500 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-amber-600"
                        >
                          <RotateCcw size={12} />
                          重置密钥
                        </button>
                      </div>
                    </div>
                  )}
                  <div>
                    <label className={labelClass}>是否启用</label>
                    <select
                      value={form.status}
                      onChange={(e) => setForm({ ...form, status: Number(e.target.value) })}
                      className={inputClass}
                    >
                      <option value="1">是</option>
                      <option value="0">否</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>应用可用起始日期</label>
                    <input
                      type="date"
                      value={form.availableStartDate}
                      onChange={(e) => setForm({ ...form, availableStartDate: e.target.value })}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>应用可用截止日期</label>
                    <input
                      type="date"
                      value={form.availableEndDate}
                      onChange={(e) => setForm({ ...form, availableEndDate: e.target.value })}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>收费验证代码（预留）</label>
                    <input
                      value={form.verifyCode}
                      onChange={(e) => setForm({ ...form, verifyCode: e.target.value })}
                      placeholder="平台分发作者使用，暂不生效"
                      className={inputClass}
                    />
                  </div>
                </div>
                <div className="mt-3">
                  <label className={labelClass}>备注说明</label>
                  <textarea
                    value={form.remark}
                    onChange={(e) => setForm({ ...form, remark: e.target.value })}
                    placeholder="请输入备注说明"
                    rows={2}
                    className={inputClass}
                  />
                </div>
              </div>

              {/* 代理积分价 */}
              <div>
                <h3 className="mb-3 border-b border-gray-100 pb-2 text-sm font-semibold text-gray-700">
                  代理积分价
                </h3>
                <p className="mb-3 text-xs text-gray-400">
                  代理开卡时按此价格扣除代理积分，填 0 表示代理不可开该卡型（代理开卡仅限有价格的应用）
                </p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {(
                    [
                      ['dayPoints', '天卡(1天)'],
                      ['weekPoints', '周卡(7天)'],
                      ['monthPoints', '月卡(30天)'],
                      ['quarterPoints', '季卡(90天)'],
                      ['halfYearPoints', '半年卡(180天)'],
                      ['yearPoints', '年卡(365天)'],
                      ['permanentPoints', '10年永久卡(3650天)'],
                    ] as const
                  ).map(([key, label]) => (
                    <div key={key}>
                      <label className={labelClass}>{label}</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={form[key]}
                        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                        placeholder="0 = 代理不可开"
                        className={inputClass}
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* 试用设置 */}
              <div>
                <h3 className="mb-3 border-b border-gray-100 pb-2 text-sm font-semibold text-gray-700">试用设置</h3>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, trialEnabled: !form.trialEnabled })}
                    className="flex w-full items-center justify-between rounded-lg border border-gray-200 px-3 py-2.5 text-left hover:bg-gray-50"
                  >
                    <span className="text-sm font-medium text-gray-700">开启试用</span>
                    <span className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${form.trialEnabled ? 'bg-primary' : 'bg-gray-300'}`}>
                      <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${form.trialEnabled ? 'translate-x-[18px]' : 'translate-x-1'}`} />
                    </span>
                  </button>
                  {form.trialEnabled && (
                    <>
                      <div>
                        <label className={labelClass}>试用时长（小时）</label>
                        <input
                          type="number"
                          min={1}
                          value={form.trialHours}
                          onChange={(e) => setForm({ ...form, trialHours: e.target.value })}
                          placeholder="如24=1天，72=3天"
                          className={inputClass}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, trialAllowFree: !form.trialAllowFree })}
                        className="flex w-full items-center justify-between rounded-lg border border-gray-200 px-3 py-2.5 text-left hover:bg-gray-50"
                      >
                        <span className="text-sm font-medium text-gray-700">允许设备免费试用</span>
                        <span className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${form.trialAllowFree ? 'bg-primary' : 'bg-gray-300'}`}>
                          <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${form.trialAllowFree ? 'translate-x-[18px]' : 'translate-x-1'}`} />
                        </span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* 版本 & 公告 */}
              <div>
                <h3 className="mb-3 border-b border-gray-100 pb-2 text-sm font-semibold text-gray-700">版本&公告</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className={labelClass}>最低版本号</label>
                    <input
                      value={form.minVersion}
                      onChange={(e) => setForm({ ...form, minVersion: e.target.value })}
                      placeholder="留空不限制"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>客户端公告</label>
                    <input
                      value={form.announcement}
                      onChange={(e) => setForm({ ...form, announcement: e.target.value })}
                      placeholder="客户端校验时显示"
                      className={inputClass}
                    />
                  </div>
                </div>
              </div>

              {/* 签名验证模式 */}
              <div>
                <h3 className="mb-3 border-b border-gray-100 pb-2 text-sm font-semibold text-gray-700">签名验证模式</h3>
                <div className="space-y-2">
                  {SIGN_MODES.map((mode) => (
                    <label
                      key={mode.value}
                      className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors ${
                        form.signMode === mode.value
                          ? 'border-primary bg-primary-light/40'
                          : 'border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="signMode"
                        checked={form.signMode === mode.value}
                        onChange={() => setForm({ ...form, signMode: mode.value })}
                        className="mt-0.5 text-primary focus:ring-primary"
                      />
                      <span>
                        <span className="block text-sm font-medium text-gray-700">
                          {mode.label}
                          {mode.value === 'dual' && <span className="ml-1 text-xs font-normal text-gray-400">（推荐）</span>}
                        </span>
                        <span className="block text-xs text-gray-400">{mode.desc}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              {/* 设备策略 & 在线限制 */}
              <div>
                <h3 className="mb-3 border-b border-gray-100 pb-2 text-sm font-semibold text-gray-700">设备策略</h3>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, kickOldDevice: !form.kickOldDevice })}
                    className="flex w-full items-center justify-between rounded-lg border border-gray-200 px-3 py-2.5 text-left hover:bg-gray-50"
                  >
                    <span>
                      <span className="block text-sm font-medium text-gray-700">设备超限顶号</span>
                      <span className="block text-xs text-gray-400">设备满时自动踢掉旧设备</span>
                    </span>
                    <span className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${form.kickOldDevice ? 'bg-primary' : 'bg-gray-300'}`}>
                      <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${form.kickOldDevice ? 'translate-x-[18px]' : 'translate-x-1'}`} />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, limitOnline: !form.limitOnline })}
                    className="flex w-full items-center justify-between rounded-lg border border-gray-200 px-3 py-2.5 text-left hover:bg-gray-50"
                  >
                    <span className="text-sm font-medium text-gray-700">限制在线用户数</span>
                    <span className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${form.limitOnline ? 'bg-primary' : 'bg-gray-300'}`}>
                      <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${form.limitOnline ? 'translate-x-[18px]' : 'translate-x-1'}`} />
                    </span>
                  </button>
                  {form.limitOnline && (
                    <div>
                      <label className={labelClass}>在线用户上限</label>
                      <input
                        type="number"
                        min={1}
                        value={form.onlineLimit}
                        onChange={(e) => setForm({ ...form, onlineLimit: e.target.value })}
                        placeholder="请输入上限人数"
                        className={inputClass}
                      />
                    </div>
                  )}
                </div>
              </div>

              {saveError && (
                <div className="flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                  <AlertCircle size={16} className="mt-0.5 shrink-0" />
                  <span>{saveError}</span>
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="flex-1 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  className="flex-1 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover disabled:opacity-60"
                >
                  {saving ? '保存中...' : '保存'}
                </button>
              </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Created result modal */}
      {createdResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900">创建成功</h2>
              <button onClick={() => setCreatedResult(null)} className="text-gray-400 hover:text-gray-600">
                <X size={20} />
              </button>
            </div>

            <div className="space-y-4">
              <p className="text-sm text-gray-500">
                请妥善保存以下信息，<span className="font-semibold text-red-600">AppSecret 关闭后将不再显示</span>。
              </p>
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">应用名称</label>
                <p className="text-sm font-medium text-gray-900">{createdResult.name}</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">AppID</label>
                <div className="flex items-center gap-2">
                  <code className="flex-1 rounded-lg bg-gray-50 border border-gray-200 px-3 py-2 text-sm font-mono">
                    {createdResult.appId}
                  </code>
                  <button
                    onClick={() => copyToClipboard(createdResult.appId)}
                    className="rounded-lg border border-gray-300 p-2 text-gray-500 hover:bg-gray-50"
                    title="复制"
                  >
                    <Copy size={16} />
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">AppSecret</label>
                <div className="flex items-center gap-2">
                  <code className="flex-1 rounded-lg bg-yellow-50 border border-yellow-200 px-3 py-2 text-sm font-mono break-all">
                    {createdResult.appSecret}
                  </code>
                  <button
                    onClick={() => copyToClipboard(createdResult.appSecret)}
                    className="rounded-lg border border-gray-300 p-2 text-gray-500 hover:bg-gray-50"
                    title="复制"
                  >
                    <Copy size={16} />
                  </button>
                </div>
              </div>
              <button
                onClick={() => setCreatedResult(null)}
                className="w-full rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover"
              >
                我知道了
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset result modal */}
      {resetResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900">密钥重置成功</h2>
              <button onClick={() => setResetResult(null)} className="text-gray-400 hover:text-gray-600">
                <X size={20} />
              </button>
            </div>

            <div className="space-y-4">
              <p className="text-sm text-gray-500">
                新密钥已生效，旧密钥立即失效。请将新密钥更新到客户端，<span className="font-semibold text-red-600">关闭后不再显示</span>。
              </p>
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">应用名称</label>
                <p className="text-sm font-medium text-gray-900">{resetResult.name}</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">AppID</label>
                <div className="flex items-center gap-2">
                  <code className="flex-1 rounded-lg bg-gray-50 border border-gray-200 px-3 py-2 text-sm font-mono">
                    {resetResult.appId}
                  </code>
                  <button
                    onClick={() => copyToClipboard(resetResult.appId)}
                    className="rounded-lg border border-gray-300 p-2 text-gray-500 hover:bg-gray-50"
                    title="复制"
                  >
                    <Copy size={16} />
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">新 AppSecret</label>
                <div className="flex items-center gap-2">
                  <code className="flex-1 rounded-lg bg-yellow-50 border border-yellow-200 px-3 py-2 text-sm font-mono break-all">
                    {resetResult.appSecret}
                  </code>
                  <button
                    onClick={() => copyToClipboard(resetResult.appSecret)}
                    className="rounded-lg border border-gray-300 p-2 text-gray-500 hover:bg-gray-50"
                    title="复制"
                  >
                    <Copy size={16} />
                  </button>
                </div>
              </div>
              <button
                onClick={() => setResetResult(null)}
                className="w-full rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover"
              >
                我知道了
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QR modal */}
      {qrApp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900">工具二维码</h2>
              <button onClick={() => setQrApp(null)} className="text-gray-400 hover:text-gray-600">
                <X size={20} />
              </button>
            </div>

            <div className="flex flex-col items-center space-y-4">
              <div className="rounded-xl border border-gray-200 p-4">
                <QRCodeSVG value={qrApp.appId} size={200} />
              </div>
              <div className="w-full text-center">
                <p className="text-sm text-gray-600">{qrApp.name}</p>
                <div className="mt-2 flex items-center justify-center gap-2">
                  <code className="rounded-lg bg-gray-50 border border-gray-200 px-3 py-1.5 text-sm font-mono">
                    {qrApp.appId}
                  </code>
                  <button
                    onClick={() => copyToClipboard(qrApp.appId)}
                    className="rounded-lg border border-gray-300 p-2 text-gray-500 hover:bg-gray-50"
                    title="复制 AppID"
                  >
                    <Copy size={14} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
