const adminAppService = require('../services/admin-app.service');
const adminCardService = require('../services/admin-card.service');
const adminStatsService = require('../services/admin-stats.service');
const logModel = require('../models/log.model');

function logAdmin(req, module, action, target, detail) {
  return logModel.insertAdminLog({
    adminId: req.admin.id,
    username: req.admin.username,
    module,
    action,
    target,
    detail,
    ip: req.ip,
  });
}

async function getStats(req, res, next) {
  try {
    const result = await adminStatsService.getStats(req.admin, req.query.days);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function getOnlineSessions(req, res, next) {
  try {
    const result = await adminStatsService.getOnlineSessions(req.admin);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function createApp(req, res, next) {
  try {
    const result = await adminAppService.createApp(req.body);
    await logAdmin(req, 'apps', 'create', result.name, `创建应用 ${result.name}`);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

async function listApps(req, res, next) {
  try {
    const page = parseInt(req.query.page) || 1;
    const pageSize = parseInt(req.query.pageSize) || 20;
    const filters = {
      name: req.query.name || '',
      platform: req.query.platform || '',
      status: req.query.status || '',
      remark: req.query.remark || '',
      availableStartFrom: req.query.availableStartFrom || '',
      availableStartTo: req.query.availableStartTo || '',
      availableEndFrom: req.query.availableEndFrom || '',
      availableEndTo: req.query.availableEndTo || ''
    };
    const result = await adminAppService.listApps(page, pageSize, filters);
    // 转 camelCase（前端字段格式），剔除密钥类敏感字段，标记签名鉴权是否已启用
    result.data = (result.data || []).map((row) => {
      const { app_secret: _s, app_secret_enc: _e, ...rest } = row;
      return { ...adminAppService.toCamel(rest), signEnabled: !!row.app_secret_enc };
    });
    res.json({ ...result, page, pageSize });
  } catch (error) {
    next(error);
  }
}

async function getAppDetail(req, res, next) {
  try {
    const result = await adminAppService.getAppDetail(Number(req.params.id));
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function updateApp(req, res, next) {
  try {
    const result = await adminAppService.updateApp(Number(req.params.id), req.body);
    await logAdmin(req, 'apps', 'update', String(req.params.id), `编辑应用 ${result.name}`);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function deleteApp(req, res, next) {
  try {
    const result = await adminAppService.deleteApp(Number(req.params.id));
    await logAdmin(req, 'apps', 'delete', String(req.params.id), '删除应用');
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function resetAppSecret(req, res, next) {
  try {
    const result = await adminAppService.resetAppSecret(Number(req.params.id));
    await logAdmin(req, 'apps', 'reset_secret', String(req.params.id), '重置应用密钥');
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function createCards(req, res, next) {
  try {
    const result = await adminCardService.createCards(req.body, req.admin);
    if (req.admin.level <= 2) {
      await logModel.insertAdminLog({
        adminId: req.admin.id,
        username: req.admin.username,
        module: 'cards',
        action: 'create',
        target: result.batchNo,
        detail: `创建 ${result.cards.length} 张卡密`,
        ip: req.ip,
      });
    }
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

async function listCards(req, res, next) {
  try {
    const page = parseInt(req.query.page) || 1;
    const pageSize = parseInt(req.query.pageSize) || 20;
    const filters = {
      appName: req.query.appName || '',
      batchNo: req.query.batchNo || '',
      cardCode: req.query.cardCode || '',
      cardType: req.query.cardType || '',
      status: req.query.status || '',
      remark: req.query.remark || '',
      bindStatus: req.query.bindStatus || '',
      activatedAtFrom: req.query.activatedAtFrom || '',
      activatedAtTo: req.query.activatedAtTo || '',
      expiresAtFrom: req.query.expiresAtFrom || '',
      expiresAtTo: req.query.expiresAtTo || ''
    };
    const result = await adminCardService.listCards(page, pageSize, filters, req.admin);
    res.json({ ...result, page, pageSize });
  } catch (error) {
    next(error);
  }
}

async function getCardDetail(req, res, next) {
  try {
    const result = await adminCardService.getCardDetail(Number(req.params.id));
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function disableCard(req, res, next) {
  try {
    await adminCardService.disableCard(Number(req.params.id));
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
}

async function unbindDevice(req, res, next) {
  try {
    await adminCardService.unbindDevice(
      Number(req.params.id),
      Number(req.params.activationId)
    );
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
}

async function kickSession(req, res, next) {
  try {
    await adminCardService.kickSession(
      Number(req.params.id),
      Number(req.params.sessionId)
    );
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
}

async function listCardActivations(req, res, next) {
  try {
    const result = await adminCardService.listCardActivations(Number(req.params.id));
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function batchExportCards(req, res, next) {
  try {
    const ids = (req.body.ids || []).map(Number);
    const result = await adminCardService.batchExportCards(ids);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function batchDisableCards(req, res, next) {
  try {
    const result = await adminCardService.batchDisableCards(req.body.ids);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function batchEnableCards(req, res, next) {
  try {
    const result = await adminCardService.batchEnableCards(req.body.ids);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function batchAdjustTime(req, res, next) {
  try {
    const result = await adminCardService.batchAdjustTime(req.body.ids, req.body.days);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function batchSetDeviceLimit(req, res, next) {
  try {
    const result = await adminCardService.batchSetDeviceLimit(req.body.ids, req.body.deviceLimit);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function batchSetRemark(req, res, next) {
  try {
    const result = await adminCardService.batchSetRemark(req.body.ids, req.body.remark);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function batchUnbind(req, res, next) {
  try {
    const result = await adminCardService.batchUnbind(req.body.ids);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function batchKick(req, res, next) {
  try {
    const result = await adminCardService.batchKick(req.body.ids);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function batchDelete(req, res, next) {
  try {
    const result = await adminCardService.batchDelete(req.body.ids);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

// ---------- 单卡操作（复用批量 service，传单 id 数组） ----------

async function adjustCardTime(req, res, next) {
  try {
    const result = await adminCardService.adjustTime(req.params.id, req.body);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function setCardDeviceLimit(req, res, next) {
  try {
    const result = await adminCardService.batchSetDeviceLimit([req.params.id], req.body.deviceLimit);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function setCardRemark(req, res, next) {
  try {
    const result = await adminCardService.batchSetRemark([req.params.id], req.body.remark);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function deleteCard(req, res, next) {
  try {
    const result = await adminCardService.batchDelete([req.params.id]);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getStats,
  getOnlineSessions,
  createApp,
  listApps,
  getAppDetail,
  updateApp,
  deleteApp,
  resetAppSecret,
  createCards,
  listCards,
  getCardDetail,
  disableCard,
  unbindDevice,
  kickSession,
  listCardActivations,
  batchExportCards,
  batchDisableCards,
  batchEnableCards,
  batchAdjustTime,
  batchSetDeviceLimit,
  batchSetRemark,
  adjustCardTime,
  setCardDeviceLimit,
  setCardRemark,
  deleteCard,
  batchUnbind,
  batchKick,
  batchDelete
};
