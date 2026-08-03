const { z } = require('zod');
const bcrypt = require('bcryptjs');
const adminUserModel = require('../models/admin-user.model');
const logModel = require('../models/log.model');
const { createBusinessError } = require('./auth.service');
const errorCodes = require('../constants/error-codes');

const createAccountSchema = z.object({
  username: z.string().min(3, '用户名至少3个字符').max(50),
  password: z.string().min(6, '密码至少6位').max(64),
  level: z.number().int().min(2).max(3, '新账号等级只能为 2 或 3'),
  remark: z.string().max(255).optional().nullable(),
});

async function listAccounts({ page, pageSize, level, keyword }) {
  return adminUserModel.list({ page, pageSize, level, keyword });
}

async function createAccount(operator, payload) {
  const data = createAccountSchema.parse(payload);
  const existing = await adminUserModel.findByUsername(data.username);
  if (existing) {
    throw createBusinessError(errorCodes.VALIDATION_ERROR, '用户名已存在', 400);
  }
  const hash = await bcrypt.hash(data.password, 10);
  const id = await adminUserModel.create({
    username: data.username,
    passwordHash: hash,
    level: data.level,
    remark: data.remark,
    mustChangePassword: 1,
  });
  await logModel.insertAdminLog({
    adminId: operator.id,
    username: operator.username,
    module: 'account',
    action: 'create',
    target: data.username,
    detail: `创建${data.level === 3 ? '代理' : '管理员'}账号`,
    ip: operator.ip,
  });
  return { id, username: data.username, level: data.level };
}

async function adjustPoints(operator, { targetId, points, remark }) {
  if (!Number.isFinite(points) || points === 0) {
    throw createBusinessError(errorCodes.VALIDATION_ERROR, '积分变动必须是非零数字（可含小数）', 400);
  }
  // 最多两位小数
  if (Math.round(points * 100) !== points * 100) {
    throw createBusinessError(errorCodes.VALIDATION_ERROR, '积分最多支持两位小数', 400);
  }
  const target = await adminUserModel.findById(targetId);
  if (!target) throw createBusinessError(errorCodes.ACCOUNT_DISABLED, '账号不存在', 404);

  const newBalance = target.points + points;
  if (newBalance < 0) {
    throw createBusinessError(errorCodes.INSUFFICIENT_POINTS, `积分不足，最多可扣减 ${target.points}`, 400);
  }
  await adminUserModel.setPoints(targetId, newBalance);
  await logModel.insertPointLog({
    adminId: target.id,
    username: target.username,
    type: points > 0 ? 'recharge' : 'adjust',
    points,
    balanceAfter: newBalance,
    remark: remark || (points > 0 ? '超管充值' : '超管扣减'),
    operatorId: operator.id,
    operatorName: operator.username,
  });
  await logModel.insertAdminLog({
    adminId: operator.id,
    username: operator.username,
    module: 'points',
    action: points > 0 ? 'recharge' : 'deduct',
    target: target.username,
    detail: `${points > 0 ? '增加' : '扣减'} ${Math.abs(points)} 积分，余额 ${newBalance}${remark ? '，备注：' + remark : ''}`,
    ip: operator.ip,
  });
  return { id: target.id, username: target.username, points: newBalance };
}

async function updateAccountStatus(operator, { targetId, status }) {
  const target = await adminUserModel.findById(targetId);
  if (!target) throw createBusinessError(errorCodes.ACCOUNT_DISABLED, '账号不存在', 404);
  if (target.level === 1) {
    throw createBusinessError(errorCodes.LEVEL_FORBIDDEN, '不能禁用平台主账号', 403);
  }
  await adminUserModel.updateStatus(targetId, status);
  await logModel.insertAdminLog({
    adminId: operator.id,
    username: operator.username,
    module: 'account',
    action: status ? 'enable' : 'disable',
    target: target.username,
    detail: `${status ? '启用' : '禁用'}账号`,
    ip: operator.ip,
  });
  return { success: true };
}

module.exports = { listAccounts, createAccount, adjustPoints, updateAccountStatus };
