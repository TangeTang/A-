const express = require('express');
const authController = require('../controllers/auth.controller');
const { authLimiter } = require('../middlewares/rate-limit.middleware');

const router = express.Router();

// 客户端接口同时支持 POST（body）与 GET（URL query），方便按键精灵 HttpGet 调用
router.all('/activate', authLimiter, authController.activate);
router.all('/trial', authLimiter, authController.trialActivate);
router.all('/verify', authLimiter, authController.verify);
router.all('/heartbeat', authLimiter, authController.heartbeat);
router.all('/logout', authLimiter, authController.logout);
router.all('/cloud-function/execute', authLimiter, authController.executeCloudFunction);

// 兼容按键精灵：参数放 URL path（避免 URL 含 & 特殊字符时的兼容问题）
// 路由匹配后把 req.params 合并进 req.body，再交给 controller
const mergeParams = (handler) => (req, res, next) => {
  req.body = { ...req.body, ...req.params };
  return handler(req, res, next);
};

router.get('/activate/:appId/:appSecret/:cardCode/:deviceId/:version', authLimiter, mergeParams(authController.activate));
// 签名版激活：参数为 appId/timestamp/nonce/sign/cardCode/deviceId/version（sign = HMAC-SHA256(appSecret, appId+timestamp+nonce+cardCode)）
router.get('/activate/:appId/:timestamp/:nonce/:sign/:cardCode/:deviceId/:version', authLimiter, mergeParams(authController.activate));
router.get('/verify/:token', authLimiter, mergeParams(authController.verify));
router.get('/heartbeat/:token', authLimiter, mergeParams(authController.heartbeat));
router.get('/logout/:token', authLimiter, mergeParams(authController.logout));

module.exports = router;
