const { z } = require('zod');
const cardModel = require('../models/card.model');
const activationModel = require('../models/activation.model');
const sessionModel = require('../models/session.model');
const appModel = require('../models/app.model');
const adminUserModel = require('../models/admin-user.model');
const logModel = require('../models/log.model');
const { redis } = require('../config/redis');
const { generateCardCode } = require('../utils/crypto');

// 自动生成订单号（批次号）：B + 年月日时分秒 + 4位随机
function generateBatchNo() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const ts = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `B${ts}${rand}`;
}

const createCardsSchema = z.object({
  cardType: z.enum(['day', 'week', 'month', 'quarter', 'half_year', 'year', 'permanent']),
  activationScope: z.enum(['single', 'multi']).default('single'),
  appId: z.number().int().positive().optional(),
  quantity: z.number().int().positive().max(1000).default(1),
  deviceLimit: z.number().int().positive().optional(),
  batchNo: z.string().max(64).optional(),
  remark: z.string().max(255).optional()
});

async function createCards(payload, admin) {
  const data = createCardsSchema.parse(payload);

  // 单应用模式必须指定应用
  if (data.activationScope === 'single' && !data.appId) {
    throw Object.assign(new Error('单应用模式必须选择应用'), { code: 'VALIDATION_ERROR', status: 400 });
  }

  // 代理开卡：必须选择应用，按应用积分价扣分
  let pointsInfo = null;
  if (admin && admin.level === 3) {
    if (!data.appId) {
      throw Object.assign(new Error('代理开卡必须选择应用'), { code: 'VALIDATION_ERROR', status: 400 });
    }
    const app = await appModel.findAppById(data.appId);
    if (!app) {
      throw Object.assign(new Error('应用不存在'), { code: 'VALIDATION_ERROR', status: 404 });
    }
    const price = Number(app[`${data.cardType}_points`]) || 0;
    if (price <= 0) {
      throw Object.assign(new Error('该应用未设置此卡型积分价，代理不可开此类型'), { code: 'POINTS_PRICE_NOT_SET', status: 400 });
    }
    const total = price * data.quantity;
    if (admin.points < total) {
      throw Object.assign(new Error(`积分不足：需要 ${total}，当前余额 ${admin.points}`), { code: 'INSUFFICIENT_POINTS', status: 400 });
    }
    const ok = await adminUserModel.deductPoints(admin.id, total);
    if (!ok) {
      throw Object.assign(new Error('积分不足'), { code: 'INSUFFICIENT_POINTS', status: 400 });
    }
    const balanceAfter = admin.points - total;
    await logModel.insertPointLog({
      adminId: admin.id,
      username: admin.username,
      type: 'consume',
      points: -total,
      balanceAfter,
      remark: `开卡 ${data.quantity} 张 ${data.cardType}（${price} 积分/张）`,
      operatorId: admin.id,
      operatorName: admin.username,
    });
    pointsInfo = { price, total, balanceAfter };
  }

  // 如果指定了应用，校验应用是否存在
  if (data.appId && !(admin && admin.level === 3)) {
    const app = await appModel.findAppById(data.appId);
    if (!app) {
      throw Object.assign(new Error('应用不存在'), { code: 'VALIDATION_ERROR', status: 404 });
    }
  }

  const typeConfig = await cardModel.getCardTypeConfig(data.cardType);
  if (!typeConfig) {
    throw Object.assign(new Error('卡密类型不存在'), { code: 'VALIDATION_ERROR', status: 400 });
  }

  const validDays = typeConfig.valid_days;
  const batchNo = data.batchNo || generateBatchNo();
  const cards = [];
  for (let i = 0; i < data.quantity; i++) {
    const cardCode = generateCardCode();
    const id = await cardModel.createCard({
      cardCode,
      cardType: data.cardType,
      validDays,
      activationScope: data.activationScope,
      appId: data.activationScope === 'single' ? data.appId : null,
      deviceLimit: data.deviceLimit,
      batchNo,
      remark: data.remark,
      createdBy: admin ? admin.id : null,
      createdByName: admin ? admin.username : null
    });
    cards.push({ id, cardCode, cardType: data.cardType, validDays, activationScope: data.activationScope, batchNo });
  }

  return { cards, batchNo, pointsDeducted: pointsInfo ? pointsInfo.total : 0, pointsBalance: pointsInfo ? pointsInfo.balanceAfter : null };
}

async function listCards(page = 1, pageSize = 20, filters = {}, admin = null) {
  // 代理只能看到自己开的卡
  if (admin && admin.level === 3) {
    filters = { ...filters, createdBy: admin.id };
  }
  return cardModel.listCards(page, pageSize, filters);
}

async function getCardDetail(cardId) {
  const card = await cardModel.findCardById(cardId);
  if (!card) {
    throw Object.assign(new Error('卡密不存在'), { code: 'CARD_NOT_FOUND', status: 404 });
  }
  const activations = await activationModel.findActivationsByCardId(cardId);
  const sessions = [];
  for (const act of activations) {
    const actSessions = await sessionModel.findSessionsByActivationId(act.id);
    sessions.push(...actSessions);
  }
  return { ...card, activations, sessions };
}

