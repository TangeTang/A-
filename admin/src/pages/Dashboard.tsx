import { useEffect, useState, useMemo, useCallback } from 'react';
import {
  Package,
  CreditCard,
  Zap,
  Activity,
  BarChart3,
  AlertCircle,
  TrendingUp,
  TrendingDown,
  Radio,
  MonitorSmartphone,
} from 'lucide-react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  AreaChart,
  Area,
} from 'recharts';
import { getStats, getOnlineSessions } from '../api';
import type { Stats, OnlineSession } from '../types';
import { useAuth } from '../auth';
import { usePageHeader } from '../components/page-header';
import { usePageRefresh } from '../hooks/usePageRefresh';

const CARD_TYPE_LABELS: Record<string, string> = {
  day: '天卡',
  week: '周卡',
  month: '月卡',
  quarter: '季卡',
  half_year: '半年卡',
  year: '年卡',
  permanent: '永久卡',
};

const STATUS_META: Record<string, { label: string; color: string }> = {
  unused: { label: '未使用', color: '#9ca3af' },
  active: { label: '已激活', color: '#10b981' },
  disabled: { label: '已禁用', color: '#f43f5e' },
  expired: { label: '已过期', color: '#f59e0b' },
  merged: { label: '已叠加', color: '#8b5cf6' },
};

const SESSION_META: Record<string, { label: string; color: string }> = {
  online: { label: '在线卡密', color: '#10b981' },
  offline: { label: '离线卡密', color: '#94a3b8' },
};

