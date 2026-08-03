import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  AlertCircle,
  Loader,
  CheckCircle,
  XCircle,
  LogOut,
  Unlink,
  Smartphone,
  Clock,
  CalendarPlus,
  Monitor,
  StickyNote,
  Trash2,
} from 'lucide-react';
import {
  getCard,
  disableCard,
  unbindActivation,
  kickSession,
  adjustCardTime,
  setCardDeviceLimit,
  setCardRemark,
  deleteCard,
} from '../api';
import type { Card } from '../types';
import { useAuth } from '../auth';
import { usePageHeader } from '../components/page-header';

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

const activationStatusLabel: Record<string, string> = {
  active: '激活中',
  unbound: '已解绑',
};

// 会话状态：卡片背景 + 状态徽标样式
const sessionStatusStyle: Record<string, { label: string; card: string; badge: string }> = {
  online: { label: '在线', card: 'border-emerald-100 bg-emerald-50', badge: 'bg-emerald-100 text-emerald-700' },
  offline: { label: '离线', card: 'border-gray-100 bg-gray-50', badge: 'bg-gray-100 text-gray-600' },
  kicked: { label: '已踢下线', card: 'border-red-200 bg-red-50', badge: 'bg-red-100 text-red-700' },
  disabled: { label: '已禁用', card: 'border-gray-200 bg-gray-100', badge: 'bg-gray-200 text-gray-600' },
  expired: { label: '已过期', card: 'border-amber-100 bg-amber-50', badge: 'bg-amber-100 text-amber-700' },
};

