const express = require('express');
const adminController = require('../controllers/admin.controller');
const adminAccountController = require('../controllers/admin-account.controller');
const cloudFnController = require('../controllers/cloud-function.controller');
const userConfigController = require('../controllers/user-config.controller');
const { requireAdmin, requireLevel } = require('../middlewares/admin.middleware');

const router = express.Router();

router.use(requireAdmin);

// 统计（所有登录用户可见）
router.get('/stats', adminController.getStats);
router.get('/stats/online-sessions', adminController.getOnlineSessions);

// 应用管理（1-2级可管理，3级代理仅可查看应用列表用于开卡）
router.get('/apps', adminController.listApps);
router.get('/apps/:id', requireLevel(2), adminController.getAppDetail);
router.post('/apps', requireLevel(2), adminController.createApp);
router.put('/apps/:id', requireLevel(2), adminController.updateApp);
router.delete('/apps/:id', requireLevel(2), adminController.deleteApp);
router.post('/apps/:id/reset-secret', requireLevel(2), adminController.resetAppSecret);

// 卡密（代理可开卡/查看自己的卡）
router.post('/cards', adminController.createCards);
router.get('/cards', adminController.listCards);
router.post('/cards/batch-export', requireLevel(2), adminController.batchExportCards);
router.post('/cards/batch/disable', requireLevel(2), adminController.batchDisableCards);
router.post('/cards/batch/enable', requireLevel(2), adminController.batchEnableCards);
router.post('/cards/batch/adjust-time', requireLevel(2), adminController.batchAdjustTime);
router.post('/cards/batch/device-limit', requireLevel(2), adminController.batchSetDeviceLimit);
router.post('/cards/batch/remark', requireLevel(2), adminController.batchSetRemark);
router.post('/cards/batch/unbind', requireLevel(2), adminController.batchUnbind);
router.post('/cards/batch/kick', requireLevel(2), adminController.batchKick);
router.post('/cards/batch/delete', requireLevel(2), adminController.batchDelete);
router.get('/cards/:id', adminController.getCardDetail);
router.post('/cards/:id/disable', requireLevel(2), adminController.disableCard);
router.post('/cards/:id/unbind/:activationId', requireLevel(2), adminController.unbindDevice);
router.post('/cards/:id/kick/:sessionId', requireLevel(2), adminController.kickSession);
router.get('/cards/:id/activations', requireLevel(2), adminController.listCardActivations);
router.post('/cards/:id/adjust-time', requireLevel(2), adminController.adjustCardTime);
router.post('/cards/:id/device-limit', requireLevel(2), adminController.setCardDeviceLimit);
router.put('/cards/:id/remark', requireLevel(2), adminController.setCardRemark);
router.delete('/cards/:id', requireLevel(2), adminController.deleteCard);

// 账号/代理管理（仅1级）
router.get('/accounts', requireLevel(1), adminAccountController.listAccounts);
router.post('/accounts', requireLevel(1), adminAccountController.createAccount);
router.post('/accounts/:id/adjust-points', requireLevel(1), adminAccountController.adjustPoints);
router.put('/accounts/:id', requireLevel(1), adminAccountController.updateAccountStatus);
router.get('/point-logs', requireLevel(1), adminAccountController.listPointLogs);

// 日志（1-2级可见）
router.get('/logs/operations', requireLevel(2), adminAccountController.listAdminLogs);
router.get('/logs/logins', requireLevel(2), adminAccountController.listLoginLogs);

// 云函数（仅1级平台主管理；代码执行能力敏感）
router.get('/cloud-functions', requireLevel(1), cloudFnController.listFns);
router.post('/cloud-functions', requireLevel(1), cloudFnController.createFn);
router.get('/cloud-functions/:id', requireLevel(1), cloudFnController.getFn);
router.put('/cloud-functions/:id', requireLevel(1), cloudFnController.updateFn);
router.delete('/cloud-functions/:id', requireLevel(1), cloudFnController.deleteFn);
router.post('/cloud-functions/:id/test', requireLevel(1), cloudFnController.testFn);
router.get('/cloud-functions/:id/logs', requireLevel(1), cloudFnController.listLogs);

// 用户配置（2级以上；查看按键精灵云端配置）
router.get('/user-configs', requireLevel(2), userConfigController.listAll);
router.get('/user-configs/:userId/:projectName/:configIndex', requireLevel(2), userConfigController.getDetail);
router.delete('/user-configs/:userId/:projectName/:configIndex', requireLevel(2), userConfigController.remove);

module.exports = router;
