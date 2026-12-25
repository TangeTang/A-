// 后端接口地址（由根目录 .env 的 VITE_API_BASE_URL 配置）
export const BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5175';

import type {
  App,
  Card,
  Activation,
  Stats,
  OnlineSession,
  AdminUser,
  LoginLog,
  AdminLog,
  PointLog,
  CloudFunction,
  CloudFunctionLog,
  CloudFunctionDetail,
  CloudFnTestResult,
  UserConfigItem,
  UserConfigDetail,
} from './types';

function getToken(): string {
  return localStorage.getItem('admin_token') || '';
}

export function setToken(token: string) {
  localStorage.setItem('admin_token', token);
}

export function clearToken() {
  localStorage.removeItem('admin_token');
}

function headers(): Record<string, string> {
  const token = getToken();
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) h['Authorization'] = `Bearer ${token}`;
  return h;
}

// 递归将 snake_case 键转换为 camelCase
function camelCaseKeys(obj: unknown): unknown {
  if (Array.isArray(obj)) {
    return obj.map(camelCaseKeys);
  }
  if (obj !== null && typeof obj === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      const camelKey = key.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
      result[camelKey] = camelCaseKeys(value);
    }
    return result;
  }
  return obj;
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${url}`, {
    ...options,
    headers: { ...headers(), ...options?.headers },
  });
  if (res.status === 401) {
    clearToken();
    if (window.location.pathname !== '/login') {
      window.location.href = '/login';
    }
    throw new Error('登录已过期，请重新登录');
  }
  if (!res.ok) {
    let message = `请求失败 (${res.status})`;
    const raw = await res.text(); // 只读取一次 body（304/204 时为空）
    if (raw) {
      try {
        const body = JSON.parse(raw);
        message = body.message || message;
      } catch {
        message = `${message}: ${raw}`;
      }
    }
    throw new Error(message);
  }
  const text = await res.text();
  if (!text) return undefined as T;
  return camelCaseKeys(JSON.parse(text)) as T;
}

// ---------- 认证 ----------
export interface LoginResult {
  token: string;
  admin: AdminUser;
}

export async function login(username: string, password: string): Promise<LoginResult> {
  return request('/admin/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export async function getMe(): Promise<{ admin: AdminUser }> {
  return request('/admin/auth/me');
}

export async function changePassword(oldPassword: string, newPassword: string) {
  return request<{ success: boolean }>('/admin/auth/password', {
    method: 'POST',
    body: JSON.stringify({ oldPassword, newPassword }),
  });
}

// ---------- 账号/代理管理 ----------
export interface AccountFilters {
  level?: string;
  keyword?: string;
}

export async function getAccounts(page = 1, pageSize = 20, filters: AccountFilters = {}) {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  Object.entries(filters).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  return request<{
    data: AdminUser[];
    total: number;
    page: number;
    pageSize: number;
  }>(`/admin/accounts?${params.toString()}`);
}

export interface CreateAccountPayload {
  username: string;
  password: string;
  level: 2 | 3;
  remark?: string;
}

export async function createAccount(data: CreateAccountPayload) {
  return request<{ id: number; username: string; level: number }>('/admin/accounts', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function adjustPoints(id: number, points: number, remark?: string) {
  return request<{ id: number; points: number; balance: number }>(
    `/admin/accounts/${id}/adjust-points`,
    {
      method: 'POST',
      body: JSON.stringify({ points, remark }),
    }
  );
}

export async function updateAccountStatus(id: number, status: number) {
  return request<{ success: boolean }>(`/admin/accounts/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ status }),
  });
}

// ---------- 积分流水 ----------
export interface PointLogFilters {
  username?: string;
  type?: string;
  from?: string;
  to?: string;
}

export async function getPointLogs(page = 1, pageSize = 20, filters: PointLogFilters = {}) {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  Object.entries(filters).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  return request<Paginated<PointLog>>(`/admin/point-logs?${params.toString()}`);
}

// ---------- 操作日志 ----------
export interface AdminLogFilters {
  module?: string;
  username?: string;
  from?: string;
  to?: string;
}

export async function getAdminLogs(page = 1, pageSize = 20, filters: AdminLogFilters = {}) {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  Object.entries(filters).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  return request<Paginated<AdminLog>>(`/admin/logs/operations?${params.toString()}`);
}

// ---------- 登录日志 ----------
export interface LoginLogFilters {
  username?: string;
  success?: string;
  from?: string;
  to?: string;
}

export async function getLoginLogs(page = 1, pageSize = 20, filters: LoginLogFilters = {}) {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  Object.entries(filters).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  return request<Paginated<LoginLog>>(`/admin/logs/logins?${params.toString()}`);
}