export default function CardDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const cardId = Number(id);

  const [card, setCard] = useState<Card | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [actionLoading, setActionLoading] = useState('');
  const [modal, setModal] = useState<null | 'time' | 'limit' | 'remark'>(null);
  const [inputValue, setInputValue] = useState('');
  const [timeMode, setTimeMode] = useState<'relative' | 'absolute'>('relative');
  const [timeUnit, setTimeUnit] = useState<'hour' | 'day'>('day');
  const [timeAmount, setTimeAmount] = useState('');
  const [absoluteTime, setAbsoluteTime] = useState('');
  const { admin } = useAuth();
  const isAgent = admin?.level === 3;

  usePageHeader({
    title: '卡密详情',
    subtitle: card ? `卡密 ${card.cardCode} · ${statusLabel[card.status] || card.status}` : undefined,
  }, [card]);

  const load = async () => {
    if (!cardId) return;
    setLoading(true);
    setError('');
    try {
      const cardData = await getCard(cardId);
      setCard(cardData);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [cardId]);

  const handleDisable = async () => {
    if (!confirm('确定要禁用此卡密吗？')) return;
    setActionLoading('disable');
    try {
      await disableCard(cardId);
      setSuccess('卡密已禁用');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setActionLoading('');
    }
  };

  const handleUnbind = async (activationId: number) => {
    if (!confirm('确定要解绑此激活记录吗？')) return;
    setActionLoading(`unbind-${activationId}`);
    try {
      await unbindActivation(cardId, activationId);
      setSuccess('激活记录已解绑');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setActionLoading('');
    }
  };

  const handleKick = async (sessionId: number) => {
    if (!confirm('确定要踢下线此会话吗？')) return;
    setActionLoading(`kick-${sessionId}`);
    try {
      await kickSession(cardId, sessionId);
      setSuccess('会话已踢下线');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setActionLoading('');
    }
  };

  const handleAdjustTime = async () => {
    let payload;
    if (timeMode === 'relative') {
      const n = Number(timeAmount);
      if (!Number.isFinite(n) || n === 0) {
        setError('请输入非零数量（负数可减少到期时间）');
        return;
      }
      payload = { mode: 'relative' as const, unit: timeUnit, amount: n };
    } else {
      if (!absoluteTime) {
        setError('请选择到期时间');
        return;
      }
      payload = { mode: 'absolute' as const, expiresAt: new Date(absoluteTime).toISOString() };
    }
    setActionLoading('time');
    try {
      await adjustCardTime(cardId, payload);
      setSuccess(
        timeMode === 'absolute'
          ? '已设置到期时间'
          : `已调整有效期 ${Number(timeAmount) > 0 ? '+' : ''}${timeAmount} ${timeUnit === 'hour' ? '小时' : '天'}`
      );
      setModal(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setActionLoading('');
    }
  };

  const handleSetLimit = async () => {
    const limit = Number(inputValue);
    if (!Number.isInteger(limit) || limit < 1) {
      setError('开数必须为正整数');
      return;
    }
    setActionLoading('limit');
    try {
      await setCardDeviceLimit(cardId, limit);
      setSuccess(`已设置开数为 ${limit}`);
      setModal(null);
      setInputValue('');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setActionLoading('');
    }
  };

  const handleSetRemark = async () => {
    setActionLoading('remark');
    try {
      await setCardRemark(cardId, inputValue.trim());
      setSuccess('备注已更新');
      setModal(null);
      setInputValue('');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setActionLoading('');
    }
  };

  const handleDelete = async () => {
    if (!confirm('确定删除此卡密吗？删除后卡密、绑定记录与会话将一并清除，不可恢复！')) return;
    setActionLoading('delete');
    try {
      await deleteCard(cardId);
      navigate('/cards');
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
      setActionLoading('');
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 animate-pulse rounded bg-gray-200" />
          <div className="h-6 w-40 animate-pulse rounded bg-gray-200" />
        </div>
        <div className="animate-pulse space-y-4 rounded-xl border border-gray-200 bg-white p-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-4 w-3/4 rounded bg-gray-200" />
          ))}
        </div>
      </div>
    );
  }

  if (error && !card) {
    return (
      <div className="space-y-6">
        <button
          onClick={() => navigate('/cards')}
          className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700"
        >
          <ArrowLeft size={16} />
          返回卡密列表
        </button>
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
      </div>
    );
  }

  if (!card) return null;

  const isActive = card.status === 'active';
  const activations = card.activations || [];
  const sessions = card.sessions || [];

  return (
    <div className="space-y-6">
      {/* Back button */}
      <button
        onClick={() => navigate('/cards')}
        className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700 transition-colors"
      >
        <ArrowLeft size={16} />
        返回卡密列表
      </button>

      {/* Messages */}
      {error && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle size={20} className="mt-0.5 shrink-0" />
          <span>{error}</span>
          <button onClick={() => setError('')} className="ml-auto shrink-0">
            <XCircle size={16} />
          </button>
        </div>
      )}

      {success && (
        <div className="flex items-start gap-3 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-700">
          <CheckCircle size={20} className="mt-0.5 shrink-0" />
          <span>{success}</span>
          <button onClick={() => setSuccess('')} className="ml-auto shrink-0">
            <XCircle size={16} />
          </button>
        </div>
      )}

      {/* Card info */}
      <div className="rounded-xl border border-gray-200 bg-white p-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-gray-900">卡密信息</h2>
          {!isAgent && (
            <div className="flex flex-wrap items-center gap-2">
              {isActive && (
                <button
                  onClick={handleDisable}
                  disabled={actionLoading === 'disable'}
                  className="flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  {actionLoading === 'disable' ? (
                    <Loader size={14} className="animate-spin" />
                  ) : (
                    <XCircle size={14} />
                  )}
                  冻结
                </button>
              )}
              <button
                onClick={() => {
                  setTimeMode('relative');
                  setTimeUnit('day');
                  setTimeAmount('');
                  setAbsoluteTime(toLocalInput(card.expiresAt));
                  setModal('time');
                }}
                className="flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-50"
              >
                <CalendarPlus size={14} />
                调整时间
              </button>
              <button
                onClick={() => { setInputValue(String(card.deviceLimit)); setModal('limit'); }}
                className="flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-50"
              >
                <Monitor size={14} />
                设置开数
              </button>
              <button
                onClick={() => { setInputValue(card.remark || ''); setModal('remark'); }}
                className="flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-50"
              >
                <StickyNote size={14} />
                备注
              </button>
              <button
                onClick={handleDelete}
                disabled={actionLoading === 'delete'}
                className="flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
              >
                {actionLoading === 'delete' ? (
                  <Loader size={14} className="animate-spin" />
                ) : (
                  <Trash2 size={14} />
                )}
                删除
              </button>
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <InfoRow label="卡密" value={card.cardCode} mono />
          <InfoRow
            label="类型"
            value={CARD_TYPES[card.cardType] || card.cardType}
          />
          <InfoRow
            label="状态"
            value={
              <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${statusColor[card.status] || ''}`}>
                {statusLabel[card.status] || card.status}
              </span>
            }
          />
          <InfoRow label="有效期(天)" value={String(card.validDays)} />
          <InfoRow
            label="激活范围"
            value={card.activationScope === 'multi' ? '多应用' : '单应用'}
          />
          <InfoRow label="设备限制" value={String(card.deviceLimit)} />
          <InfoRow label="批次号" value={card.batchNo || '-'} />
          <InfoRow label="备注" value={card.remark || '-'} />
          <InfoRow
            label="创建时间"
            value={new Date(card.createdAt).toLocaleString('zh-CN')}
          />
        </div>
      </div>

      {/* Activations */}
      <div className="rounded-xl border border-gray-200 bg-white p-6">
        <h2 className="mb-4 text-lg font-bold text-gray-900">
          绑定/解绑记录 ({activations.length})
        </h2>

        {activations.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-center">
            <Smartphone className="h-10 w-10 text-gray-300" />
            <p className="mt-3 text-sm text-gray-500">暂无激活记录</p>
          </div>
        ) : (
          <div className="space-y-4">
            {activations.map((act) => (
              <div
                key={act.id}
                className="rounded-lg border border-gray-100 bg-gray-50 p-4"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-gray-900">
                      应用ID: {act.appId}
                    </p>
                    <p className="text-xs text-gray-500">
                      设备限制: {act.deviceLimit}
                    </p>
                    <p className="text-xs text-gray-500">
                      状态:{' '}
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                          act.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'
                        }`}
                      >
                        {activationStatusLabel[act.status] || act.status}
                      </span>
                    </p>
                    <p className="flex items-center gap-1 text-xs text-gray-400">
                      <Clock size={12} />
                      激活时间: {new Date(act.activatedAt).toLocaleString('zh-CN')}
                    </p>
                    {act.expiresAt && (
                      <p className="flex items-center gap-1 text-xs text-gray-400">
                        <Clock size={12} />
                        到期时间: {new Date(act.expiresAt).toLocaleString('zh-CN')}
                      </p>
                    )}
                  </div>
                  {!isAgent && (
                    <button
                      onClick={() => handleUnbind(act.id)}
                      disabled={actionLoading === `unbind-${act.id}`}
                      className="flex items-center gap-1 rounded-lg border border-orange-200 px-2.5 py-1.5 text-xs font-medium text-orange-600 hover:bg-orange-50 disabled:opacity-50"
                    >
                      {actionLoading === `unbind-${act.id}` ? (
                        <Loader size={12} className="animate-spin" />
                      ) : (
                        <Unlink size={12} />
                      )}
                      解绑
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Sessions */}
      <div className="rounded-xl border border-gray-200 bg-white p-6">
        <h2 className="mb-4 text-lg font-bold text-gray-900">
          会话列表 ({sessions.length})
        </h2>

        {sessions.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-center">
            <Smartphone className="h-10 w-10 text-gray-300" />
            <p className="mt-3 text-sm text-gray-500">暂无会话</p>
          </div>
        ) : (
          <div className="space-y-3">
            {sessions.map((sess) => (
              <div
                key={sess.id}
                className={`flex items-start justify-between rounded-lg border p-4 ${
                  sessionStatusStyle[sess.status]?.card || 'border-gray-100 bg-gray-50'
                }`}
              >
                <div className="space-y-1">
                  <p className="text-sm font-medium text-gray-900">
                    设备ID: {sess.deviceId}
                  </p>
                  <p className="text-xs text-gray-500">
                    令牌: {sess.token.length > 20 ? sess.token.substring(0, 20) + '...' : sess.token}
                  </p>
                  <p className="text-xs">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
                        sessionStatusStyle[sess.status]?.badge || 'bg-gray-100 text-gray-600'
                      }`}
                    >
                      状态: {sessionStatusStyle[sess.status]?.label || sess.status}
                    </span>
                  </p>
                  {sess.heartbeatAt && (
                    <p className="flex items-center gap-1 text-xs text-gray-400">
                      <Clock size={12} />
                      心跳时间: {new Date(sess.heartbeatAt).toLocaleString('zh-CN')}
                    </p>
                  )}
                  <p className="flex items-center gap-1 text-xs text-gray-400">
                    <Clock size={12} />
                    创建时间: {new Date(sess.createdAt).toLocaleString('zh-CN')}
                  </p>
                </div>
                {!isAgent && (
                  <button
                    onClick={() => handleKick(sess.id)}
                    disabled={actionLoading === `kick-${sess.id}`}
                    className="flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                  >
                    {actionLoading === `kick-${sess.id}` ? (
                      <Loader size={12} className="animate-spin" />
                    ) : (
                      <LogOut size={12} />
                    )}
                    踢下线
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 操作弹窗 */}
      {modal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setModal(null)}
        >
          <div
            className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="mb-4 text-base font-bold text-gray-900">
              {modal === 'time' ? '调整有效期' : modal === 'limit' ? '设置开数' : '修改备注'}
            </h3>

            {modal === 'time' ? (
              <div className="space-y-4">
                <div>
                  <p className="mb-1.5 text-xs font-medium text-gray-400">调整方式</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setTimeMode('relative')}
                      className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                        timeMode === 'relative'
                          ? 'border-blue-500 bg-blue-50 text-blue-600'
                          : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                      }`}
                    >
                      增减时间
                    </button>
                    <button
                      type="button"
                      onClick={() => setTimeMode('absolute')}
                      className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                        timeMode === 'absolute'
                          ? 'border-blue-500 bg-blue-50 text-blue-600'
                          : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                      }`}
                    >
                      指定到期时间
                    </button>
                  </div>
                </div>

                {timeMode === 'relative' ? (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <p className="mb-1.5 text-xs font-medium text-gray-400">单位</p>
                        <select
                          value={timeUnit}
                          onChange={(e) => setTimeUnit(e.target.value as 'hour' | 'day')}
                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500"
                        >
                          <option value="day">天</option>
                          <option value="hour">小时</option>
                        </select>
                      </div>
                      <div>
                        <p className="mb-1.5 text-xs font-medium text-gray-400">数量</p>
                        <input
                          type="number"
                          value={timeAmount}
                          onChange={(e) => setTimeAmount(e.target.value)}
                          placeholder="如 30 或 -7"
                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>
                    <p className="text-xs text-gray-400">数量为负数时，可减少到期时间</p>
                  </>
                ) : (
                  <div>
                    <p className="mb-1.5 text-xs font-medium text-gray-400">到期时间</p>
                    <input
                      type="datetime-local"
                      value={absoluteTime}
                      onChange={(e) => setAbsoluteTime(e.target.value)}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500"
                    />
                  </div>
                )}
              </div>
            ) : (
              <input
                autoFocus
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (modal === 'limit') handleSetLimit();
                    else handleSetRemark();
                  }
                }}
                placeholder={
                  modal === 'limit'
                    ? '设备数上限，如 3'
                    : '卡密备注'
                }
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500"
              />
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setModal(null)}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={() => {
                  if (modal === 'time') handleAdjustTime();
                  else if (modal === 'limit') handleSetLimit();
                  else handleSetRemark();
                }}
                disabled={actionLoading === 'time' || actionLoading === 'limit' || actionLoading === 'remark'}
                className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {(actionLoading === 'time' || actionLoading === 'limit' || actionLoading === 'remark') && (
                  <Loader size={14} className="animate-spin" />
                )}
                确定
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ISO 时间转 datetime-local 输入格式
function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function InfoRow({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div>
      <p className="text-xs font-medium text-gray-400 mb-0.5">{label}</p>
      <p className={`text-sm text-gray-900 ${mono ? 'font-mono' : ''}`}>{value}</p>
    </div>
  );
}
