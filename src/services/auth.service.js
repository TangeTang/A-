const crypto = require('crypto');
const { z } = require('zod');
const { pool } = require('../config/mysql');
const { redis } = require('../config/redis');
const appModel = require('../models/app.model');
const cardModel = require('../models/card.model');
const activationModel = require('../models/activation.model');
const sessionModel = require('../models/session.model');
const errorCodes = require('../constants/error-codes');
const { sha256, decryptSecret, hmacSha256, safeEqualHex } = require('../utils/crypto');

// 签名时间窗口（秒），超过视为过期请求
const SIGN_WINDOW_SECONDS = 300;

// 签名鉴权（新）：appId + timestamp + nonce + sign
// 明文鉴权（旧，兼容）：appId + appSecret
const activateSchema = z.object({
  appId: z.string().length(32),
  cardCode: z.string().min(1).max(32),
  deviceId: z.string().min(1).max(64),
  version: z.string().max(32).optional(),
  timestamp: z.string().optional(),
  nonce: z.string().min(8).max(64).optional(),
  sign: z.string().length(64).optional(),
  appSecret: z.string().length(32).optional()
});

const trialSchema = z.object({
  appId: z.string().length(32),
  deviceId: z.string().min(1).max(64),
  version: z.string().max(32).optional(),
  timestamp: z.string().optional(),
  nonce: z.string().min(8).max(64).optional(),
  sign: z.string().length(64).optional(),
  appSecret: z.string().length(32).optional()
});

function createBusinessError(code, message, status = 400) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

async function persistRedisSession(token, payload) {
  try {
    await redis.set(`session:${token}`, JSON.stringify(payload), { EX: 86400 });
  } catch (e) {
    console.warn('Redis 缓存写入失败（服务继续运行）:', e.message);
  }
}

// 查应用并校验状态与可用日期（不含密钥/签名）
async function findValidApp(appId) {
  const app = await appModel.findAppByAppId(appId);
  if (!app) {
    throw createBusinessError(errorCodes.APP_NOT_FOUND, '应用不存在', 404);
  }
  if (app.status === 0) {
    throw createBusinessError(errorCodes.APP_DISABLED, '应用已禁用', 403);
  }

  // 应用可用日期校验
  const now = new Date();
  if (app.available_start_date && new Date(app.available_start_date) > now) {
    throw createBusinessError(errorCodes.APP_NOT_AVAILABLE, '应用未到可用起始日期', 403);
  }
  if (app.available_end_date && new Date(app.available_end_date) < now) {
    throw createBusinessError(errorCodes.APP_NOT_AVAILABLE, '应用已超过可用截止日期', 403);
  }
  return app;
}

// 身份校验：签名方式（新）或明文密钥方式（旧，兼容）
async function verifyAppAuth(app, data, extra = '') {
  // 签名鉴权模式：forced 只接受签名方式，明文密钥直接拒绝
  if (app.sign_mode === 'forced' && !data.sign) {
    throw createBusinessError(
      errorCodes.SIGN_INVALID,
      '该应用已启用强制签名鉴权，请携带 timestamp + nonce + sign 调用',
      401
    );
  }

  if (data.sign) {
    // 签名方式：HMAC-SHA256(appSecret, appId + timestamp + nonce + extra)
    if (!app.app_secret_enc) {
      throw createBusinessError(
        errorCodes.SIGN_INVALID,
        '该应用尚未启用签名鉴权，请在后台「重置密钥」后重试',
        401
      );
    }

    // 时间戳窗口校验（防重放）
    const ts = Number(data.timestamp);
    if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > SIGN_WINDOW_SECONDS) {
      throw createBusinessError(errorCodes.SIGN_EXPIRED, '请求已过期，请校准客户端时间', 401);
    }

    // nonce 防重放：同窗口内不可重复使用
    const nonceKey = `sign:${app.app_id}:${data.nonce}`;
    try {
      const ok = await redis.set(nonceKey, '1', { EX: SIGN_WINDOW_SECONDS, NX: true });
      if (!ok) {
        throw createBusinessError(errorCodes.SIGN_REPLAY, '请求重复提交，已被拒绝', 401);
      }
    } catch (e) {
      if (e && e.code === 'SIGN_REPLAY') throw e;
      // Redis 不可用时跳过 nonce 查重（不影响签名本身校验）
    }

    // HMAC 验签
    const rawSecret = decryptSecret(app.app_secret_enc);
    const expected = hmacSha256(rawSecret, `${data.appId}${data.timestamp}${data.nonce}${extra}`);
    if (!safeEqualHex(expected, data.sign)) {
      throw createBusinessError(errorCodes.SIGN_INVALID, '签名错误，请检查应用密钥与签名参数', 401);
    }
  } else if (data.appSecret) {
    // 旧方式：明文密钥比对
    const secretHash = sha256(data.appSecret);
    if (secretHash !== app.app_secret) {
      throw createBusinessError(errorCodes.APP_SECRET_MISMATCH, '应用密钥错误', 401);
    }
  } else {
    throw createBusinessError(errorCodes.APP_SECRET_MISMATCH, '缺少签名或应用密钥', 401);
  }
}

