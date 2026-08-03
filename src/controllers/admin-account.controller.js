const adminAccountService = require('../services/admin-account.service');
const logModel = require('../models/log.model');

async function listAccounts(req, res, next) {
  try {
    const page = parseInt(req.query.page) || 1;
    const pageSize = parseInt(req.query.pageSize) || 20;
    const result = await adminAccountService.listAccounts({
      page,
      pageSize,
      level: req.query.level || '',
      keyword: req.query.keyword || '',
    });
    res.json({ ...result, page, pageSize });
  } catch (error) {
    next(error);
  }
}

async function createAccount(req, res, next) {
  try {
    const result = await adminAccountService.createAccount(
      { ...req.admin, ip: req.ip },
      req.body
    );
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

async function adjustPoints(req, res, next) {
  try {
    const result = await adminAccountService.adjustPoints(
      { ...req.admin, ip: req.ip },
      { targetId: Number(req.params.id), points: Number(req.body.points), remark: req.body.remark }
    );
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function updateAccountStatus(req, res, next) {
  try {
    const result = await adminAccountService.updateAccountStatus(
      { ...req.admin, ip: req.ip },
      { targetId: Number(req.params.id), status: req.body.status }
    );
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function listPointLogs(req, res, next) {
  try {
    const page = parseInt(req.query.page) || 1;
    const pageSize = parseInt(req.query.pageSize) || 20;
    const result = await logModel.listPointLogs({
      page,
      pageSize,
      username: req.query.username || '',
      type: req.query.type || '',
      from: req.query.from || '',
      to: req.query.to || '',
    });
    res.json({ ...result, page, pageSize });
  } catch (error) {
    next(error);
  }
}

async function listAdminLogs(req, res, next) {
  try {
    const page = parseInt(req.query.page) || 1;
    const pageSize = parseInt(req.query.pageSize) || 20;
    const result = await logModel.listAdminLogs({
      page,
      pageSize,
      module: req.query.module || '',
      username: req.query.username || '',
      from: req.query.from || '',
      to: req.query.to || '',
    });
    res.json({ ...result, page, pageSize });
  } catch (error) {
    next(error);
  }
}

async function listLoginLogs(req, res, next) {
  try {
    const page = parseInt(req.query.page) || 1;
    const pageSize = parseInt(req.query.pageSize) || 20;
    const result = await logModel.listLoginLogs({
      page,
      pageSize,
      username: req.query.username || '',
      success: req.query.success || '',
      from: req.query.from || '',
      to: req.query.to || '',
    });
    res.json({ ...result, page, pageSize });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listAccounts,
  createAccount,
  adjustPoints,
  updateAccountStatus,
  listPointLogs,
  listAdminLogs,
  listLoginLogs,
};
