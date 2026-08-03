import { useEffect, useState, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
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
  CreditCard,
  Plus,
  AlertCircle,
  X,
  CheckCircle,
  Eye,
  Download,
  RotateCcw,
  Search,
  Snowflake,
  Flame,
  Clock,
  Layers,
  StickyNote,
  Unlink,
  LogOut,
  Copy,
  Trash2,
} from 'lucide-react';
import {
  getCards,
  createCards,
  batchExportCards,
  batchDisableCards,
  batchEnableCards,
  batchAdjustTime,
  batchSetDeviceLimit,
  batchSetRemark,
  batchUnbind,
  batchKick,
  batchDelete,
  getApps,
  type CardFilters,
} from '../api';
import type { Card, App } from '../types';
import { useAuth } from '../auth';
import { usePageHeader } from '../components/page-header';
import { usePageRefresh } from '../hooks/usePageRefresh';
import { Coins } from 'lucide-react';

const columnHelper = createColumnHelper<Card>();

const CARD_TYPES: Record<string, string> = {
  day: '天卡(1天)',
  week: '周卡(7天)',
  month: '月卡(30天)',
  quarter: '季卡(90天)',
  half_year: '半年卡(180天)',
  year: '年卡(365天)',
  permanent: '永久卡(3650天)',
};

const statusLabel: Record<string, string> = {
  unused: '未使用',
  active: '已激活',
  disabled: '已禁用',
  expired: '已过期',
  merged: '已叠加',
};

const statusColor: Record<string, string> = {
  unused: 'bg-gray-100 text-gray-700',
  active: 'bg-green-100 text-green-700',
  disabled: 'bg-red-100 text-red-700',
  expired: 'bg-orange-100 text-orange-700',
  merged: 'bg-violet-100 text-violet-700',
};

const CARD_POINT_FIELDS: Record<string, keyof App> = {
  day: 'dayPoints',
  week: 'weekPoints',
  month: 'monthPoints',
  quarter: 'quarterPoints',
  half_year: 'halfYearPoints',
  year: 'yearPoints',
  permanent: 'permanentPoints',
};

function appCardPrice(app: App, cardType: string): number {
  if (!cardType) return 0;
  const field = CARD_POINT_FIELDS[cardType];
  return field ? Number(app[field]) || 0 : 0;
}

const EMPTY_FILTERS: CardFilters = {
  appName: '',
  batchNo: '',
  cardCode: '',
  cardType: '',
  status: '',
  remark: '',
  bindStatus: '',
  activatedAtFrom: '',
  activatedAtTo: '',
  expiresAtFrom: '',
  expiresAtTo: '',
};

type BatchModalType = 'adjustTime' | 'deviceLimit' | 'remark' | null;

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

// 备注单元格：单行截断，悬停/点击弹出浮层完整展示（按分号分段换行）
function RemarkCell({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);

  const showTip = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setTip({ x: Math.max(8, Math.min(r.left, window.innerWidth - 340)), y: r.bottom + 8 });
  };

  return (
    <span
      ref={ref}
      className="block max-w-[220px] truncate text-sm text-gray-600"
      onMouseEnter={showTip}
      onMouseLeave={() => setTip(null)}
      onClick={(e) => {
        e.stopPropagation();
        if (tip) setTip(null);
        else showTip();
      }}
    >
      {text}
      {tip && (
        <span
          className="fixed z-50 max-w-[320px] whitespace-pre-line rounded-lg border border-gray-200 bg-gray-900/95 px-3 py-2 text-xs leading-relaxed text-white shadow-xl"
          style={{ left: tip.x, top: tip.y }}
        >
          {text.split('；').join('；\n')}
        </span>
      )}
    </span>
  );
}

