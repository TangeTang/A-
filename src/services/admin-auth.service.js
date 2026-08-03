const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const env = require('../config/env');
const adminUserModel = require('../models/admin-user.model');
const logModel = require('../models/log.model');
const { createBusinessError } = require('./auth.service');
const errorCodes = require('../constants/error-codes');

async function login({ username, password, ip, userAgent }) {
  const admin = await adminUserModel.findByUsername(username);
  if (!admin || !(await bcrypt.compare(password, admin.password_hash))) {
    await logModel.insertLoginLog({ username, success: 0, message: '用户名或密码错误', ip, userAgent });
    throw createBusinessError(errorCodes.AUTH_INVALID, '用户名或密码错误', 401);
  }
  if (admin.status !== 1) {
    await logModel.insertLoginLog({ username, success: 0, message: '账号已禁用', ip, userAgent });
    throw createBusinessError(errorCodes.ACCOUNT_DISABLED, '账号已禁用', 403);
  }
  await adminUserModel.updateLastLogin(admin.id, new Date());
  await logModel.insertLoginLog({ username, success: 1, message: '登录成功', ip, userAgent });
  const token = jwt.sign(
    { adminId: admin.id, username: admin.username, level: admin.level },
    env.jwtSecret,
    { expiresIn: '7d' }
  );
  return { token, admin: adminUserModel.toPublic(admin) };
}

async function me(adminId) {
  const admin = await adminUserModel.findById(adminId);
  if (!admin) throw createBusinessError(errorCodes.ACCOUNT_DISABLED, '账号不存在', 404);
  return adminUserModel.toPublic(admin);
}

async function changePassword({ adminId, oldPassword, newPassword }) {
  const admin = await adminUserModel.findById(adminId);
  if (!admin || !(await bcrypt.compare(oldPassword, admin.password_hash))) {
    throw createBusinessError(errorCodes.OLD_PASSWORD_WRONG, '原密码错误', 400);
  }
  const hash = await bcrypt.hash(newPassword, 10);
  await adminUserModel.updatePassword(adminId, hash);
  return { success: true };
}

module.exports = { login, me, changePassword };
