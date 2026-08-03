const { pool } = require('../config/mysql');

async function createCard(payload) {
  const { cardCode, cardType, validDays, activationScope, appId, deviceLimit, batchNo, remark, createdBy, createdByName } = payload;
  const [result] = await pool.execute(
    `INSERT INTO cards (card_code, card_type, valid_days, activation_scope, app_id, device_limit, batch_no, remark, created_by, created_by_name)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [cardCode, cardType, validDays, activationScope, appId || null, deviceLimit || 1, batchNo || null, remark || null, createdBy || null, createdByName || null]
  );
  return result.insertId;
}

async function findCardByCodeForUpdate(cardCode, connection) {
  const [rows] = await connection.execute(
    'SELECT * FROM cards WHERE card_code = ? LIMIT 1 FOR UPDATE',
    [cardCode]
  );
  return rows[0] || null;
}

async function findCardById(id) {
  const [rows] = await pool.execute(
    `SELECT c.*, a.name AS app_name FROM cards c LEFT JOIN apps a ON c.app_id = a.id WHERE c.id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

async function updateCardActivation(connection, payload) {
  const { id, status, activatedAt, expiresAt } = payload;
  await connection.execute(
    'UPDATE cards SET status = ?, activated_at = ?, expires_at = ? WHERE id = ?',
    [status, activatedAt, expiresAt, id]
  );
}

// 卡密叠加（新方向）：旧卡立即作废，剩余时间并入新卡
async function markCardExpiredForMerge(connection, id, remark) {
  await connection.execute(
    "UPDATE cards SET status = 'expired', expires_at = NOW(), remark = CONCAT_WS('；', NULLIF(remark, ''), ?) WHERE id = ?",
    [remark, id]
  );
}

// 卡密叠加（新方向）：新卡成为主卡，承载叠加后的总时长
async function activateCardMerged(connection, id, expiresAt, remark) {
  await connection.execute(
    "UPDATE cards SET status = 'active', activated_at = NOW(), expires_at = ?, remark = CONCAT_WS('；', NULLIF(remark, ''), ?) WHERE id = ?",
    [expiresAt, remark, id]
  );
}

// 清理历史"已叠加"(merged) 卡：旧版本叠加逻辑只改状态未改到期，到期时间残留未来值，统一置为当前作废时间
async function expireLegacyMergedCards(connection) {
  await connection.execute(
    "UPDATE cards SET expires_at = NOW() WHERE status = 'merged' AND expires_at > NOW()"
  );
}

async function updateCardStatus(id, status) {
  await pool.execute('UPDATE cards SET status = ? WHERE id = ?', [status, id]);
}

async function listCards(page = 1, pageSize = 20, filters = {}) {
  const offset = (page - 1) * pageSize;
  const conditions = [];
  const params = [];
  const {
    appName, batchNo, cardCode, cardType, status, remark, bindStatus,
    activatedAtFrom, activatedAtTo, expiresAtFrom, expiresAtTo,
    createdBy
  } = filters;

  if (createdBy) {
    conditions.push('c.created_by = ?');
    params.push(Number(createdBy));
  }

  if (appName) {
    conditions.push('a.name LIKE ?');
    params.push(`%${appName}%`);
  }
  if (batchNo) {
    conditions.push('c.batch_no LIKE ?');
    params.push(`%${batchNo}%`);
  }
  if (cardCode) {
    conditions.push('c.card_code LIKE ?');
    params.push(`%${cardCode}%`);
  }
  if (cardType) {
    conditions.push('c.card_type = ?');
    params.push(cardType);
  }
  if (status) {
    conditions.push('c.status = ?');
    params.push(status);
  }
  if (remark) {
    conditions.push('c.remark LIKE ?');
    params.push(`%${remark}%`);
  }
  if (bindStatus === 'bound') {
    conditions.push('EXISTS (SELECT 1 FROM activations ac WHERE ac.card_id = c.id)');
  } else if (bindStatus === 'unbound') {
    conditions.push('NOT EXISTS (SELECT 1 FROM activations ac WHERE ac.card_id = c.id)');
  }
  if (activatedAtFrom) {
    conditions.push('c.activated_at >= ?');
    params.push(`${activatedAtFrom} 00:00:00`);
  }
  if (activatedAtTo) {
    conditions.push('c.activated_at <= ?');
    params.push(`${activatedAtTo} 23:59:59`);
  }
  if (expiresAtFrom) {
    conditions.push('c.expires_at >= ?');
    params.push(`${expiresAtFrom} 00:00:00`);
  }
  if (expiresAtTo) {
    conditions.push('c.expires_at <= ?');
    params.push(`${expiresAtTo} 23:59:59`);
  }

  const where = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';

  const [[{ count }]] = await pool.query(
    `SELECT COUNT(*) AS count FROM cards c LEFT JOIN apps a ON c.app_id = a.id ${where}`,
    params
  );

  const [rows] = await pool.query(
    `SELECT c.*, a.name AS app_name FROM cards c LEFT JOIN apps a ON c.app_id = a.id ${where} ORDER BY c.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  return { data: rows, total: count };
}

async function findCardsByIds(ids) {
  if (!ids || ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(',');
  const [rows] = await pool.query(
    `SELECT c.*, a.name AS app_name FROM cards c LEFT JOIN apps a ON c.app_id = a.id WHERE c.id IN (${placeholders})`,
    ids
  );
  return rows;
}

async function updateCardExpiresAt(id, expiresAt) {
  await pool.execute('UPDATE cards SET expires_at = ? WHERE id = ?', [expiresAt, id]);
}

async function updateCardDeviceLimit(id, deviceLimit) {
  await pool.execute('UPDATE cards SET device_limit = ? WHERE id = ?', [deviceLimit, id]);
}

async function updateCardRemark(id, remark) {
  await pool.execute('UPDATE cards SET remark = ? WHERE id = ?', [remark, id]);
}

async function deleteCard(id) {
  await pool.execute('DELETE FROM cards WHERE id = ?', [id]);
}

async function getCardTypeConfig(cardType) {
  const [rows] = await pool.execute(
    'SELECT * FROM card_type_configs WHERE `type` = ? LIMIT 1',
    [cardType]
  );
  return rows[0] || null;
}

module.exports = {
  createCard,
  findCardByCodeForUpdate,
  findCardById,
  findCardsByIds,
  updateCardActivation,
  markCardExpiredForMerge,
  activateCardMerged,
  expireLegacyMergedCards,
  updateCardStatus,
  updateCardExpiresAt,
  updateCardDeviceLimit,
  updateCardRemark,
  deleteCard,
  listCards,
  getCardTypeConfig
};