const TYPE_COLORS = ['#6366f1', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#0ea5e9', '#f43f5e'];
const RANK_BG = ['bg-indigo-500', 'bg-violet-500', 'bg-sky-500', 'bg-emerald-500', 'bg-amber-500', 'bg-rose-500'];

const tooltipStyle = {
  borderRadius: 12,
  border: '1px solid #e5e7eb',
  boxShadow: '0 8px 24px rgba(0,0,0,0.08)',
  fontSize: 12,
} as const;

// 数字滚动动画
function useCountUp(target: number, duration = 900) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      setValue(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return value;
}

// 迷你趋势折线
function Sparkline({ data, color }: { data: number[]; color: string }) {
  if (!data || data.length < 2) return null;
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  const pts = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * 100;
      const y = 27 - ((v - min) / range) * 24;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="h-9 w-full">
      <polyline
        points={pts}
        fill="none"
        stroke={color}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

// 环比角标
function DeltaBadge({ delta }: { delta: number | null }) {
  if (delta === null) return null;
  const up = delta > 0;
  const flat = delta === 0;
  const cls = up
    ? 'bg-emerald-400/20 text-emerald-100'
    : flat
      ? 'bg-white/15 text-white/80'
      : 'bg-red-400/20 text-red-100';
  return (
    <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${cls}`}>
      {up ? <TrendingUp size={11} /> : flat ? null : <TrendingDown size={11} />}
      {up ? '+' : ''}
      {delta.toFixed(1)}%
    </span>
  );
}

function KpiCard({
  label,
  value,
  icon: Icon,
  gradient,
  delta,
  spark,
  sparkColor,
  foot,
}: {
  label: string;
  value: number;
  icon: typeof Package;
  gradient: string;
  delta?: number | null;
  spark?: number[];
  sparkColor?: string;
  foot?: string;
}) {
  const v = useCountUp(value, 900);
  return (
    <div
      className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${gradient} p-5 text-white shadow-lg transition-transform hover:-translate-y-0.5`}
    >
      <div className="absolute -right-8 -top-8 h-28 w-28 rounded-full bg-white/10" />
      <div className="absolute -right-2 -top-2 h-12 w-12 rounded-full bg-white/15" />
      <div className="relative flex items-center justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-medium text-white/80">
            {label}
            {delta !== undefined && <DeltaBadge delta={delta} />}
          </p>
          <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums">{v.toLocaleString()}</p>
        </div>
        <div className="rounded-xl bg-white/20 p-3 backdrop-blur-sm">
          <Icon className="h-6 w-6" />
        </div>
      </div>
      {spark && spark.length >= 2 && (
        <div className="relative mt-3">
          <Sparkline data={spark} color={sparkColor || 'rgba(255,255,255,0.9)'} />
        </div>
      )}
      {foot && <p className="relative mt-1 text-xs text-white/70">{foot}</p>}
    </div>
  );
}

function ChartCard({
  title,
  subtitle,
  extra,
  children,
}: {
  title: string;
  subtitle?: string;
  extra?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-start justify-between">
        <div>
          <h3 className="text-sm font-semibold text-gray-800">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-gray-400">{subtitle}</p>}
        </div>
        {extra}
      </div>
      {children}
    </div>
  );
}

function fmtTime(v: string | null) {
  if (!v) return '-';
  const d = new Date(v);
  return isNaN(d.getTime())
    ? '-'
    : d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export default function Dashboard() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [sessions, setSessions] = useState<OnlineSession[]>([]);
  const [days, setDays] = useState(14);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);
  const { admin } = useAuth();
  const isAgent = admin?.level === 3;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [data, list] = await Promise.all([
        getStats(days),
        getOnlineSessions().catch(() => [] as OnlineSession[]),
      ]);
      setStats(data);
      setSessions(list);
      setLastUpdate(new Date());
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    load();
  }, [load]);

  usePageRefresh(load);

  // 30 秒自动刷新
  useEffect(() => {
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  usePageHeader({
    title: '仪表盘',
    subtitle: isAgent ? '我的卡密数据总览' : '卡密平台运营数据总览',
    right: (
      <div className="flex items-center gap-3">
        <div className="flex rounded-lg bg-gray-100 p-0.5">
          {[7, 14, 30].map((d) => (
            <button
              key={d}
              onClick={() => setDays(d)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                days === d ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              {d}天
            </button>
          ))}
        </div>
        {lastUpdate && (
          <span className="flex items-center gap-1.5 text-xs text-gray-400">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            <Radio size={14} className="hidden sm:block" />
            <span className="hidden sm:inline">
              30秒自动刷新 · 更新于 {lastUpdate.toLocaleTimeString('zh-CN')}
            </span>
          </span>
        )}
      </div>
    ),
  }, [lastUpdate, days]);

  const statusData = useMemo(() => {
    if (!stats) return [];
    return stats.cardStatus
      .map((s) => ({
        name: STATUS_META[s.status]?.label || s.status,
        value: s.count,
        color: STATUS_META[s.status]?.color || '#9ca3af',
      }))
      .sort((a, b) => b.value - a.value);
  }, [stats]);

  const sessionStatusData = useMemo(() => {
    if (!stats) return [];
    return stats.sessionStatus
      .map((s) => ({
        status: s.status,
        name: SESSION_META[s.status]?.label || s.status,
        value: s.count,
        color: SESSION_META[s.status]?.color || '#9ca3af',
      }))
      .sort((a, b) => b.value - a.value);
  }, [stats]);
  const totalSessions = sessionStatusData.reduce((sum, s) => sum + s.value, 0);
  const onlineSessions = sessionStatusData.find((s) => s.status === 'online')?.value || 0;
  const onlineRate = totalSessions > 0 ? Math.round((onlineSessions / totalSessions) * 100) : 0;

  // 在线设备数（有效卡可开设备位中的在线占比）
  const deviceData = useMemo(() => {
    const online = stats?.totals.online || 0;
    const slots = stats?.totals.deviceSlots || 0;
    const remain = Math.max(0, slots - online);
    return [
      { name: '在线设备', value: online, color: '#10b981' },
      { name: '剩余空位', value: remain, color: '#e5e7eb' },
    ];
  }, [stats]);
  const totalDeviceSlots = deviceData.reduce((sum, s) => sum + s.value, 0);
  const onlineDevices = deviceData[0].value;
  const deviceRate = totalDeviceSlots > 0 ? Math.round((onlineDevices / totalDeviceSlots) * 100) : 0;

  const typeData = useMemo(() => {
    if (!stats) return [];
    return stats.cardTypes
      .map((t) => ({ name: CARD_TYPE_LABELS[t.type] || t.type, count: t.count }))
      .sort((a, b) => b.count - a.count);
  }, [stats]);

  const cardsByDay = useMemo(
    () => (stats?.cardsByDay || []).map((d) => ({ date: d.date.slice(5), count: d.count })),
    [stats]
  );
  const activationsByDay = useMemo(
    () => (stats?.activationsByDay || []).map((d) => ({ date: d.date.slice(5), count: d.count })),
    [stats]
  );
  const appsByDay = useMemo(
    () => (stats?.appsByDay || []).map((d) => ({ date: d.date.slice(5), count: d.count })),
    [stats]
  );

  const totalCards = stats?.totals.cards || 0;
  const hasData = !!stats && totalCards > 0;
  const maxApp = Math.max(1, ...(stats?.topApps || []).map((a) => a.count));
  const todayCards = cardsByDay[cardsByDay.length - 1]?.count || 0;
  const todayActivations = activationsByDay[activationsByDay.length - 1]?.count || 0;

  // 本期合计（环比用，仅管理员/平台主有 prev 数据）
  const periodCards = cardsByDay.reduce((s, d) => s + d.count, 0);
  const periodActivations = activationsByDay.reduce((s, d) => s + d.count, 0);
  const cardDelta =
    stats && stats.prevTotals.cards > 0
      ? ((periodCards - stats.prevTotals.cards) / stats.prevTotals.cards) * 100
      : null;
  const activationDelta =
    stats && stats.prevTotals.activations > 0
      ? ((periodActivations - stats.prevTotals.activations) / stats.prevTotals.activations) * 100
      : null;

  if (loading && !stats) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="h-8 w-32 animate-pulse rounded-lg bg-gray-200" />
          <div className="h-9 w-20 animate-pulse rounded-lg bg-gray-200" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-gradient-to-br from-gray-200 to-gray-100" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-5">
          <div className="h-80 animate-pulse rounded-2xl bg-white lg:col-span-2" />
          <div className="h-80 animate-pulse rounded-2xl bg-white lg:col-span-3" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8">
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

      {stats && (
        <>
          {/* KPI 卡片（带迷你趋势 + 环比） */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label={isAgent ? '合作应用' : '应用总数'}
              value={stats.totals.apps}
              icon={Package}
              gradient="from-indigo-500 to-violet-600"
              spark={appsByDay.map((d) => d.count)}
              sparkColor="rgba(255,255,255,0.85)"
              foot={isAgent ? undefined : '近' + days + '天新建应用'}
            />
            <KpiCard
              label="卡密总数"
              value={stats.totals.cards}
              icon={CreditCard}
              gradient="from-violet-500 to-fuchsia-600"
              delta={cardDelta}
              spark={cardsByDay.map((d) => d.count)}
              sparkColor="rgba(255,255,255,0.85)"
              foot={`近${days}天新增 ${periodCards} 张`}
            />
            <KpiCard
              label="累计激活"
              value={stats.totals.activations}
              icon={Zap}
              gradient="from-emerald-500 to-teal-600"
              delta={activationDelta}
              spark={activationsByDay.map((d) => d.count)}
              sparkColor="rgba(255,255,255,0.85)"
              foot={`近${days}天激活 ${periodActivations} 次`}
            />
            <KpiCard
              label="当前在线"
              value={stats.totals.online}
              icon={Activity}
              gradient="from-rose-500 to-orange-500"
              foot={`在线率 ${onlineRate}%`}
            />
          </div>

          <div className="relative">
            {/* 卡密在线 + 状态分布 + 类型分布 */}
            <div className="grid gap-4 lg:grid-cols-3">
              <ChartCard title="卡密在线状态" subtitle="已激活且在有效期内的卡密，在线 / 离线占比">
                <div className="relative h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={sessionStatusData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius="68%"
                        outerRadius="92%"
                        paddingAngle={4}
                        cornerRadius={8}
                        strokeWidth={2}
                      >
                        {sessionStatusData.map((s, i) => (
                          <Cell key={i} fill={s.color} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={tooltipStyle} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-3xl font-bold tabular-nums" style={{ color: onlineRate >= 50 ? '#10b981' : onlineRate >= 20 ? '#f59e0b' : '#f43f5e' }}>
                      {onlineRate}%
                    </span>
                    <span className="text-xs text-gray-400">在线率</span>
                  </div>
                </div>
                <div className="mt-4 space-y-2">
                  {sessionStatusData.map((s) => (
                    <div key={s.name} className="flex items-center justify-between text-sm">
                      <span className="flex items-center gap-2 text-gray-600">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                        {s.name}
                      </span>
                      <span className="font-medium text-gray-800 tabular-nums">
                        {s.value}
                        <span className="ml-1 text-xs text-gray-400">
                          ({totalSessions ? Math.round((s.value / totalSessions) * 100) : 0}%)
                        </span>
                      </span>
                    </div>
                  ))}
                  {sessionStatusData.length === 0 && <p className="py-6 text-center text-sm text-gray-400">暂无卡密数据</p>}
                </div>
              </ChartCard>

              <ChartCard title="卡密状态分布" subtitle="各状态下卡密数量占比">
                <div className="relative h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={statusData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius="68%"
                        outerRadius="92%"
                        paddingAngle={4}
                        cornerRadius={8}
                        strokeWidth={2}
                      >
                        {statusData.map((s, i) => (
                          <Cell key={i} fill={s.color} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={tooltipStyle} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-2xl font-bold text-gray-800 tabular-nums">{totalCards}</span>
                    <span className="text-xs text-gray-400">卡密总数</span>
                  </div>
                </div>
                <div className="mt-4 space-y-2">
                  {statusData.map((s) => (
                    <div key={s.name} className="flex items-center justify-between text-sm">
                      <span className="flex items-center gap-2 text-gray-600">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                        {s.name}
                      </span>
                      <span className="font-medium text-gray-800 tabular-nums">
                        {s.value}
                        <span className="ml-1 text-xs text-gray-400">
                          ({totalCards ? Math.round((s.value / totalCards) * 100) : 0}%)
                        </span>
                      </span>
                    </div>
                  ))}
                  {statusData.length === 0 && <p className="py-6 text-center text-sm text-gray-400">暂无数据</p>}
                </div>
              </ChartCard>

              <ChartCard title="卡密类型分布" subtitle="各类型卡密数量对比" >
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={typeData} layout="vertical" margin={{ left: 0, right: 16, top: 4, bottom: 4 }}>
                      <XAxis type="number" hide />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={62}
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 12, fill: '#6b7280' }}
                      />
                      <Tooltip cursor={{ fill: 'rgba(99,102,241,0.06)' }} contentStyle={tooltipStyle} />
                      <Bar dataKey="count" name="数量" radius={[0, 8, 8, 0]} barSize={18}>
                        {typeData.map((_, i) => (
                          <Cell key={i} fill={TYPE_COLORS[i % TYPE_COLORS.length]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>

              <ChartCard title="在线设备数" subtitle="有效卡可开设备位中的在线占比">
                <div className="relative h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={deviceData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius="68%"
                        outerRadius="92%"
                        paddingAngle={4}
                        cornerRadius={8}
                        strokeWidth={2}
                      >
                        {deviceData.map((s, i) => (
                          <Cell key={i} fill={s.color} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={tooltipStyle} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-3xl font-bold tabular-nums" style={{ color: '#10b981' }}>
                      {onlineDevices.toLocaleString()}
                    </span>
                    <span className="text-xs text-gray-400">台设备在线</span>
                    {totalDeviceSlots > 0 && (
                      <span className="mt-0.5 text-[11px] text-gray-400">占可开设备位 {deviceRate}%</span>
                    )}
                  </div>
                </div>
                <div className="mt-4 space-y-2">
                  {deviceData.map((s) => (
                    <div key={s.name} className="flex items-center justify-between text-sm">
                      <span className="flex items-center gap-2 text-gray-600">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                        {s.name}
                      </span>
                      <span className="font-medium text-gray-800 tabular-nums">
                        {s.value.toLocaleString()}
                        <span className="ml-1 text-xs text-gray-400">
                          ({totalDeviceSlots ? Math.round((s.value / totalDeviceSlots) * 100) : 0}%)
                        </span>
                      </span>
                    </div>
                  ))}
                  {totalDeviceSlots === 0 && <p className="py-6 text-center text-sm text-gray-400">暂无设备位数据</p>}
                </div>
              </ChartCard>
            </div>

            {/* 近{days}天趋势 */}
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <ChartCard title={`近${days}天开卡趋势`} subtitle={`今日开卡 ${todayCards} 张 · 本期共 ${periodCards} 张`}>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={cardsByDay} margin={{ left: 0, right: 8, top: 4, bottom: 0 }}>
                      <defs>
                        <linearGradient id="gradCards" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#6366f1" stopOpacity={0.32} />
                          <stop offset="100%" stopColor="#6366f1" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 11, fill: '#9ca3af' }}
                        interval="preserveStartEnd"
                      />
                      <YAxis
                        allowDecimals={false}
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 11, fill: '#9ca3af' }}
                        width={30}
                      />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Area
                        type="monotone"
                        dataKey="count"
                        name="开卡数"
                        stroke="#6366f1"
                        strokeWidth={2.5}
                        fill="url(#gradCards)"
                        activeDot={{ r: 4 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>

              <ChartCard title={`近${days}天激活趋势`} subtitle={`今日激活 ${todayActivations} 次 · 本期共 ${periodActivations} 次`}>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={activationsByDay} margin={{ left: 0, right: 8, top: 4, bottom: 0 }}>
                      <defs>
                        <linearGradient id="gradActivations" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#10b981" stopOpacity={0.32} />
                          <stop offset="100%" stopColor="#10b981" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 11, fill: '#9ca3af' }}
                        interval="preserveStartEnd"
                      />
                      <YAxis
                        allowDecimals={false}
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 11, fill: '#9ca3af' }}
                        width={30}
                      />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Area
                        type="monotone"
                        dataKey="count"
                        name="激活数"
                        stroke="#10b981"
                        strokeWidth={2.5}
                        fill="url(#gradActivations)"
                        activeDot={{ r: 4 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>
            </div>

            {/* 应用排行 */}
            <div className="mt-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-gray-800">应用卡密排行</h3>
                <p className="mt-0.5 text-xs text-gray-400">
                  {isAgent ? '按我开卡的应用数量统计' : '按各应用名下卡密数量统计'}
                </p>
              </div>
              {stats.topApps.length === 0 ? (
                <p className="py-6 text-center text-sm text-gray-400">暂无数据</p>
              ) : (
                <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
                  {stats.topApps.map((a, i) => (
                    <div key={i}>
                      <div className="mb-1.5 flex items-center justify-between text-sm">
                        <span className="flex items-center gap-2 text-gray-700">
                          <span
                            className={`flex h-5 w-5 items-center justify-center rounded-md text-[11px] font-bold text-white ${RANK_BG[i % RANK_BG.length]}`}
                          >
                            {i + 1}
                          </span>
                          {a.name}
                        </span>
                        <span className="font-semibold text-gray-800 tabular-nums">{a.count} 张</span>
                      </div>
                      <div className="h-2.5 overflow-hidden rounded-full bg-gray-100">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-700"
                          style={{ width: `${Math.max(2, (a.count / maxApp) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 在线会话实时列表 */}
            <div className="mt-4">
              <ChartCard
                title="在线会话实时列表"
                subtitle="当前在线会话，按最近心跳时间排序（前 50 条，30 秒自动刷新）"
                extra={
                  sessions.length > 0 && (
                    <span className="flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-600">
                      <MonitorSmartphone size={12} />
                      在线 {sessions.length}
                    </span>
                  )
                }
              >
                {sessions.length === 0 ? (
                  <p className="py-10 text-center text-sm text-gray-400">当前没有在线会话</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-max text-left text-sm">
                      <thead>
                        <tr className="border-b border-gray-100 text-xs text-gray-400">
                          <th className="pb-2 pr-4 font-medium">卡密</th>
                          <th className="pb-2 pr-4 font-medium">类型</th>
                          <th className="pb-2 pr-4 font-medium">应用</th>
                          <th className="pb-2 pr-4 font-medium">设备</th>
                          <th className="pb-2 pr-4 font-medium">登录时间</th>
                          <th className="pb-2 pr-4 font-medium">最近心跳</th>
                          <th className="pb-2 font-medium">到期时间</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sessions.map((s) => (
                          <tr key={s.sessionId} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/60">
                            <td className="py-2.5 pr-4 font-mono text-xs text-indigo-600">{s.cardCode}</td>
                            <td className="py-2.5 pr-4 text-gray-600">{CARD_TYPE_LABELS[s.cardType] || s.cardType}</td>
                            <td className="py-2.5 pr-4 text-gray-600">{s.appName}</td>
                            <td className="py-2.5 pr-4 font-mono text-xs text-gray-500" title={s.deviceId}>
                              {s.deviceId.length > 16 ? `${s.deviceId.slice(0, 16)}…` : s.deviceId}
                            </td>
                            <td className="py-2.5 pr-4 text-xs text-gray-500 tabular-nums">{fmtTime(s.loginAt)}</td>
                            <td className="py-2.5 pr-4 text-xs text-gray-500 tabular-nums">
                              <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 align-middle" />
                              {fmtTime(s.lastHeartbeat)}
                            </td>
                            <td className="py-2.5 text-xs text-gray-500 tabular-nums">{fmtTime(s.expiresAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </ChartCard>
            </div>
          {/* 无数据遮罩 */}
          {!hasData && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center rounded-2xl bg-white/75 backdrop-blur-sm">
              <BarChart3 className="h-10 w-10 text-gray-300" />
              <p className="mt-2 text-sm text-gray-400">
                {isAgent ? '暂无数据，先去应用管理中开卡' : '暂无数据，先去创建应用和卡密'}
              </p>
            </div>
          )}
          </div>
        </>
      )}
    </div>
  );
}
