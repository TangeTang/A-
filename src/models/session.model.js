const { pool } = require('../config/mysql');

async function createSession(payload, connection) {
  const { activationId, deviceId, token } = payload;
  // 传入事务连接时在事务内执行，与激活记录同一事务提交（叠加场景必须，否则锁等待超时）
  const db = connection || pool;
  const [result] = await db.execute(
    'INSERT INTO sessions (activation_id, device_id, token) VALUES (?, ?, ?)',
    [activationId, deviceId, token]
  );
  return result.insertId;
}

async function findSessionByToken(token) {
  const [rows] = await pool.execute(
    `SELECT s.*, a.card_id, a.app_id, a.expires_at AS activation_expires_at,
            c.status AS card_status, c.expires_at AS card_expires_at
     FROM sessions s
     JOIN activations a ON a.id = s.activation_id
     LEFT JOIN cards c ON c.id = a.card_id
     WHERE s.token = ?
     LIMIT 1`,
    [token]
  );
  return rows[0] || null;
}

async function findSessionsByActivationId(activationId) {
  const [rows] = await pool.execute(
    'SELECT * FROM sessions WHERE activation_id = ? ORDER BY id DESC',
    [activationId]
  );
  return rows;
}

async function updateSessionStatus(id, status) {
  await pool.execute(
    'UPDATE sessions SET status = ? WHERE id = ?',
    [status, id]
  );
}

async function updateHeartbeat(id) {
  await pool.execute(
    "UPDATE sessions SET heartbeat_at = NOW(), status = 'online' WHERE id = ?",
    [id]
  );
}

async function kickAllSessionsByCard(cardId) {
  // 先查出所有要踢掉的 token
  const [tokens] = await pool.execute(
    `SELECT s.token FROM sessions s
     JOIN activations a ON a.id = s.activation_id
     WHERE a.card_id = ? AND s.status IN ('online', 'offline')`,
    [cardId]
  );
  // 踢掉会话（离线会话也要踢，否则心跳恢复可绕过踢下线）
  await pool.execute(
    `UPDATE sessions s
     JOIN activations a ON a.id = s.activation_id
     SET s.status = 'kicked'
     WHERE a.card_id = ? AND s.status IN ('online', 'offline')`,
    [cardId]
  );
  return tokens.map(r => r.token);
}

async function kickAllSessionsByCardIds(cardIds) {
  if (!cardIds || cardIds.length === 0) return [];
  const placeholders = cardIds.map(() => '?').join(',');
  const [tokens] = await pool.execute(
    `SELECT s.token FROM sessions s
     JOIN activations a ON a.id = s.activation_id
     WHERE a.card_id IN (${placeholders}) AND s.status IN ('online', 'offline')`,
    cardIds
  );
  await pool.execute(
    `UPDATE sessions s
     JOIN activations a ON a.id = s.activation_id
     SET s.status = 'kicked'
     WHERE a.card_id IN (${placeholders}) AND s.status IN ('online', 'offline')`,
    cardIds
  );
  return tokens.map(r => r.token);
}

async function deleteByCardId(cardId) {
  await pool.execute(
    `DELETE s FROM sessions s
     JOIN activations a ON a.id = s.activation_id
     WHERE a.card_id = ?`,
    [cardId]
  );
}

async function expireStaleSessions(ttlSeconds) {
  const [result] = await pool.execute(
    `UPDATE sessions
     SET status = 'offline'
     WHERE status = 'online'
       AND heartbeat_at < DATE_SUB(NOW(), INTERVAL ? SECOND)`,
    [ttlSeconds]
  );
  return result.affectedRows;
}

// 卡密叠加：查找同应用+同设备下可叠加的未过期卡密（取剩余时长最长的），排除指定卡密本身
async function findStackableTarget(appId, deviceId, excludeCardId, connection) {
  const [rows] = await connection.execute(
    `SELECT s.id AS session_id, s.token AS session_token, act.id AS activation_id,
            c.id AS card_id, c.card_code AS target_card_code, c.expires_at AS target_expires_at
     FROM sessions s
     JOIN activations act ON act.id = s.activation_id
     JOIN cards c ON c.id = act.card_id
     WHERE act.app_id = ?
       AND act.status = 'active'
       AND s.device_id = ?
       AND s.status IN ('online', 'offline')
       AND c.status = 'active'
       AND c.expires_at > NOW()
       AND c.id <> ?
     ORDER BY c.expires_at DESC, s.id DESC
     LIMIT 1`,
    [appId, deviceId, excludeCardId]
  );
  return rows[0] || null;
}

// 同一激活记录+设备下仍可用的会话（幂等重激活用：同卡同设备重复激活直接返回原令牌）
async function findUsableSessionByDevice(activationId, deviceId, connection) {
  const [rows] = await connection.execute(
    `SELECT * FROM sessions WHERE activation_id = ? AND device_id = ? AND status IN ('online','offline') ORDER BY id DESC LIMIT 1`,
    [activationId, deviceId]
  );
  return rows[0] || null;
}

// 卡密叠加（新方向）：旧卡作废时将其全部可用会话置为已过期，返回 token 列表（事务连接）
async function expireAllSessionsByCard(connection, cardId) {
  const [tokens] = await connection.execute(
    `SELECT s.token FROM sessions s
     JOIN activations a ON a.id = s.activation_id
     WHERE a.card_id = ? AND s.status IN ('online', 'offline')`,
    [cardId]
  );
  await connection.execute(
    `UPDATE sessions s
     JOIN activations a ON a.id = s.activation_id
     SET s.status = 'expired'
     WHERE a.card_id = ? AND s.status IN ('online', 'offline')`,
    [cardId]
  );
  return tokens.map(r => r.token);
}

module.exports = {
  createSession,
  findSessionByToken,
  findSessionsByActivationId,
  updateSessionStatus,
  updateHeartbeat,
  kickAllSessionsByCard,
  kickAllSessionsByCardIds,
  deleteByCardId,
  expireStaleSessions,
  findStackableTarget,
  findUsableSessionByDevice,
  expireAllSessionsByCard
};