// ---------- 健康检查 ----------
export async function healthCheck(): Promise<{ status: string }> {
  return request('/health');
}

// ---------- 云函数 ----------
export interface CloudFunctionPayload {
  name: string;
  description?: string | null;
  appId: string;
  code: string;
  timeoutMs?: number;
  status?: number;
}

export async function getCloudFunctions(page = 1, pageSize = 20, keyword = '') {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (keyword) params.set('keyword', keyword);
  return request<Paginated<CloudFunction>>(`/admin/cloud-functions?${params.toString()}`);
}

export async function createCloudFunction(data: CloudFunctionPayload) {
  return request<{ id: number; name: string; fnKey: string; message?: string }>('/admin/cloud-functions', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function getCloudFunction(id: number | string) {
  return request<CloudFunctionDetail>(`/admin/cloud-functions/${id}`);
}

export async function updateCloudFunction(id: number | string, data: Partial<CloudFunctionPayload>) {
  return request<{ message: string }>(`/admin/cloud-functions/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function deleteCloudFunction(id: number | string) {
  return request<{ success: boolean }>(`/admin/cloud-functions/${id}`, { method: 'DELETE' });
}

export async function testCloudFunction(id: number | string, args: unknown) {
  return request<CloudFnTestResult>(`/admin/cloud-functions/${id}/test`, {
    method: 'POST',
    body: JSON.stringify({ args }),
  });
}

export async function getCloudFunctionLogs(id: number | string, page = 1, pageSize = 20) {
  return request<Paginated<CloudFunctionLog>>(
    `/admin/cloud-functions/${id}/logs?page=${page}&pageSize=${pageSize}`
  );
}

// ---------- 用户配置（按键精灵云端配置） ----------
export async function getUserConfigs(page = 1, pageSize = 20, keyword = '') {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (keyword) params.set('keyword', keyword);
  return request<Paginated<UserConfigItem>>(`/admin/user-configs?${params.toString()}`);
}

export async function getUserConfig(userId: string, projectName: string, configIndex: string) {
  return request<UserConfigDetail>(`/admin/user-configs/${userId}/${projectName}/${configIndex}`);
}

export async function deleteUserConfig(userId: string, projectName: string, configIndex: string) {
  return request<{ success: boolean }>(
    `/admin/user-configs/${userId}/${projectName}/${configIndex}`,
    { method: 'DELETE' }
  );
}

// ---------- 仪表盘统计 ----------
export async function getStats(days?: number): Promise<Stats> {
  const q = days ? `?days=${days}` : '';
  return request(`/admin/stats${q}`);
}

/** 在线会话实时列表（最近心跳前 50 条） */
export async function getOnlineSessions(): Promise<OnlineSession[]> {
  return request('/admin/stats/online-sessions');
}

// ---------- 应用管理 ----------
export interface AppFilters {
  name?: string;
  platform?: string;
  status?: string;
  remark?: string;
  availableStartFrom?: string;
  availableStartTo?: string;
  availableEndFrom?: string;
  availableEndTo?: string;
}

export interface AppPayload {
  name: string;
  platform?: string;
  status?: number;
  remark?: string;
  availableStartDate?: string | null;
  availableEndDate?: string | null;
  limitOnline?: boolean;
  onlineLimit?: number;
  verifyCode?: string;
  trialEnabled?: boolean;
  trialHours?: number;
  trialAllowFree?: boolean;
  minVersion?: string;
  announcement?: string;
  signMode?: 'dual' | 'compatible' | 'forced';
  kickOldDevice?: boolean;
  dayPoints?: number;
  weekPoints?: number;
  monthPoints?: number;
  quarterPoints?: number;
  halfYearPoints?: number;
  yearPoints?: number;
  permanentPoints?: number;
}

export interface Paginated<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}

export async function getApps(page = 1, pageSize = 20, filters: AppFilters = {}) {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  Object.entries(filters).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  return request<Paginated<App>>(`/admin/apps?${params.toString()}`);
}

export async function createApp(data: AppPayload) {
  return request<{ id: number; name: string; appId: string; appSecret: string }>('/admin/apps', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function getAppDetail(id: number) {
  return request<App>(`/admin/apps/${id}`);
}

export async function updateApp(id: number, data: AppPayload) {
  return request<{ id: number; success?: boolean }>(`/admin/apps/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function deleteApp(id: number) {
  return request<{ success: boolean }>(`/admin/apps/${id}`, {
    method: 'DELETE',
  });
}

export async function resetAppSecret(id: number) {
  return request<{ id: number; appSecret: string }>(`/admin/apps/${id}/reset-secret`, {
    method: 'POST',
  });
}

// ---------- 卡密管理 ----------
export interface CardFilters {
  appName?: string;
  batchNo?: string;
  cardCode?: string;
  cardType?: string;
  status?: string;
  remark?: string;
  bindStatus?: string;
  activatedAtFrom?: string;
  activatedAtTo?: string;
  expiresAtFrom?: string;
  expiresAtTo?: string;
}

export interface CardCreateResult {
  cards: Card[];
  batchNo: string;
  pointsDeducted: number;
  pointsBalance: number | null;
}

export async function getCards(page = 1, pageSize = 20, filters: CardFilters = {}) {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  Object.entries(filters).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  return request<Paginated<Card>>(`/admin/cards?${params.toString()}`);
}

export async function getCard(id: number) {
  return request<Card>(`/admin/cards/${id}`);
}

export async function createCards(data: {
  cardType: string;
  activationScope: string;
  appId?: number;
  quantity: number;
  deviceLimit?: number;
  batchNo?: string;
  remark?: string;
}) {
  return request<CardCreateResult>('/admin/cards', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function disableCard(id: number) {
  return request<{ success: boolean }>(`/admin/cards/${id}/disable`, { method: 'POST' });
}

export interface AdjustTimePayload {
  mode: 'relative' | 'absolute';
  /** relative 模式：单位 hour/day */
  unit?: 'hour' | 'day';
  /** relative 模式：数量（负数可减少到期时间） */
  amount?: number;
  /** absolute 模式：到期时间 ISO 字符串 */
  expiresAt?: string;
}

export async function adjustCardTime(id: number | string, payload: AdjustTimePayload) {
  return request<{ success: boolean; count: number }>(`/admin/cards/${id}/adjust-time`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function setCardDeviceLimit(id: number | string, deviceLimit: number) {
  return request<{ success: boolean; count: number }>(`/admin/cards/${id}/device-limit`, {
    method: 'POST',
    body: JSON.stringify({ deviceLimit }),
  });
}

export async function setCardRemark(id: number | string, remark: string) {
  return request<{ success: boolean; count: number }>(`/admin/cards/${id}/remark`, {
    method: 'PUT',
    body: JSON.stringify({ remark }),
  });
}

export async function deleteCard(id: number | string) {
  return request<{ success: boolean; count: number }>(`/admin/cards/${id}`, { method: 'DELETE' });
}

export async function unbindActivation(cardId: number, activationId: number) {
  return request<{ success: boolean }>(`/admin/cards/${cardId}/unbind/${activationId}`, {
    method: 'POST',
  });
}

export async function kickSession(cardId: number, sessionId: number) {
  return request<{ success: boolean }>(`/admin/cards/${cardId}/kick/${sessionId}`, {
    method: 'POST',
  });
}

export async function getActivations(cardId: number) {
  return request<Activation[]>(`/admin/cards/${cardId}/activations`);
}

export async function batchExportCards(ids: number[]) {
  return request<{ downloadUrl: string }>('/admin/cards/batch-export', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
}

// Batch operations
async function batchPost<T>(url: string, body: Record<string, unknown>): Promise<T> {
  return request<T>(url, { method: 'POST', body: JSON.stringify(body) });
}

export function batchDisableCards(ids: number[]) {
  return batchPost<{ success: boolean; count: number }>('/admin/cards/batch/disable', { ids });
}

export function batchEnableCards(ids: number[]) {
  return batchPost<{ success: boolean; count: number }>('/admin/cards/batch/enable', { ids });
}

export function batchAdjustTime(ids: number[], days: number) {
  return batchPost<{ success: boolean; count: number }>('/admin/cards/batch/adjust-time', { ids, days });
}

export function batchSetDeviceLimit(ids: number[], deviceLimit: number) {
  return batchPost<{ success: boolean; count: number }>('/admin/cards/batch/device-limit', { ids, deviceLimit });
}

export function batchSetRemark(ids: number[], remark: string) {
  return batchPost<{ success: boolean; count: number }>('/admin/cards/batch/remark', { ids, remark });
}

export function batchUnbind(ids: number[]) {
  return batchPost<{ success: boolean; count: number }>('/admin/cards/batch/unbind', { ids });
}

export function batchKick(ids: number[]) {
  return batchPost<{ success: boolean; count: number }>('/admin/cards/batch/kick', { ids });
}

export function batchDelete(ids: number[]) {
  return batchPost<{ success: boolean; count: number }>('/admin/cards/batch/delete', { ids });
}
