const adminAuthService = require('../services/admin-auth.service');
const logModel = require('../models/log.model');

async function login(req, res, next) {
  try {
    const { username, password } = req.body || {};
    const result = await adminAuthService.login({
      username,
      password,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
    });
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function me(req, res, next) {
  try {
    const admin = await adminAuthService.me(req.admin.id);
    res.json({ admin });
  } catch (error) {
    next(error);
  }
}

async function changePassword(req, res, next) {
  try {
    const { oldPassword, newPassword } = req.body || {};
    await adminAuthService.changePassword({ adminId: req.admin.id, oldPassword, newPassword });
    await logModel.insertAdminLog({
      adminId: req.admin.id,
      username: req.admin.username,
      module: 'account',
      action: 'change_password',
      target: req.admin.username,
      detail: '修改登录密码',
      ip: req.ip,
    });
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
}

module.exports = { login, me, changePassword };
