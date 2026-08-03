const { pool } = require('../config/mysql');

// ---------- 登录日志 ----------
async function insertLoginLog({ username, success, message, ip, userAgent }) {
  await pool.execute(
    'INSERT INTO login_logs (username, success, message, ip, user_agent) VALUES (?, ?, ?, ?, ?)',
    [username, success ? 1 : 0, message || null, ip || null, (userAgent || '').slice(0, 255) || null]
  );
}

async function listLoginLogs({ page = 1, pageSize = 20, username, success, from, to } = {}) {
  const offset = (page - 1) * pageSize;
  const conditions = [];
  const params = [];
  if (username) {
    conditions.push('username LIKE ?');
    params.push(`%${username}%`);
  }
  if (success === '1' || success === '0') {
    conditions.push('success = ?');
    params.push(Number(success));
  }
  if (from) {
    conditions.push('created_at >= ?');
    params.push(`${from} 00:00:00`);
  }
  if (to) {
    conditions.push('created_at <= ?');
    params.push(`${to} 23:59:59`);
  }
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const [[{ count }]] = await pool.query(`SELECT COUNT(*) AS count FROM login_logs ${where}`, params);
  const [rows] = await pool.query(
    `SELECT * FROM login_logs ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return { data: rows, total: count };
}

// ---------- 操作日志 ----------
async function insertAdminLog({ adminId, username, module, action, target, detail, ip }) {
  await pool.execute(
    'INSERT INTO admin_logs (admin_id, username, module, action, target, detail, ip) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [adminId || null, username || null, module, action, target || null, detail || null, ip || null]
  );
}

async function listAdminLogs({ page = 1, pageSize = 20, module, username, from, to } = {}) {
  const offset = (page - 1) * pageSize;
  const conditions = [];
  const params = [];
  if (module) {
    conditions.push('module = ?');
    params.push(module);
  }
  if (username) {
    conditions.push('username LIKE ?');
    params.push(`%${username}%`);
  }
  if (from) {
    conditions.push('created_at >= ?');
    params.push(`${from} 00:00:00`);
  }
  if (to) {
    conditions.push('created_at <= ?');
    params.push(`${to} 23:59:59`);
  }
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const [[{ count }]] = await pool.query(`SELECT COUNT(*) AS count FROM admin_logs ${where}`, params);
  const [rows] = await pool.query(
    `SELECT * FROM admin_logs ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return { data: rows, total: count };
}

// ---------- 积分流水 ----------
async function insertPointLog({ adminId, username, type, points, balanceAfter, remark, operatorId, operatorName }) {
  await pool.execute(
    `INSERT INTO point_logs (admin_id, username, type, points, balance_after, remark, operator_id, operator_name)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [adminId, username, type, points, balanceAfter, remark || null, operatorId || null, operatorName || null]
  );
}

async function listPointLogs({ page = 1, pageSize = 20, username, type, from, to } = {}) {
  const offset = (page - 1) * pageSize;
  const conditions = [];
  const params = [];
  if (username) {
    conditions.push('username LIKE ?');
    params.push(`%${username}%`);
  }
  if (type) {
    conditions.push('type = ?');
    params.push(type);
  }
  if (from) {
    conditions.push('created_at >= ?');
    params.push(`${from} 00:00:00`);
  }
  if (to) {
    conditions.push('created_at <= ?');
    params.push(`${to} 23:59:59`);
  }
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const [[{ count }]] = await pool.query(`SELECT COUNT(*) AS count FROM point_logs ${where}`, params);
  const [rows] = await pool.query(
    `SELECT * FROM point_logs ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  // 转 camelCase，DECIMAL 统一转 Number
  return {
    data: rows.map((r) => ({
      id: r.id,
      adminId: r.admin_id,
      username: r.username,
      type: r.type,
      points: Number(r.points),
      balanceAfter: Number(r.balance_after),
      remark: r.remark,
      operatorId: r.operator_id,
      operatorName: r.operator_name,
      createdAt: r.created_at,
    })),
    total: count,
  };
}

module.exports = {
  insertLoginLog,
  listLoginLogs,
  insertAdminLog,
  listAdminLogs,
  insertPointLog,
  listPointLogs,
};