async function enforceOnlineLimit(app) {
  if (!app.limit_online || !app.online_limit || app.online_limit <= 0) return;
  const online = await appModel.countOnlineByApp(app.id);
  if (online >= app.online_limit) {
    if (app.kick_old_device) {
      const oldToken = await appModel.kickOldestByApp(app.id);
      if (oldToken) {
        try { await redis.del(`session:${oldToken}`); } catch (e) { /* ignore */ }
      }
    } else {
      throw createBusinessError(errorCodes.ONLINE_LIMIT_REACHED, '应用在线用户数已达上限', 403);
    }
  }
}

function checkVersion(app, version) {
  if (version && app.min_version) {
    const v = String(version).trim();
    const min = String(app.min_version).trim();
    const parse = (s) => s.split('.').map((n) => parseInt(n, 10) || 0);
    const a = parse(v);
    const b = parse(min);
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i++) {
      const x = a[i] || 0;
      const y = b[i] || 0;
      if (x < y) throw createBusinessError(errorCodes.VERSION_TOO_LOW, '客户端版本过低，请更新后使用', 403);
      if (x > y) break;
    }
  }
}

async function activate(payload) {
  const data = activateSchema.parse(payload);

  // 1. 查应用（含状态与可用日期）
  const app = await findValidApp(data.appId);

  // 2. 身份校验：签名（新）或明文密钥（旧）
  await verifyAppAuth(app, data, data.cardCode);

  // 3. 校验最低版本号
  checkVersion(app, data.version);

  // 4. 在线数限制
  await enforceOnlineLimit(app);

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // 4. 查卡密（行锁）
    const card = await cardModel.findCardByCodeForUpdate(data.cardCode, connection);
    if (!card) {
      throw createBusinessError(errorCodes.CARD_NOT_FOUND, '卡密不存在', 404);
    }
    if (card.status === 'disabled') {
      throw createBusinessError(errorCodes.CARD_DISABLED, '卡密已禁用', 403);
    }
    if (card.status === 'merged') {
      throw createBusinessError(errorCodes.CARD_DISABLED, '卡密已叠加使用，不可再次激活', 403);
    }
    if (card.status === 'expired') {
      throw createBusinessError(errorCodes.CARD_EXPIRED, '卡密已过期', 403);
    }

    // 5. 检查是否已过期
    if (card.expires_at && new Date(card.expires_at) <= new Date()) {
      await cardModel.updateCardStatus(card.id, 'expired');
      throw createBusinessError(errorCodes.CARD_EXPIRED, '卡密已过期', 403);
    }

    // 6. 检查激活范围
    const allActivations = await activationModel.findActivationsByCardId(card.id);
    if (card.activation_scope === 'single') {
      // 如果卡密绑定了指定应用，校验应用是否匹配
      if (card.app_id && card.app_id !== app.id) {
        throw createBusinessError(errorCodes.SCOPE_LIMITED, '该卡密已绑定到其他应用，不可在此应用激活', 403);
      }
      const otherAppActivation = allActivations.find(a => a.app_id !== app.id && a.status === 'active');
      if (otherAppActivation) {
        throw createBusinessError(errorCodes.SCOPE_LIMITED, '该卡密已在其他应用激活，单应用模式下不可重复使用', 403);
      }
    }
    // multi 模式：不做跨应用限制

    // 6.5 卡密叠加（同应用+同设备，新卡成为主卡）：
    // 旧卡 A 的剩余时长并入新卡 B，B 成为唯一有效卡（返回 B 的新令牌）；
    // A 立即到期作废（expired、到期时间=当前时间），A 的可用会话全部失效并清理缓存
    if (card.status === 'unused') {
      const stackTarget = await sessionModel.findStackableTarget(app.id, data.deviceId, card.id, connection);
      if (stackTarget) {
        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
        // 新卡到期 = 旧卡剩余时长 + 新卡全部时长
        const base = new Date(stackTarget.target_expires_at) > now ? new Date(stackTarget.target_expires_at) : now;
        const newExpiry = new Date(base.getTime() + card.valid_days * 24 * 60 * 60 * 1000);
        const remainDays = Math.max(0, Math.round((new Date(stackTarget.target_expires_at) - now) / 86400000));
        // 旧卡 A 立即作废：剩余时间并入新卡，会话全部失效
        await cardModel.markCardExpiredForMerge(connection, stackTarget.card_id, `剩余${remainDays}天已并入卡密 ${card.card_code}；${fmt(now)} 作废`);
        // 历史"已叠加"(merged) 卡到期残留（旧版本叠加逻辑遗留）一并置为作废时间
        await cardModel.expireLegacyMergedCards(connection);
        await activationModel.updateExpiresAt(connection, stackTarget.activation_id, now);
        const deadTokens = await sessionModel.expireAllSessionsByCard(connection, stackTarget.card_id);
        // 新卡 B 成为主卡，承载叠加后的总时长
        await cardModel.activateCardMerged(connection, card.id, newExpiry, `卡密 ${stackTarget.target_card_code} 剩余${remainDays}天已并入本卡`);
        // 为 B 创建激活记录 + 会话（同一事务连接，避免跨连接锁等待）
        const activationId = await activationModel.createActivation({
          cardId: card.id,
          appId: app.id,
          deviceLimit: card.device_limit,
          expiresAt: newExpiry
        }, connection);
        const token = crypto.randomBytes(32).toString('hex');
        const sessionId = await sessionModel.createSession({
          activationId,
          deviceId: data.deviceId,
          token
        }, connection);
        await connection.commit();
        // 清理旧卡会话缓存，写入新卡会话缓存
        for (const t of deadTokens) {
          try { await redis.del(`session:${t}`); } catch (e) { /* ignore */ }
        }
        await persistRedisSession(token, {
          sessionId,
          cardId: card.id,
          activationId,
          appId: app.id,
          deviceId: data.deviceId,
          status: 'online',
          expiresAt: newExpiry.toISOString()
        });
        return {
          token,
          expiresAt: newExpiry,
          merged: true,
          stackedFrom: stackTarget.target_card_code,
          remainingDaysMerged: remainDays
        };
      }
    }

    // 7. 查找或创建激活记录
    let activation = await activationModel.findActivationByCardAndApp(card.id, app.id);
    if (activation) {
      if (activation.status === 'unbound') {
        // 已解绑的激活重新激活
        await activationModel.updateActivationStatus(activation.id, 'active');
      }
      // 同一设备已有可用会话：幂等返回原令牌（支持"每次启动直接激活"的客户端，
      // 避免重复建会话导致堆积/触发设备上限）
      const usableSession = await sessionModel.findUsableSessionByDevice(activation.id, data.deviceId, connection);
      if (usableSession) {
        const expAt = activation.expires_at || card.expires_at;
        await connection.commit();
        await persistRedisSession(usableSession.token, {
          sessionId: usableSession.id,
          cardId: card.id,
          activationId: activation.id,
          appId: app.id,
          deviceId: data.deviceId,
          status: 'online',
          expiresAt: expAt ? new Date(expAt).toISOString() : null
        });
        return {
          token: usableSession.token,
          expiresAt: expAt,
          announcement: app.announcement || null
        };
      }
      // 检查设备限制
      const deviceCount = await activationModel.countActiveDevices(activation.id);
      if (deviceCount >= activation.device_limit) {
        throw createBusinessError(errorCodes.DEVICE_LIMIT_REACHED, '该应用下设备数已达上限', 403);
      }
    } else {
      // 新建激活记录
      const expiresAt = card.expires_at
        ? new Date(new Date(card.expires_at).getTime())
        : null;
      const activationId = await activationModel.createActivation({
        cardId: card.id,
        appId: app.id,
        deviceLimit: card.device_limit,
        expiresAt
      }, connection);
      activation = { id: activationId, device_limit: card.device_limit, expires_at: card.expires_at };
    }

    // 8. 生成 token 并创建会话
    const token = crypto.randomBytes(32).toString('hex');
    const sessionId = await sessionModel.createSession({
      activationId: activation.id,
      deviceId: data.deviceId,
      token
    }, connection);

    // 9. 更新卡密状态（首次激活）
    if (card.status === 'unused') {
      const now = new Date();
      const expiresAt = new Date(now.getTime() + card.valid_days * 24 * 60 * 60 * 1000);
      await cardModel.updateCardActivation(connection, {
        id: card.id,
        status: 'active',
        activatedAt: now,
        expiresAt
      });
      activation.expires_at = expiresAt;
    }

    await connection.commit();

    // 10. 写入 Redis 缓存
    await persistRedisSession(token, {
      sessionId,
      cardId: card.id,
      activationId: activation.id,
      appId: app.id,
      deviceId: data.deviceId,
      status: 'online',
      expiresAt: activation.expires_at ? new Date(activation.expires_at).toISOString() : null
    });

    return {
      token,
      expiresAt: activation.expires_at,
      announcement: app.announcement || null
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function trialActivate(payload) {
  const data = trialSchema.parse(payload);

  // 1. 查应用（含状态与可用日期）
  const app = await findValidApp(data.appId);

  // 2. 身份校验：签名（新）或明文密钥（旧）
  await verifyAppAuth(app, data);

  // 3. 试用开关校验
  if (!app.trial_enabled) {
    throw createBusinessError(errorCodes.TRIAL_NOT_ENABLED, '应用未开启试用', 403);
  }
  if (!app.trial_allow_free) {
    throw createBusinessError(errorCodes.TRIAL_NOT_ENABLED, '应用不允许免费试用', 403);
  }
  if (!app.trial_hours || app.trial_hours <= 0) {
    throw createBusinessError(errorCodes.TRIAL_NOT_ENABLED, '试用时长未配置', 403);
  }

  // 4. 校验最低版本号
  checkVersion(app, data.version);

  // 5. 在线数限制
  await enforceOnlineLimit(app);

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // 5. 该设备在该应用的试用记录（card_id = NULL 的试用激活）
    const [[existingTrial]] = await connection.execute(
      `SELECT a.id, a.expires_at, a.status
       FROM activations a
       JOIN sessions s ON s.activation_id = a.id
       WHERE a.card_id IS NULL AND a.app_id = ? AND s.device_id = ?
       ORDER BY a.id DESC
       LIMIT 1`,
      [app.id, data.deviceId]
    );

    if (existingTrial) {
      // 试用时间已用完：该设备本应用试用结束，无法再次试用
      const trialExpired = !existingTrial.expires_at || new Date(existingTrial.expires_at).getTime() <= Date.now();
      if (trialExpired) {
        throw createBusinessError(errorCodes.TRIAL_EXPIRED, '该设备试用已结束，无法再次试用该应用', 403);
      }
      // 试用未到期：复用现有会话（幂等返回原令牌），避免反复调用不断新开试用
      const usableSession = await sessionModel.findUsableSessionByDevice(existingTrial.id, data.deviceId, connection);
      if (usableSession) {
        await connection.commit();
        await persistRedisSession(usableSession.token, {
          sessionId: usableSession.id,
          cardId: null,
          activationId: existingTrial.id,
          appId: app.id,
          deviceId: data.deviceId,
          status: 'online',
          expiresAt: existingTrial.expires_at ? new Date(existingTrial.expires_at).toISOString() : null
        });
        return {
          token: usableSession.token,
          expiresAt: existingTrial.expires_at,
          trial: true,
          announcement: app.announcement || null
        };
      }
      // 试用期内会话被踢/失效：仍处于试用时间范围内，允许重新开会话续用
      const expiresAt = existingTrial.expires_at ? new Date(existingTrial.expires_at) : new Date(Date.now() + app.trial_hours * 60 * 60 * 1000);
      const token = crypto.randomBytes(32).toString('hex');
      const sessionId = await sessionModel.createSession({
        activationId: existingTrial.id,
        deviceId: data.deviceId,
        token
      }, connection);
      await connection.commit();
      await persistRedisSession(token, {
        sessionId,
        cardId: null,
        activationId: existingTrial.id,
        appId: app.id,
        deviceId: data.deviceId,
        status: 'online',
        expiresAt: expiresAt.toISOString()
      });
      return {
        token,
        expiresAt,
        trial: true,
        announcement: app.announcement || null
      };
    }

    // 6. 首次试用：创建试用激活记录（card_id = NULL）
    const expiresAt = new Date(Date.now() + app.trial_hours * 60 * 60 * 1000);
    const activationId = await activationModel.createActivation({
      cardId: null,
      appId: app.id,
      deviceLimit: 1,
      expiresAt
    }, connection);

    // 7. 创建会话
    const token = crypto.randomBytes(32).toString('hex');
    const sessionId = await sessionModel.createSession({
      activationId,
      deviceId: data.deviceId,
      token
    }, connection);

    await connection.commit();

    // 8. 写入 Redis 缓存
    await persistRedisSession(token, {
      sessionId,
      cardId: null,
      activationId,
      appId: app.id,
      deviceId: data.deviceId,
      status: 'online',
      expiresAt: expiresAt.toISOString()
    });

    return {
      token,
      expiresAt,
      trial: true,
      announcement: app.announcement || null
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function verify(token) {
  if (!token) {
    return { valid: false, reason: '缺少令牌' };
  }

  // 尝试 Redis 缓存
  let cached;
  try {
    cached = await redis.get(`session:${token}`);
  } catch (e) {
    console.warn('Redis 读取失败，回退到 MySQL');
  }

  if (cached) {
    const parsed = JSON.parse(cached);
    // 离线会话（心跳超时）不视为失效，允许恢复继续使用
    if (parsed.status && parsed.status !== 'online' && parsed.status !== 'offline') {
      return { valid: false, reason: '会话已失效' };
    }
    if (parsed.expiresAt && new Date(parsed.expiresAt) <= new Date()) {
      return { valid: false, reason: '会话已过期' };
    }
    return { valid: true, ...parsed };
  }

  // MySQL 回退
  const session = await sessionModel.findSessionByToken(token);
  if (!session) {
    return { valid: false, reason: '会话不存在' };
  }
  // 离线会话（心跳超时）不视为失效，允许恢复继续使用
  if (session.status !== 'online' && session.status !== 'offline') {
    return { valid: false, reason: '会话已失效' };
  }
  // 试用会话 card_id 为 NULL，用激活记录到期时间判断
  const expAt = session.card_expires_at || session.activation_expires_at;
  if (expAt && new Date(expAt) <= new Date()) {
    return { valid: false, reason: '会话已过期' };
  }
  if (session.card_status === 'disabled') {
    return { valid: false, reason: '卡密已禁用' };
  }

  // 应用可用日期校验
  const app = await appModel.findAppById(session.app_id);
  if (!app || app.status === 0) {
    return { valid: false, reason: '应用不可用' };
  }
  const now = new Date();
  if (app.available_start_date && new Date(app.available_start_date) > now) {
    return { valid: false, reason: '应用未到可用起始日期' };
  }
  if (app.available_end_date && new Date(app.available_end_date) < now) {
    return { valid: false, reason: '应用已超过可用截止日期' };
  }

  return {
    valid: true,
    sessionId: session.id,
    activationId: session.activation_id,
    cardId: session.card_id,
    appId: session.app_id,
    deviceId: session.device_id,
    expiresAt: expAt,
    announcement: app.announcement || null
  };
}

async function heartbeat(token) {
  if (!token) {
    throw createBusinessError(errorCodes.UNAUTHORIZED, '缺少令牌', 401);
  }

  const session = await sessionModel.findSessionByToken(token);
  if (!session) {
    throw createBusinessError(errorCodes.SESSION_NOT_FOUND, '会话不存在', 404);
  }

  // 应用可用日期 + 在线数限制
  const app = await appModel.findAppById(session.app_id);
  if (app) {
    if (app.status === 0) {
      throw createBusinessError(errorCodes.APP_DISABLED, '应用已禁用', 403);
    }
    const now = new Date();
    if (app.available_start_date && new Date(app.available_start_date) > now) {
      throw createBusinessError(errorCodes.APP_NOT_AVAILABLE, '应用未到可用起始日期', 403);
    }
    if (app.available_end_date && new Date(app.available_end_date) < now) {
      throw createBusinessError(errorCodes.APP_NOT_AVAILABLE, '应用已超过可用截止日期', 403);
    }
    await enforceOnlineLimit(app);
  }

  // 试用会话 card_id 为 NULL，用激活记录到期时间判断
  const expAt = session.card_expires_at || session.activation_expires_at;
  if (expAt && new Date(expAt) <= new Date()) {
    throw createBusinessError(errorCodes.CARD_EXPIRED, '会话已过期', 403);
  }
  // 终态会话直接报错（客户端据此重新激活）；离线会话（心跳超时被清理）允许通过心跳恢复在线，
  // 避免心跳间隔大于 TTL 时误报"已被踢下线"并导致反复重新激活、堆积会话
  if (session.status === 'kicked') {
    throw createBusinessError(errorCodes.SESSION_KICKED, '会话已被踢下线', 403);
  }
  if (session.status === 'disabled') {
    throw createBusinessError(errorCodes.SESSION_KICKED, '会话已被禁用', 403);
  }
  if (session.status === 'expired') {
    throw createBusinessError(errorCodes.SESSION_EXPIRED, '会话已过期', 403);
  }
  if (session.status === 'offline') {
    await sessionModel.updateSessionStatus(session.id, 'online');
    session.status = 'online';
  }
  if (session.card_status === 'disabled') {
    throw createBusinessError(errorCodes.CARD_DISABLED, '卡密已禁用', 403);
  }

  await sessionModel.updateHeartbeat(session.id);

  // 更新 Redis 缓存
  await persistRedisSession(token, {
    sessionId: session.id,
    cardId: session.card_id,
    activationId: session.activation_id,
    appId: session.app_id,
    deviceId: session.device_id,
    status: session.status,
    expiresAt: expAt ? new Date(expAt).toISOString() : null
  });

  return { success: true, announcement: app ? (app.announcement || null) : null };
}

async function logout(token) {
  if (!token) {
    throw createBusinessError(errorCodes.UNAUTHORIZED, '缺少令牌', 401);
  }

  const session = await sessionModel.findSessionByToken(token);
  if (session) {
    await sessionModel.updateSessionStatus(session.id, 'offline');
    try {
      await redis.del(`session:${token}`);
    } catch (e) {
      // Redis 不可用时忽略
    }
  }

  return { success: true };
}

module.exports = {
  activate,
  trialActivate,
  verify,
  heartbeat,
  logout,
  createBusinessError,
  findValidApp,
  verifyAppAuth
};
