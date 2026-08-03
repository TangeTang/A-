'use strict';

const userConfigService = require('../services/user-config.service');

async function listAll(req, res, next) {
  try {
    const { keyword, page = 1, pageSize = 20 } = req.query;
    const result = await userConfigService.listAll({
      keyword: String(keyword || ''),
      page: Math.max(1, Number(page) || 1),
      pageSize: Math.min(100, Math.max(1, Number(pageSize) || 20)),
    });
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function getDetail(req, res, next) {
  try {
    const { userId, projectName, configIndex } = req.params;
    const data = await userConfigService.getDetail({ userId, projectName, configIndex });
    res.json(data);
  } catch (error) {
    next(error);
  }
}

async function remove(req, res, next) {
  try {
    const { userId, projectName, configIndex } = req.params;
    const result = await userConfigService.remove({ userId, projectName, configIndex });
    res.json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
}

module.exports = { listAll, getDetail, remove };
