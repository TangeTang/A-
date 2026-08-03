const { Worker } = require('worker_threads');
const path = require('path');
const crypto = require('crypto');
const { z } = require('zod');
const fnModel = require('../models/cloud-function.model');
const errorCodes = require('../constants/error-codes');
const authService = require('./auth.service');
const { sha256 } = require('../utils/crypto');

const fnSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(255).nullable().optional(),
  appId: z.string().length(32),
  code: z.string().min(10).max(100000),
  timeoutMs: z.coerce.number().int().min(1000).max(60000).optional(),
  status: z.coerce.number().int().min(0).max(1).optional()
});

// 客户端执行请求：复用激活接口的 HMAC 签名鉴权字段
const executeSchema = z.object({
  appId: z.string().length(32),
  fnKey: z.string().length(16),
  args: z.record(z.unknown()).optional(),
  timestamp: z.string().optional(),
  nonce: z.string().min(8).max(64).optional(),
  sign: z.string().length(64).optional(),
  appSecret: z.string().length(32).optional()
});

function createError(code, message, status = 400) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

async function createFn(admin, payload) {
  const data = fnSchema.parse(payload);
  const fnKey = crypto.randomBytes(8).toString('hex');
  const id = await fnModel.createFn({ ...data, fnKey, createdBy: admin.id });
  return { id, name: data.name, fnKey };
}

async function listFns(params) {
  return fnModel.listFns(params);
}

async function getFn(id) {
  const fn = await fnModel.findFnById(id);
  if (!fn) throw createError(errorCodes.FN_NOT_FOUND, '云函数不存在', 404);
  const { code } = fn;
  return { ...codeRow(fn), code };
}

function codeRow(r) {
  return {
    id: r.id,
    name: r.name,
    fnKey: r.fn_key,
    description: r.description,
    appId: r.app_id,
    timeoutMs: r.timeout_ms,
    status: r.status,
    callCount: r.call_count,
    lastCalledAt: r.last_called_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  };
}

async function updateFn(id, payload) {
  const fn = await fnModel.findFnById(id);
  if (!fn) throw createError(errorCodes.FN_NOT_FOUND, '云函数不存在', 404);
  // 以数据库现有值为基础合并提交字段，避免部分更新（如仅禁用）时缺少必填项
  const data = fnSchema.parse({
    name: fn.name,
    description: fn.description,
    appId: fn.app_id,
    code: fn.code,
    timeoutMs: fn.timeout_ms,
    status: fn.status,
    ...payload
  });
  await fnModel.updateFn(id, data);
  return { id, ...data };
}

async function deleteFn(id) {
  const fn = await fnModel.findFnById(id);
  if (!fn) throw createError(errorCodes.FN_NOT_FOUND, '云函数不存在', 404);
  await fnModel.deleteFn(id);
  return { success: true };
}

async function listLogs(fnId, params) {
  const fn = await fnModel.findFnById(fnId);
  if (!fn) throw createError(errorCodes.FN_NOT_FOUND, '云函数不存在', 404);
  return fnModel.listLogs({ fnId, ...params });
}

// 管理端测试执行：无需客户端签名
async function testFn(fnId, args) {
  const fn = await fnModel.findFnById(fnId);
  if (!fn) throw createError(errorCodes.FN_NOT_FOUND, '云函数不存在', 404);
  const appRow = await require('../models/app.model').findAppByAppId(fn.app_id);
  return executeInSandbox(fn, args, appRow || { app_id: fn.app_id, name: null });
}

// 客户端调用执行：应用 HMAC 签名鉴权
async function execute(payload) {
  const data = executeSchema.parse(payload);

  const fn = await fnModel.findFnByKey(data.fnKey);
  if (!fn) throw createError(errorCodes.FN_NOT_FOUND, '云函数不存在', 404);
  if (fn.status === 0) throw createError(errorCodes.FN_DISABLED, '云函数已禁用', 403);
  if (fn.app_id !== data.appId) {
    throw createError(errorCodes.APP_SECRET_MISMATCH, '当前应用无权调用该云函数', 403);
  }

  // 应用校验（状态 + 可用日期）
  const app = await authService.findValidApp(data.appId);

  // 签名：extra = cf:<fnKey>:<sha256(argsJson)>，参数被签名保护
  const argsJson = JSON.stringify(data.args || {});
  const extra = `cf:${data.fnKey}:${sha256(argsJson)}`;
  await authService.verifyAppAuth(app, data, extra);

  const result = await executeInSandbox(fn, data.args, app);
  if (result.code === 0) {
    await fnModel.updateCallStats(fn.id);
  }
  return result;
}

/**
 * 在沙箱中执行云函数。
 * @returns {{code: 0|string, data?: any, message?: string}}
 */
function executeInSandbox(fn, args, app) {
  return new Promise((resolve) => {
    const timeoutMs = fn.timeout_ms || 5000;
    const start = Date.now();
    const worker = new Worker(path.join(__dirname, '../workers/cloud-fn.worker.js'), {
      workerData: {
        code: fn.code,
        input: args,
        fnKey: fn.fn_key,
        fnName: fn.name,
        appId: app ? app.app_id : null,
        appName: app ? app.name : null,
        timeoutMs
      }
    });

    let settled = false;
    const recordLog = (status, latency, errorMsg) => {
      fnModel.addLog({
        fnId: fn.id,
        appId: app ? app.app_id : null,
        status,
        latencyMs: latency,
        errorMsg
      }).catch(() => {});
    };
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      worker.terminate().catch(() => {});
      recordLog('timeout', Date.now() - start, `执行超时（${timeoutMs}ms）`);
      resolve({ code: errorCodes.FN_TIMEOUT, message: `函数执行超时（${timeoutMs}ms）` });
    }, timeoutMs);

    worker.on('message', (msg) => {
      if (msg.type === 'result') {
        recordLog('ok', Date.now() - start, null);
        finish({ code: 0, data: msg.result });
      } else if (msg.type === 'error') {
        recordLog('error', Date.now() - start, String(msg.message).slice(0, 500));
        finish({ code: errorCodes.FN_ERROR, message: String(msg.message) });
      }
      // 'log' 消息暂不展示
    });

    worker.on('error', (err) => {
      recordLog('error', Date.now() - start, String(err.message).slice(0, 500));
      finish({ code: errorCodes.FN_ERROR, message: err.message });
    });

    worker.on('exit', (code) => {
      if (settled) return;
      recordLog('error', Date.now() - start, `函数异常退出（exit ${code}）`);
      finish({ code: errorCodes.FN_ERROR, message: '函数异常退出' });
    });
  });
}

module.exports = {
  createFn,
  listFns,
  getFn,
  updateFn,
  deleteFn,
  listLogs,
  testFn,
  execute
};