async function disableCard(cardId) {
  const card = await cardModel.findCardById(cardId);
  if (!card) {
    throw Object.assign(new Error('卡密不存在'), { code: 'CARD_NOT_FOUND', status: 404 });
  }
  await cardModel.updateCardStatus(cardId, 'disabled');
  const tokens = await sessionModel.kickAllSessionsByCard(cardId);
  // 清除 Redis 缓存
  try {
    await Promise.all(tokens.map(t => redis.del(`session:${t}`)));
  } catch (e) {
    console.warn('Redis 清除缓存失败（服务继续运行）:', e.message);
  }
}

async function unbindDevice(cardId, activationId) {
  const card = await cardModel.findCardById(cardId);
  if (!card) {
    throw Object.assign(new Error('卡密不存在'), { code: 'CARD_NOT_FOUND', status: 404 });
  }
  const activation = await activationModel.findActivationById(activationId);
  if (!activation || activation.card_id !== cardId) {
    throw Object.assign(new Error('激活记录不存在'), { code: 'VALIDATION_ERROR', status: 404 });
  }
  await activationModel.updateActivationStatus(activationId, 'unbound');
  const sessions = await sessionModel.findSessionsByActivationId(activationId);
  const kickedTokens = [];
  for (const s of sessions) {
    if (s.status === 'online') {
      await sessionModel.updateSessionStatus(s.id, 'kicked');
      kickedTokens.push(s.token);
    }
  }
  // 清除 Redis 缓存
  try {
    await Promise.all(kickedTokens.map(t => redis.del(`session:${t}`)));
  } catch (e) {
    console.warn('Redis 清除缓存失败（服务继续运行）:', e.message);
  }
}

async function findSessionById(sessionId) {
  const { pool } = require('../config/mysql');
  const [rows] = await pool.execute('SELECT * FROM sessions WHERE id = ? LIMIT 1', [sessionId]);
  return rows[0] || null;
}

async function kickSessionById(cardId, sessionId) {
  const card = await cardModel.findCardById(cardId);
  if (!card) {
    throw Object.assign(new Error('卡密不存在'), { code: 'CARD_NOT_FOUND', status: 404 });
  }
  const session = await findSessionById(sessionId);
  if (!session) {
    throw Object.assign(new Error('会话不存在'), { code: 'SESSION_NOT_FOUND', status: 404 });
  }
  // Verify the session belongs to this card via activations
  const activation = await activationModel.findActivationById(session.activation_id);
  if (!activation || activation.card_id !== cardId) {
    throw Object.assign(new Error('会话不属于该卡密'), { code: 'VALIDATION_ERROR', status: 400 });
  }
  await sessionModel.updateSessionStatus(sessionId, 'kicked');
  // 清除 Redis 缓存
  try {
    await redis.del(`session:${session.token}`);
  } catch (e) {
    console.warn('Redis 清除缓存失败（服务继续运行）:', e.message);
  }
}

async function listCardActivations(cardId) {
  const card = await cardModel.findCardById(cardId);
  if (!card) {
    throw Object.assign(new Error('卡密不存在'), { code: 'CARD_NOT_FOUND', status: 404 });
  }
  return activationModel.findActivationsByCardId(cardId);
}

async function batchExportCards(cardIdList) {
  const cards = [];
  for (const id of cardIdList) {
    const card = await cardModel.findCardById(id);
    if (card) {
      const activations = await activationModel.findActivationsByCardId(id);
      cards.push({ ...card, activations });
    }
  }
  return cards;
}

function parseIds(rawIds) {
  const ids = (Array.isArray(rawIds) ? rawIds : []).map(Number).filter(n => Number.isInteger(n) && n > 0);
  if (ids.length === 0) {
    throw Object.assign(new Error('请选择卡密'), { code: 'VALIDATION_ERROR', status: 400 });
  }
  return [...new Set(ids)];
}

async function clearSessionsByCardIds(ids) {
  const tokens = await sessionModel.kickAllSessionsByCardIds(ids);
  try {
    await Promise.all(tokens.map(t => redis.del(`session:${t}`)));
  } catch (e) {
    console.warn('Redis 清除缓存失败（服务继续运行）:', e.message);
  }
}

async function batchDisableCards(rawIds) {
  const ids = parseIds(rawIds);
  const cards = await cardModel.findCardsByIds(ids);
  for (const card of cards) {
    if (card.status !== 'disabled') {
      await cardModel.updateCardStatus(card.id, 'disabled');
    }
  }
  await clearSessionsByCardIds(ids);
  return { success: true, count: cards.length };
}

