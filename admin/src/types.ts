export interface App {
  id: number;
  name: string;
  platform: string | null;
  appId: string;
  status: number;
  remark: string | null;
  availableStartDate: string | null;
  availableEndDate: string | null;
  limitOnline: number;
  onlineLimit: number;
  verifyCode: string | null;
  trialEnabled: number;
  trialHours: number;
  trialAllowFree: number;
  minVersion: string | null;
  announcement: string | null;
  signMode: 'dual' | 'compatible' | 'forced';
  signEnabled?: boolean;
  kickOldDevice: number;
  // 代理开卡积分价（0 = 代理不可开该卡型）
  dayPoints: number;
  weekPoints: number;
  monthPoints: number;
  quarterPoints: number;
  halfYearPoints: number;
  yearPoints: number;
  permanentPoints: number;
  createdAt: string;
}

export interface Card {
  id: number;
  cardCode: string;
  cardType: string;
  validDays: number;
  activationScope: 'single' | 'multi';
  appId: number | null;
  appName: string | null;
  deviceLimit: number;
  status: string;
  batchNo: string | null;
  remark: string | null;
  activatedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  createdBy: number | null;
  createdByName: string | null;
  activations?: Activation[];
  sessions?: Session[];
}

export interface Activation {
  id: number;
  cardId: number;
  appId: number;
  deviceLimit: number;
  status: string;
  activatedAt: string;
  expiresAt: string | null;
}

export interface Session {
  id: number;
  activationId: number;
  deviceId: string;
  token: string;
  status: string;
  heartbeatAt: string | null;
  createdAt: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Stats {
  scope: 'self' | 'all';
  days: number;
  totals: {
    apps: number;
    cards: number;
    activations: number;
    online: number;
    deviceSlots: number;
  };
  prevTotals: {
    cards: number;
    activations: number;
  };
  cardStatus: { status: string; count: number }[];
  cardTypes: { type: string; count: number }[];
  sessionStatus: { status: string; count: number }[];
  appsByDay: { date: string; count: number }[];
  cardsByDay: { date: string; count: number }[];
  activationsByDay: { date: string; count: number }[];
  topApps: { name: string; count: number }[];
}

export interface OnlineSession {
  sessionId: number;
  cardCode: string;
  cardType: string;
  appName: string;
  deviceId: string;
  loginAt: string;
  lastHeartbeat: string;
  expiresAt: string | null;
}

// ---------- 管理后台账号 ----------
export interface AdminUser {
  id: number;
  username: string;
  level: 1 | 2 | 3;
  points: number;
  status: number;
  remark: string | null;
  lastLoginAt: string | null;
  mustChangePassword: number;
  createdAt: string;
}

// ---------- 日志 ----------
export interface AdminLog {
  id: number;
  adminId: number | null;
  username: string | null;
  module: string;
  action: string;
  target: string | null;
  detail: string | null;
  ip: string | null;
  createdAt: string;
}

export interface LoginLog {
  id: number;
  username: string;
  success: number;
  message: string | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface PointLog {
  id: number;
  adminId: number | null;
  username: string;
  type: string;
  points: number;
  balanceAfter: number;
  remark: string | null;
  operatorId: number | null;
  operatorName: string | null;
  createdAt: string;
}

// ---------- 云函数 ----------
export interface CloudFunction {
  id: number;
  name: string;
  fnKey: string;
  description: string | null;
  appId: string;
  appName: string | null;
  timeoutMs: number;
  status: number;
  callCount: number;
  lastCalledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CloudFunctionDetail extends CloudFunction {
  code: string;
}

export interface CloudFunctionLog {
  id: number;
  fnId: number;
  appId: string | null;
  status: 'ok' | 'error' | 'timeout';
  latencyMs: number;
  errorMsg: string | null;
  createdAt: string;
}

export interface CloudFnTestResult {
  code: number | string;
  data?: unknown;
  message?: string;
}

// ---------- 用户配置（按键精灵云端配置） ----------
export interface UserConfigItem {
  userId: string;
  projectName: string;
  configIndex: string;
  legacy: boolean;
  updatedAt: string | null;
}

export interface UserConfigDetail extends UserConfigItem {
  config: unknown;
}

export const LEVEL_LABELS: Record<number, string> = {
  1: '平台主',
  2: '管理员',
  3: '代理',
};

export const CARD_TYPE_LABELS: Record<string, string> = {
  day: '天卡',
  week: '周卡',
  month: '月卡',
  quarter: '季卡',
  half_year: '半年卡',
  year: '年卡',
  permanent: '10年永久卡',
};
