const jwt = require('jsonwebtoken');
const env = require('../config/env');
const adminUserModel = require('../models/admin-user.model');
const { createBusinessError } = require('../services/auth.service');
const errorCodes = require('../constants/error-codes');

async function requireAdmin(req, res, next) {
  try {
    const header = req.header('Authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) {
      return next(createBusinessError(errorCodes.UNAUTHORIZED, '请先登录', 401));
    }
    let payload;
    try {
      payload = jwt.verify(token, env.jwtSecret);
    } catch {
      return next(createBusinessError(errorCodes.UNAUTHORIZED, '登录已过期，请重新登录', 401));
    }
    const admin = await adminUserModel.findById(payload.adminId);
    if (!admin || admin.status !== 1) {
      return next(createBusinessError(errorCodes.ACCOUNT_DISABLED, '账号不存在或已禁用', 403));
    }
    req.admin = {
      id: admin.id,
      username: admin.username,
      level: admin.level,
      points: admin.points,
    };
    // 首次登录强制改密：未修改初始密码前仅放行修改自身密码的接口
    if (admin.must_change_password === 1) {
      const isOwnPasswordChange = req.baseUrl === '/admin/auth' && req.path === '/password';
      if (!isOwnPasswordChange) {
        return next(createBusinessError(errorCodes.ADMIN_FORBIDDEN, '请先修改初始密码后再使用系统', 403));
      }
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

// 等级限制：req.admin.level <= maxLevel 才放行（1 级 > 2 级 > 3 级）
function requireLevel(maxLevel) {
  return (req, res, next) => {
    if (!req.admin || req.admin.level > maxLevel) {
      return next(createBusinessError(errorCodes.LEVEL_FORBIDDEN, '权限不足', 403));
    }
    return next();
  };
}

module.exports = { requireAdmin, requireLevel };
