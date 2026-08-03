const express = require('express');
const adminAuthController = require('../controllers/admin-auth.controller');
const { requireAdmin } = require('../middlewares/admin.middleware');
const { authLimiter } = require('../middlewares/rate-limit.middleware');

const router = express.Router();

router.post('/login', authLimiter, adminAuthController.login);

// 以下接口需要登录
router.use(requireAdmin);
router.get('/me', adminAuthController.me);
router.post('/password', adminAuthController.changePassword);

module.exports = router;