async function batchEnableCards(rawIds) {
  const ids = parseIds(rawIds);
  const cards = await cardModel.findCardsByIds(ids);
  for (const card of cards) {
    if (card.status === 'disabled') {
      // 有激活记录的恢复为已激活，否则恢复为未使用
      const activations = await activationModel.findActivationsByCardId(card.id);
      const nextStatus = activations.length > 0 ? 'active' : 'unused';
      await cardModel.updateCardStatus(card.id, nextStatus);
    }
  }
  return { success: true, count: cards.length };
}

async function batchAdjustTime(rawIds, days) {
  const ids = parseIds(rawIds);
  const dayMs = Number(days) * 24 * 60 * 60 * 1000;
  if (!Number.isFinite(dayMs) || dayMs === 0) {
    throw Object.assign(new Error('调整天数无效'), { code: 'VALIDATION_ERROR', status: 400 });
  }
  const cards = await cardModel.findCardsByIds(ids);
  for (const card of cards) {
    const base = card.expires_at ? new Date(card.expires_at) : new Date();
    const next = new Date(base.getTime() + dayMs);
    await cardModel.updateCardExpiresAt(card.id, next);
    await activationModel.updateExpiresAtByCardId(card.id, next);
  }
  await clearSessionsByCardIds(ids);
  return { success: true, count: cards.length };
}

const UNIT_MS = { hour: 60 * 60 * 1000, day: 24 * 60 * 60 * 1000 };

// 单卡调整有效期：relative（增减时间，单位 hour/day，数量可负）/ absolute（指定到期时间）
async function adjustTime(cardId, payload = {}) {
  const { mode = 'relative', unit = 'day', amount = 0, expiresAt } = payload;
  const card = await cardModel.findCardById(Number(cardId));
  if (!card) {
    throw Object.assign(new Error('卡密不存在'), { code: 'CARD_NOT_FOUND', status: 404 });
  }

  let next;
  if (mode === 'absolute') {
    const t = new Date(expiresAt);
    if (Number.isNaN(t.getTime())) {
      throw Object.assign(new Error('到期时间无效'), { code: 'VALIDATION_ERROR', status: 400 });
    }
    next = t;
  } else {
    const unitMs = UNIT_MS[unit];
    if (!unitMs) {
      throw Object.assign(new Error('单位无效（hour/day）'), { code: 'VALIDATION_ERROR', status: 400 });
    }
    const n = Number(amount);
    if (!Number.isFinite(n) || n === 0) {
      throw Object.assign(new Error('数量必须是非零数字（负数可减少到期时间）'), { code: 'VALIDATION_ERROR', status: 400 });
    }
    const base = card.expires_at ? new Date(card.expires_at) : new Date();
    next = new Date(base.getTime() + n * unitMs);
  }

  await cardModel.updateCardExpiresAt(card.id, next);
  await activationModel.updateExpiresAtByCardId(card.id, next);
  await clearSessionsByCardIds([card.id]);
  return { success: true, count: 1 };
}

async function batchSetDeviceLimit(rawIds, deviceLimit) {
  const ids = parseIds(rawIds);
  const limit = Number(deviceLimit);
  if (!Number.isInteger(limit) || limit < 1) {
    throw Object.assign(new Error('开数必须为正整数'), { code: 'VALIDATION_ERROR', status: 400 });
  }
  const cards = await cardModel.findCardsByIds(ids);
  for (const card of cards) {
    await cardModel.updateCardDeviceLimit(card.id, limit);
  }
  return { success: true, count: cards.length };
}

async function batchSetRemark(rawIds, remark) {
  const ids = parseIds(rawIds);
  const cards = await cardModel.findCardsByIds(ids);
  for (const card of cards) {
    await cardModel.updateCardRemark(card.id, remark || null);
  }
  return { success: true, count: cards.length };
}

async function batchUnbind(rawIds) {
  const ids = parseIds(rawIds);
  const cards = await cardModel.findCardsByIds(ids);
  for (const card of cards) {
    await activationModel.unbindAllByCardId(card.id);
  }
  await clearSessionsByCardIds(ids);
  return { success: true, count: cards.length };
}

async function batchKick(rawIds) {
  const ids = parseIds(rawIds);
  await clearSessionsByCardIds(ids);
  return { success: true, count: ids.length };
}

async function batchDelete(rawIds) {
  const ids = parseIds(rawIds);
  const cards = await cardModel.findCardsByIds(ids);
  for (const card of cards) {
    await sessionModel.deleteByCardId(card.id);
    await activationModel.deleteByCardId(card.id);
    await cardModel.deleteCard(card.id);
  }
  return { success: true, count: cards.length };
}

module.exports = {
  createCards,
  listCards,
  getCardDetail,
  disableCard,
  unbindDevice,
  kickSession: kickSessionById,
  listCardActivations,
  batchExportCards,
  batchDisableCards,
  batchEnableCards,
  batchAdjustTime,
  adjustTime,
  batchSetDeviceLimit,
  batchSetRemark,
  batchUnbind,
  batchKick,
  batchDelete
};
