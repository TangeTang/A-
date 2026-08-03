const { pool } = require('../config/mysql');

function toPublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    level: row.level,
    points: Number(row.points),
    status: row.status,
    remark: row.remark,
    lastLoginAt: row.last_login_at,
    mustChangePassword: row.must_change_password,
    createdAt: row.created_at,
  };
}

async function findById(id) {
  const [rows] = await pool.execute('SELECT * FROM admin_users WHERE id = ? LIMIT 1', [id]);
  // DECIMAL 列返回字符串，统一转为 Number，避免字符串拼接
  return rows[0] ? { ...rows[0], points: Number(rows[0].points) } : null;
}

async function findByUsername(username) {
  const [rows] = await pool.execute('SELECT * FROM admin_users WHERE username = ? LIMIT 1', [username]);
  return rows[0] ? { ...rows[0], points: Number(rows[0].points) } : null;
}

async function create({ username, passwordHash, level, remark, mustChangePassword = 1 }) {
  const [result] = await pool.execute(
    `INSERT INTO admin_users (username, password_hash, level, remark, must_change_password)
     VALUES (?, ?, ?, ?, ?)`,
    [username, passwordHash, level, remark || null, mustChangePassword ? 1 : 0]
  );
  return result.insertId;
}

async function updateLastLogin(id, date) {
  await pool.execute('UPDATE admin_users SET last_login_at = ? WHERE id = ?', [date, id]);
}

async function updatePassword(id, hash) {
  await pool.execute('UPDATE admin_users SET password_hash = ?, must_change_password = 0 WHERE id = ?', [hash, id]);
}

async function updateStatus(id, status) {
  await pool.execute('UPDATE admin_users SET status = ? WHERE id = ?', [status ? 1 : 0, id]);
}

async function setPoints(id, points) {
  await pool.execute('UPDATE admin_users SET points = ? WHERE id = ?', [points, id]);
}

// 安全扣减：余额不足时 affectedRows 为 0
async function deductPoints(id, amount) {
  const [result] = await pool.execute(
    'UPDATE admin_users SET points = points - ? WHERE id = ? AND points >= ?',
    [amount, id, amount]
  );
  return result.affectedRows > 0;
}

async function getPoints(id) {
  const [rows] = await pool.execute('SELECT points FROM admin_users WHERE id = ?', [id]);
  return rows[0] ? Number(rows[0].points) : 0;
}

async function list({ page = 1, pageSize = 20, level, keyword } = {}) {
  const offset = (page - 1) * pageSize;
  const conditions = [];
  const params = [];
  if (level) {
    conditions.push('level = ?');
    params.push(Number(level));
  }
  if (keyword) {
    conditions.push('username LIKE ?');
    params.push(`%${keyword}%`);
  }
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const [[{ count }]] = await pool.query(`SELECT COUNT(*) AS count FROM admin_users ${where}`, params);
  const [rows] = await pool.query(
    `SELECT * FROM admin_users ${where} ORDER BY level ASC, id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return { data: rows.map(toPublic), total: count };
}

module.exports = {
  toPublic,
  findById,
  findByUsername,
  create,
  updateLastLogin,
  updatePassword,
  updateStatus,
  setPoints,
  deductPoints,
  getPoints,
  list,
};
