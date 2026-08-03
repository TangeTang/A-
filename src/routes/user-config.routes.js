'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const userConfigService = require('../services/user-config.service');

const router = express.Router();

// 按键精灵云端配置：限流防口令爆破（120 次/分钟/IP，比登录接口宽松以兼容轮询）
const userConfigLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, message: '请求过于频繁，请稍后再试' }
});

// 兼容按键精灵直接发 JSON 字符串 / 表单：全类型接管原始 body（express.json 处理过的会自动跳过）
router.use(express.text({ limit: '2mb', type: '*/*' }));
router.use(userConfigLimiter);

// 统一响应格式与原 user-config-service 保持一致：{ ok, message, ... }
function handle(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      const status = error.status || 500;
      if (status === 500) {
        console.error('用户配置服务错误:', error);
      }
      res.status(status).json({ ok: false, message: error.message || '服务器错误' });
    }
  };
}

router.post('/save', handle(async (req, res) => {
  const result = await userConfigService.save(req.body);
  res.json({ ok: true, message: '保存成功', ...result });
}));

router.get('/get', handle(async (req, res) => {
  const data = await userConfigService.get(req.query);
  res.json({ ok: true, data });
}));

router.get('/list/:userId/:projectName', handle(async (req, res) => {
  const result = await userConfigService.list(req.params.userId, req.params.projectName);
  res.json({ ok: true, ...result });
}));

module.exports = router;
