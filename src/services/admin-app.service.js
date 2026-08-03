const { z } = require('zod');
const appModel = require('../models/app.model');
const { generateAppId, generateAppSecret, sha256, encryptSecret } = require('../utils/crypto');

const appSchema = z.object({
  name: z.string().min(1).max(120),
  platform: z.string().max(50).optional().nullable(),
  status: z.number().int().min(0).max(1).optional(),
  remark: z.string().max(255).optional().nullable(),
  availableStartDate: z.string().max(20).optional().nullable(),
  availableEndDate: z.string().max(20).optional().nullable(),
  limitOnline: z.boolean().optional(),
  onlineLimit: z.number().int().min(0).max(100000).optional(),
  verifyCode: z.string().max(64).optional().nullable(),
  trialEnabled: z.boolean().optional(),
  trialHours: z.number().int().min(0).max(87600).optional(),
  trialAllowFree: z.boolean().optional(),
  minVersion: z.string().max(32).optional().nullable(),
  announcement: z.string().max(255).optional().nullable(),
  signMode: z.enum(['dual', 'compatible', 'forced']).optional(),
  kickOldDevice: z.boolean().optional(),
  // 代理开卡积分价（0 = 代理不可开该卡型，支持最多两位小数；coerce 兼容 DECIMAL 返回的字符串）
  dayPoints: z.coerce.number().min(0).max(1000000).refine((v) => Math.round(v * 100) === v * 100, { message: '积分最多支持两位小数' }).optional(),
  weekPoints: z.coerce.number().min(0).max(1000000).refine((v) => Math.round(v * 100) === v * 100, { message: '积分最多支持两位小数' }).optional(),
  monthPoints: z.coerce.number().min(0).max(1000000).refine((v) => Math.round(v * 100) === v * 100, { message: '积分最多支持两位小数' }).optional(),
  quarterPoints: z.coerce.number().min(0).max(1000000).refine((v) => Math.round(v * 100) === v * 100, { message: '积分最多支持两位小数' }).optional(),
  halfYearPoints: z.coerce.number().min(0).max(1000000).refine((v) => Math.round(v * 100) === v * 100, { message: '积分最多支持两位小数' }).optional(),
  yearPoints: z.coerce.number().min(0).max(1000000).refine((v) => Math.round(v * 100) === v * 100, { message: '积分最多支持两位小数' }).optional(),
  permanentPoints: z.coerce.number().min(0).max(1000000).refine((v) => Math.round(v * 100) === v * 100, { message: '积分最多支持两位小数' }).optional()
});

function normalize(payload) {
  const data = appSchema.parse(payload);
  return {
    name: data.name,
    platform: data.platform || null,
    status: data.status === undefined ? undefined : Number(data.status),
    remark: data.remark || null,
    availableStartDate: data.availableStartDate || null,
    availableEndDate: data.availableEndDate || null,
    limitOnline: Boolean(data.limitOnline),
    onlineLimit: data.onlineLimit || 0,
    verifyCode: data.verifyCode || null,
    trialEnabled: Boolean(data.trialEnabled),
    trialHours: data.trialHours || 0,
    trialAllowFree: Boolean(data.trialAllowFree),
    minVersion: data.minVersion || null,
    announcement: data.announcement || null,
    signMode: data.signMode || 'dual',
    kickOldDevice: Boolean(data.kickOldDevice),
    dayPoints: data.dayPoints || 0,
    weekPoints: data.weekPoints || 0,
    monthPoints: data.monthPoints || 0,
    quarterPoints: data.quarterPoints || 0,
    halfYearPoints: data.halfYearPoints || 0,
    yearPoints: data.yearPoints || 0,
    permanentPoints: data.permanentPoints || 0
  };
}

function validateDates(payload) {
  const { availableStartDate, availableEndDate } = payload;
  if (availableStartDate && availableEndDate && availableStartDate > availableEndDate) {
    const error = new Error('应用可用起始日期不能晚于截止日期');
    error.code = 'VALIDATION_ERROR';
    error.status = 400;
    throw error;
  }
}

async function createApp(payload) {
  const data = normalize(payload);
  validateDates(data);
  const appId = generateAppId();
  const rawSecret = generateAppSecret();
  const secretHash = sha256(rawSecret);

  const id = await appModel.createApp({
    ...data,
    appId,
    appSecret: secretHash,
    appSecretEnc: encryptSecret(rawSecret)
  });

  return { id, name: data.name, appId, appSecret: rawSecret };
}

async function listApps(page = 1, pageSize = 20, filters = {}) {
  return appModel.listApps(page, pageSize, filters);
}

async function getAppDetail(id) {
  const app = await appModel.findAppById(id);
  if (!app) {
    const error = new Error('应用不存在');
    error.code = 'APP_NOT_FOUND';
    error.status = 404;
    throw error;
  }
  const { app_secret: _secret, ...rest } = app;
  return rest;
}

function formatDateInput(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function toCamel(obj) {
  const boolFields = ['limitOnline', 'trialEnabled', 'trialAllowFree', 'kickOldDevice'];
  // DECIMAL 列返回字符串，统一转 Number
  const numFields = ['onlineLimit', 'dayPoints', 'weekPoints', 'monthPoints', 'quarterPoints', 'halfYearPoints', 'yearPoints', 'permanentPoints'];
  const out = {};
  for (const [key, value] of Object.entries(obj)) {
    const camel = key.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
    out[camel] = boolFields.includes(camel)
      ? Boolean(value)
      : numFields.includes(camel)
        ? Number(value)
        : value instanceof Date
          ? formatDateInput(value)
          : value;
  }
  return out;
}

async function updateApp(id, payload) {
  const app = await appModel.findAppById(id);
  if (!app) {
    const error = new Error('应用不存在');
    error.code = 'APP_NOT_FOUND';
    error.status = 404;
    throw error;
  }
  // 将 DB 行转为 camelCase 再与提交字段合并，避免未提交字段被重置
  const data = normalize({ ...toCamel(app), ...payload });
  validateDates(data);
  await appModel.updateApp(id, data);
  return { id, ...data };
}

async function deleteApp(id) {
  const app = await appModel.findAppById(id);
  if (!app) {
    const error = new Error('应用不存在');
    error.code = 'APP_NOT_FOUND';
    error.status = 404;
    throw error;
  }
  await appModel.deleteApp(id);
  return { success: true };
}

async function resetAppSecret(id) {
  const app = await appModel.findAppById(id);
  if (!app) {
    const error = new Error('应用不存在');
    error.code = 'APP_NOT_FOUND';
    error.status = 404;
    throw error;
  }
  const rawSecret = generateAppSecret();
  const secretHash = sha256(rawSecret);
  await appModel.updateAppSecret(id, secretHash, encryptSecret(rawSecret));
  return { id, appSecret: rawSecret };
}

module.exports = {
  createApp,
  listApps,
  getAppDetail,
  updateApp,
  deleteApp,
  resetAppSecret,
  toCamel
};
