const cloudFnService = require('../services/cloud-function.service');

function parsePagination(query = {}) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(query.pageSize, 10) || 20));
  return { page, pageSize };
}

function wrap(handler) {
  return async (req, res, next) => {
    try {
      const data = await handler(req);
      res.json(data);
    } catch (error) {
      next(error);
    }
  };
}

exports.listFns = wrap(async (req) => {
  const { page, pageSize } = parsePagination(req.query);
  return cloudFnService.listFns({ page, pageSize, keyword: req.query.keyword || '' });
});

exports.createFn = wrap(async (req) => {
  const result = await cloudFnService.createFn(req.admin, req.body);
  return { ...result, message: '云函数创建成功' };
});

exports.getFn = wrap(async (req) => cloudFnService.getFn(req.params.id));

exports.updateFn = wrap(async (req) => {
  await cloudFnService.updateFn(req.params.id, req.body);
  return { message: '云函数已更新' };
});

exports.deleteFn = wrap(async (req) => cloudFnService.deleteFn(req.params.id));

exports.testFn = wrap(async (req) => {
  const result = await cloudFnService.testFn(req.params.id, req.body.args);
  return result;
});

exports.listLogs = wrap(async (req) => {
  const { page, pageSize } = parsePagination(req.query);
  return cloudFnService.listLogs(req.params.id, { page, pageSize });
});
