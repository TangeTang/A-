const { pool } = require('../config/mysql');

async function createActivation(payload, connection) {
  const { cardId, appId, deviceLimit, expiresAt } = payload;
  // 传入事务连接时在事务内执行，保证与卡密/会话更新同一事务（叠加场景必须，否则锁等待超时）
  const db = connection || pool;
  const [result] = await db.execute(
    'INSERT INTO activations (card_id, app_id, device_limit, expires_at) VALUES (?, ?, ?, ?)',
    [cardId, appId, deviceLimit, expiresAt || null]
  );
  return result.insertId;
}

async function findActivationsByCardId(cardId) {
  const [rows] = await pool.execute(
    'SELECT * FROM activations WHERE card_id = ? ORDER BY id DESC',
    [cardId]
  );
  return rows;
}

async function findActivationByCardAndApp(cardId, appId) {
  const [rows] = await pool.execute(
    'SELECT * FROM activations WHERE card_id = ? AND app_id = ? LIMIT 1',
    [cardId, appId]
  );
  return rows[0] || null;
}

async function findActivationById(id) {
  const [rows] = await pool.execute(
    'SELECT * FROM activations WHERE id = ? LIMIT 1',
    [id]
  );
  return rows[0] || null;
}

async function updateActivationStatus(id, status) {
  await pool.execute(
    'UPDATE activations SET status = ? WHERE id = ?',
    [status, id]
  );
}

async function countActiveDevices(activationId) {
  const [[{ count }]] = await pool.execute(
    "SELECT COUNT(*) AS count FROM sessions WHERE activation_id = ? AND status IN ('online', 'offline')",
    [activationId]
  );
  return count;
}

async function unbindAllByCardId(cardId) {
  await pool.execute(
    "UPDATE activations SET status = 'unbound' WHERE card_id = ? AND status = 'active'",
    [cardId]
  );
}

async function updateExpiresAtByCardId(cardId, expiresAt) {
  await pool.execute(
    "UPDATE activations SET expires_at = ? WHERE card_id = ? AND status = 'active'",
    [expiresAt, cardId]
  );
}

// 卡密叠加：延长指定激活记录到期时间（事务连接）
async function updateExpiresAt(connection, id, expiresAt) {
  await connection.execute('UPDATE activations SET expires_at = ? WHERE id = ?', [expiresAt, id]);
}

async function deleteByCardId(cardId) {
  await pool.execute('DELETE FROM activations WHERE card_id = ?', [cardId]);
}

module.exports = {
  createActivation,
  findActivationsByCardId,
  findActivationByCardAndApp,
  findActivationById,
  updateActivationStatus,
  countActiveDevices,
  unbindAllByCardId,
  updateExpiresAtByCardId,
  updateExpiresAt,
  deleteByCardId
};