export default function Cards() {
  const navigate = useNavigate();
  const [data, setData] = useState<Card[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [jumpPage, setJumpPage] = useState('');
  const [draftFilters, setDraftFilters] = useState<CardFilters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<CardFilters>(EMPTY_FILTERS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [exporting, setExporting] = useState(false);
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchModal, setBatchModal] = useState<BatchModalType>(null);
  const [batchValue, setBatchValue] = useState('');
  const [apps, setApps] = useState<App[]>([]);
  const [createScope, setCreateScope] = useState('single');
  const [createCardType, setCreateCardType] = useState('');
  const [createAppId, setCreateAppId] = useState('');
  const [createQuantity, setCreateQuantity] = useState(1);
  const { admin } = useAuth();
  const isAgent = admin?.level === 3;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getCards(page, pageSize, filters);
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

  const updateDraft = (key: keyof CardFilters, value: string) => {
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

  const openCreate = () => {
    setShowCreate(true);
    setCreateScope('single');
    setCreateCardType('');
    setCreateAppId('');
    setCreateQuantity(1);
    setSaveError('');
    setSaveSuccess('');
    getApps(1, 100).then(res => setApps(res.data || [])).catch(() => setApps([]));
  };

  const hasFilters = Object.values(filters).some((v) => v);

  const columns = useMemo(
    () => [
      columnHelper.accessor('appName', {
        header: '应用名称',
        cell: (info) => {
          const row = info.row.original;
          return row.activationScope === 'multi' ? (
            <span className="inline-block rounded-full px-2.5 py-0.5 text-sm font-medium bg-purple-100 text-purple-700">
              多应用
            </span>
          ) : (
            <span className="inline-block rounded-full px-2.5 py-0.5 text-sm font-medium bg-blue-100 text-blue-700">
              {row.appName || '单应用'}
            </span>
          );
        },
      }),
      columnHelper.accessor('batchNo', {
        header: '订单号',
        meta: { hideOnMobile: true },
        cell: (info) =>
          info.getValue()
            ? <span className="text-xs text-gray-500">{info.getValue()}</span>
            : <span className="text-gray-400">-</span>,
      }),
      columnHelper.accessor('cardType', {
        header: '类型',
        cell: (info) => (
          <span className="text-sm text-gray-700">{CARD_TYPES[info.getValue()] || info.getValue()}</span>
        ),
      }),
      columnHelper.accessor('cardCode', {
        header: '卡密',
        cell: (info) => (
          <code className="rounded bg-gray-100 px-2 py-0.5 text-sm font-mono">
            {info.getValue()}
          </code>
        ),
      }),
      columnHelper.accessor('status', {
        header: '状态',
        cell: (info) => {
          const s = info.getValue();
          return (
            <span className={`inline-block rounded-full px-2.5 py-0.5 text-sm font-medium ${statusColor[s] || ''}`}>
              {statusLabel[s] || s}
            </span>
          );
        },
      }),
      columnHelper.accessor('validDays', {
        header: '时长',
        meta: { hideOnMobile: true },
        cell: (info) => <span className="text-sm text-gray-700">{info.getValue()}天</span>,
      }),
      columnHelper.accessor('deviceLimit', {
        header: '开数',
        meta: { hideOnMobile: true },
        cell: (info) => <span className="text-sm text-gray-700">{info.getValue()}</span>,
      }),
      columnHelper.accessor('activatedAt', {
        header: '激活时间',
        cell: (info) =>
          info.getValue()
            ? <span className="text-sm text-gray-600">{new Date(info.getValue() as string).toLocaleString('zh-CN')}</span>
            : <span className="text-gray-400">-</span>,
      }),
      columnHelper.accessor('expiresAt', {
        header: '到期时间',
        cell: (info) =>
          info.getValue()
            ? <span className="text-sm text-gray-600">{new Date(info.getValue() as string).toLocaleString('zh-CN')}</span>
            : <span className="text-gray-400">-</span>,
      }),
      columnHelper.accessor('remark', {
        header: '备注',
        cell: (info) => {
          const v = info.getValue();
          if (!v) return <span className="text-gray-400">-</span>;
          return <RemarkCell text={v} />;
        },
      }),
      columnHelper.accessor('status', {
        id: 'bindStatus',
        header: '是否绑定',
        meta: { hideOnMobile: true },
        cell: (info) => {
          const s = info.getValue();
          return s === 'unused' ? (
            <span className="inline-block rounded-full px-2.5 py-0.5 text-sm font-medium bg-gray-100 text-gray-600">
              未绑定
            </span>
          ) : (
            <span className="inline-block rounded-full px-2.5 py-0.5 text-sm font-medium bg-green-100 text-green-700">
              已绑定
            </span>
          );
        },
      }),
      columnHelper.display({
        id: 'actions',
        header: '操作',
        cell: (info) => (
          <button
            onClick={() => navigate(`/cards/${info.row.original.id}`)}
            className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-primary-light transition-colors"
          >
            <Eye size={14} />
            详情
          </button>
        ),
      }),
    ],
    [navigate]
  );

  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const selectedIdsArr = useMemo(() => Array.from(selectedIds), [selectedIds]);

  const afterBatch = (msg: string) => {
    setSaveSuccess(msg);
    setSelectedIds(new Set());
    setBatchModal(null);
    setBatchValue('');
    load();
  };

  const runConfirmAction = async (
    action: string,
    fn: (ids: number[]) => Promise<unknown>
  ) => {
    if (selectedIdsArr.length === 0) return;
    if (!confirm(`确定对选中的 ${selectedIdsArr.length} 张卡密执行"${action}"操作吗？`)) return;
    setBatchLoading(true);
    try {
      await fn(selectedIdsArr);
      afterBatch(`批量${action}成功`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBatchLoading(false);
    }
  };

  const handleBatchCopy = async () => {
    const codes = data.filter((c) => selectedIds.has(c.id)).map((c) => c.cardCode);
    if (codes.length === 0) return;
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setSaveSuccess(`已复制 ${codes.length} 个卡密到剪贴板`);
      setSelectedIds(new Set());
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '复制失败');
    }
  };

  const handleBatchModalSubmit = async () => {
    if (selectedIdsArr.length === 0 || !batchModal) return;
    setBatchLoading(true);
    setSaveError('');
    try {
      if (batchModal === 'adjustTime') {
        const days = parseInt(batchValue, 10);
        if (!Number.isFinite(days) || days === 0) {
          throw new Error('请输入有效的天数（正数延长，负数缩短）');
        }
        await batchAdjustTime(selectedIdsArr, days);
        afterBatch('批量调整时间成功');
      } else if (batchModal === 'deviceLimit') {
        const limit = parseInt(batchValue, 10);
        if (!Number.isInteger(limit) || limit < 1) {
          throw new Error('开数必须为正整数');
        }
        await batchSetDeviceLimit(selectedIdsArr, limit);
        afterBatch('批量设置开数成功');
      } else {
        await batchSetRemark(selectedIdsArr, batchValue);
        afterBatch('批量设置备注成功');
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBatchLoading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaveError('');
    const form = new FormData(e.currentTarget);
    const cardType = form.get('cardType') as string;
    const activationScope = form.get('activationScope') as string;
    const appIdStr = form.get('appId') as string;
    const quantity = parseInt(form.get('quantity') as string, 10);
    const deviceLimitStr = form.get('deviceLimit') as string;
    const remark = form.get('remark') as string;

    if (!cardType || quantity < 1) {
      setSaveError('请选择卡密类型并填写数量');
      return;
    }
    if (isAgent && !createAppId) {
      setSaveError('代理开卡必须选择应用');
      return;
    }

    setSaving(true);
    try {
      const res = await createCards({
        cardType,
        activationScope: isAgent ? 'single' : activationScope,
        appId: (isAgent ? createAppId : (activationScope === 'single' && appIdStr ? appIdStr : ''))
          ? parseInt(isAgent ? createAppId : appIdStr, 10)
          : undefined,
        quantity,
        deviceLimit: deviceLimitStr ? parseInt(deviceLimitStr, 10) : undefined,
        remark: remark || undefined,
      });
      let msg = res.batchNo
        ? `成功创建 ${quantity} 个卡密，订单号：${res.batchNo}`
        : `成功创建 ${quantity} 个卡密`;
      if (res.pointsDeducted > 0) {
        msg += `，消耗积分 ${res.pointsDeducted}，剩余 ${res.pointsBalance}`;
      }
      setSaveSuccess(msg);
      setShowCreate(false);
      setPage(1);
      load();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '创建失败');
    } finally {
      setSaving(false);
    }
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === data.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(data.map((d) => d.id)));
    }
  };

  const handleExport = async () => {
    if (selectedIdsArr.length === 0) return;
    setExporting(true);
    try {
      const res = await batchExportCards(selectedIdsArr);
      if (res.downloadUrl) {
        window.open(res.downloadUrl, '_blank');
        setSaveSuccess('导出成功');
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '导出失败');
    } finally {
      setExporting(false);
    }
  };

  const pageItems = getPageItems(page, totalPages);

  const openBatchModal = (type: Exclude<BatchModalType, null>) => {
    setBatchValue('');
    setSaveError('');
    setBatchModal(type);
  };

  usePageHeader({
    title: '卡密管理',
    subtitle: '卡密创建、导出与状态管理',
    right: (
      <div className="flex items-center gap-2">
        {!isAgent && selectedIds.size > 0 && (
          <button
            onClick={handleExport}
            disabled={exporting}
            className="flex items-center gap-2 rounded-lg border border-gray-300 px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            <Download size={15} />
            {exporting ? '导出中...' : `导出(${selectedIds.size})`}
          </button>
        )}
        <button
          onClick={openCreate}
          className="flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover"
        >
          <Plus size={16} />
          创建卡密
        </button>
      </div>
    ),
  }, [selectedIds, exporting]);

  const inputClass = 'block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20';
  const labelClass = 'mb-1 block text-xs font-medium text-gray-500';
  const batchBtnClass = 'flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50';
  const dangerBtnClass = 'flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50';

  return (
    <div className="space-y-6 pb-16">
      {/* Filter bar */}
      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className={labelClass}>应用名称</label>
            <input
              value={draftFilters.appName}
              onChange={(e) => updateDraft('appName', e.target.value)}
              placeholder="请输入完整应用名称"
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>订单号</label>
            <input
              value={draftFilters.batchNo}
              onChange={(e) => updateDraft('batchNo', e.target.value)}
              placeholder="请输入完整订单号"
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>卡密</label>
            <input
              value={draftFilters.cardCode}
              onChange={(e) => updateDraft('cardCode', e.target.value)}
              placeholder="请输入完整卡密"
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>注册码类型</label>
            <select
              value={draftFilters.cardType}
              onChange={(e) => updateDraft('cardType', e.target.value)}
              className={inputClass}
            >
              <option value="">全部类型</option>
              {Object.entries(CARD_TYPES).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>状态</label>
            <select
              value={draftFilters.status}
              onChange={(e) => updateDraft('status', e.target.value)}
              className={inputClass}
            >
              <option value="">全部</option>
              {Object.entries(statusLabel).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>备注</label>
            <input
              value={draftFilters.remark}
              onChange={(e) => updateDraft('remark', e.target.value)}
              placeholder="请输入备注"
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>绑定状态</label>
            <select
              value={draftFilters.bindStatus}
              onChange={(e) => updateDraft('bindStatus', e.target.value)}
              className={inputClass}
            >
              <option value="">全部</option>
              <option value="bound">已绑定</option>
              <option value="unbound">未绑定</option>
            </select>
          </div>
          <div>
            <label className={labelClass}>激活时间</label>
            <div className="grid gap-1 sm:flex sm:items-center sm:gap-1">
              <input
                type="date"
                value={draftFilters.activatedAtFrom}
                onChange={(e) => updateDraft('activatedAtFrom', e.target.value)}
                className={inputClass}
              />
              <span className="text-center text-xs text-gray-400 sm:shrink-0">至</span>
              <input
                type="date"
                value={draftFilters.activatedAtTo}
                onChange={(e) => updateDraft('activatedAtTo', e.target.value)}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className={labelClass}>到期时间</label>
            <div className="grid gap-1 sm:flex sm:items-center sm:gap-1">
              <input
                type="date"
                value={draftFilters.expiresAtFrom}
                onChange={(e) => updateDraft('expiresAtFrom', e.target.value)}
                className={inputClass}
              />
              <span className="text-center text-xs text-gray-400 sm:shrink-0">至</span>
              <input
                type="date"
                value={draftFilters.expiresAtTo}
                onChange={(e) => updateDraft('expiresAtTo', e.target.value)}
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

      {/* Batch action bar */}
      {!isAgent && selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary-light/50 p-3">
          <span className="text-sm font-medium text-primary">已选 {selectedIds.size} 张</span>
          <div className="mx-1 h-5 w-px bg-gray-300" />
          <button onClick={() => runConfirmAction('冻结', batchDisableCards)} disabled={batchLoading} className={batchBtnClass}>
            <Snowflake size={14} /> 批量冻结
          </button>
          <button onClick={() => runConfirmAction('解冻', batchEnableCards)} disabled={batchLoading} className={batchBtnClass}>
            <Flame size={14} /> 批量解冻
          </button>
          <button onClick={() => openBatchModal('adjustTime')} disabled={batchLoading} className={batchBtnClass}>
            <Clock size={14} /> 批量调整时间
          </button>
          <button onClick={() => openBatchModal('deviceLimit')} disabled={batchLoading} className={batchBtnClass}>
            <Layers size={14} /> 批量设置开数
          </button>
          <button onClick={() => openBatchModal('remark')} disabled={batchLoading} className={batchBtnClass}>
            <StickyNote size={14} /> 批量备注
          </button>
          <button onClick={() => runConfirmAction('解绑', batchUnbind)} disabled={batchLoading} className={batchBtnClass}>
            <Unlink size={14} /> 批量解绑
          </button>
          <button onClick={() => runConfirmAction('强制下线', batchKick)} disabled={batchLoading} className={batchBtnClass}>
            <LogOut size={14} /> 批量强制下线
          </button>
          <button onClick={handleBatchCopy} disabled={batchLoading} className={batchBtnClass}>
            <Copy size={14} /> 批量复制注册码
          </button>
          <button onClick={() => runConfirmAction('删除', batchDelete)} disabled={batchLoading} className={dangerBtnClass}>
            <Trash2 size={14} /> 批量删除
          </button>
          <button
            onClick={() => setSelectedIds(new Set())}
            className="ml-auto flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-gray-500 hover:bg-gray-100"
          >
            <X size={14} /> 取消选择
          </button>
        </div>
      )}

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
                <div className="h-4 w-24 rounded bg-gray-200" />
                <div className="h-4 w-20 rounded bg-gray-200" />
                <div className="h-4 w-16 rounded bg-gray-200" />
                <div className="h-4 w-16 rounded bg-gray-200" />
                <div className="h-4 w-16 rounded bg-gray-200" />
                <div className="h-4 w-24 rounded bg-gray-200" />
                <div className="h-4 w-24 rounded bg-gray-200" />
                <div className="h-4 w-24 rounded bg-gray-200" />
                <div className="h-4 w-16 rounded bg-gray-200" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Empty */}
      {!loading && !error && data.length === 0 && (
        <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-200 bg-white py-16 text-center">
          <CreditCard className="h-12 w-12 text-gray-300" />
          <h3 className="mt-4 text-lg font-medium text-gray-500">
            {hasFilters ? '未找到匹配的卡密' : '暂无卡密'}
          </h3>
          <p className="mt-1 text-sm text-gray-400">
            {hasFilters ? '尝试修改筛选条件' : '点击右上角按钮创建卡密'}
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
                    <th className="px-4 py-3 w-10">
                      <input
                        type="checkbox"
                        checked={selectedIds.size === data.length && data.length > 0}
                        onChange={toggleSelectAll}
                        className="rounded border-gray-300 text-primary focus:ring-primary"
                      />
                    </th>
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
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(row.original.id)}
                        onChange={() => toggleSelect(row.original.id)}
                        className="rounded border-gray-300 text-primary focus:ring-primary"
                      />
                    </td>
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
                className="rounded-lg border border-gray-200 px-2 py-1.5"
              >
                {[10, 20, 50, 100].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
              <span>条/页</span>
              <span>到第</span>
              <input
                type="number"
                min={1}
                max={totalPages}
                value={jumpPage}
                onChange={(e) => setJumpPage(e.target.value)}
                className="w-16 rounded-lg border border-gray-200 px-2 py-1.5 text-center"
              />
              <span>页</span>
              <button
                onClick={() => {
                  const p = parseInt(jumpPage, 10);
                  if (p >= 1 && p <= totalPages) setPage(p);
                  setJumpPage('');
                }}
                className="rounded-lg border border-gray-200 px-3 py-1.5 hover:bg-gray-50"
              >
                确定
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch modal */}
      {batchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900">
                {batchModal === 'adjustTime' && '批量调整时间'}
                {batchModal === 'deviceLimit' && '批量设置开数'}
                {batchModal === 'remark' && '批量设置备注'}
              </h2>
              <button onClick={() => setBatchModal(null)} className="text-gray-400 hover:text-gray-600">
                <X size={20} />
              </button>
            </div>
            <p className="mb-3 text-sm text-gray-500">已选 {selectedIdsArr.length} 张卡密</p>
            {batchModal === 'adjustTime' && (
              <input
                type="number"
                value={batchValue}
                onChange={(e) => setBatchValue(e.target.value)}
                placeholder="天数（正数延长，负数缩短）"
                className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            )}
            {batchModal === 'deviceLimit' && (
              <input
                type="number"
                min={1}
                value={batchValue}
                onChange={(e) => setBatchValue(e.target.value)}
                placeholder="开数（设备限制数）"
                className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            )}
            {batchModal === 'remark' && (
              <input
                value={batchValue}
                onChange={(e) => setBatchValue(e.target.value)}
                placeholder="备注内容"
                className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            )}
            {saveError && batchModal && (
              <div className="mt-3 flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
                <span>{saveError}</span>
              </div>
            )}
            <div className="mt-4 flex gap-3">
              <button
                onClick={() => setBatchModal(null)}
                className="flex-1 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={handleBatchModalSubmit}
                disabled={batchLoading}
                className="flex-1 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover disabled:opacity-60"
              >
                {batchLoading ? '处理中...' : '确定'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900">创建卡密</h2>
              <button onClick={() => setShowCreate(false)} className="text-gray-400 hover:text-gray-600">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">卡密类型</label>
                <select
                  name="cardType"
                  required
                  value={createCardType}
                  onChange={(e) => setCreateCardType(e.target.value)}
                  className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                >
                  <option value="">请选择卡密类型</option>
                  {Object.entries(CARD_TYPES).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
              {!isAgent && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">激活范围</label>
                  <select
                    name="activationScope"
                    required
                    value={createScope}
                    onChange={(e) => setCreateScope(e.target.value)}
                    className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  >
                    <option value="single">单应用</option>
                    <option value="multi">多应用</option>
                  </select>
                </div>
              )}
              {(createScope === 'single' || isAgent) && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    选择应用{isAgent && <span className="text-red-500">（必选）</span>}
                  </label>
                  <select
                    name="appId"
                    required={isAgent}
                    value={createAppId}
                    onChange={(e) => setCreateAppId(e.target.value)}
                    className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  >
                    <option value="">请选择应用</option>
                    {apps.map((app) => (
                      <option key={app.id} value={app.id}>
                        {app.name}{isAgent && createCardType && appCardPrice(app, createCardType) > 0
                          ? `（${appCardPrice(app, createCardType)}积分/张）`
                          : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">数量</label>
                <input
                  name="quantity"
                  type="number"
                  min={1}
                  max={1000}
                  value={createQuantity}
                  onChange={(e) => setCreateQuantity(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">开数（设备限制，可选）</label>
                <input
                  name="deviceLimit"
                  type="number"
                  min={1}
                  placeholder="默认 1"
                  className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">备注（可选）</label>
                <input
                  name="remark"
                  placeholder="备注信息"
                  className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>

              {/* 代理开卡积分信息 */}
              {isAgent && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-1 font-medium text-amber-700">
                      <Coins size={14} />
                      当前积分
                    </span>
                    <span className="font-bold text-amber-700">{admin?.points ?? 0}</span>
                  </div>
                  {(() => {
                    const selectedApp = apps.find((a) => a.id === Number(createAppId));
                    const price = appCardPrice(selectedApp || ({} as App), createCardType);
                    const total = price * createQuantity;
                    if (!createCardType || !selectedApp) {
                      return (
                        <p className="mt-2 text-xs text-amber-600">请先选择卡密类型和应用</p>
                      );
                    }
                    if (price <= 0) {
                      return (
                        <p className="mt-2 text-xs text-red-600">该应用未设置此卡型积分价，代理不可开此类型</p>
                      );
                    }
                    if ((admin?.points ?? 0) < total) {
                      return (
                        <p className="mt-2 text-xs text-red-600">
                          积分不足：本次需 {total} 积分（{price} × {createQuantity}），当前余额 {admin?.points ?? 0}
                        </p>
                      );
                    }
                    return (
                      <p className="mt-2 text-xs text-green-700">
                        本次需 {total} 积分（{price} × {createQuantity}），扣费后剩余 {(admin?.points ?? 0) - total}
                      </p>
                    );
                  })()}
                </div>
              )}

              {saveError && (
                <div className="flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                  <AlertCircle size={16} className="mt-0.5 shrink-0" />
                  <span>{saveError}</span>
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="flex-1 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover disabled:opacity-60"
                >
                  {saving ? '创建中...' : '创建'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
