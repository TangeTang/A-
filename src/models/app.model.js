const { pool } = require('../config/mysql');

async function createApp(payload) {
  const {
    name, platform, appId, appSecret, appSecretEnc, status, remark, availableStartDate, availableEndDate,
    limitOnline, onlineLimit, verifyCode, trialEnabled, trialHours, trialAllowFree,
    minVersion, announcement, signMode, kickOldDevice,
    dayPoints, weekPoints, monthPoints, quarterPoints, halfYearPoints, yearPoints, permanentPoints
  } = payload;
  const [result] = await pool.execute(
    `INSERT INTO apps (
      name, platform, app_id, app_secret, app_secret_enc, status, remark, available_start_date, available_end_date,
      limit_online, online_limit, verify_code, trial_enabled, trial_hours, trial_allow_free,
      min_version, announcement, sign_mode, kick_old_device,
      day_points, week_points, month_points, quarter_points, half_year_points, year_points, permanent_points
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      name, platform || null, appId, appSecret, appSecretEnc || null,
      status === undefined || status === null ? 1 : Number(status), remark || null,
      availableStartDate || null, availableEndDate || null,
      limitOnline ? 1 : 0, onlineLimit || 0, verifyCode || null,
      trialEnabled ? 1 : 0, trialHours || 0, trialAllowFree ? 1 : 0,
      minVersion || null, announcement || null, signMode || 'dual', kickOldDevice ? 1 : 0,
      dayPoints || 0, weekPoints || 0, monthPoints || 0, quarterPoints || 0,
      halfYearPoints || 0, yearPoints || 0, permanentPoints || 0
    ]
  );
  return result.insertId;
}

async function listApps(page = 1, pageSize = 20, filters = {}) {
  const offset = (page - 1) * pageSize;
  const conditions = [];
  const params = [];
  const { name, platform, status, remark, availableStartFrom, availableStartTo, availableEndFrom, availableEndTo } = filters;

  if (name) {
    conditions.push('name LIKE ?');
    params.push(`%${name}%`);
  }
  if (platform) {
    conditions.push('platform LIKE ?');
    params.push(`%${platform}%`);
  }
  if (status !== '' && status !== undefined && status !== null) {
    conditions.push('status = ?');
    params.push(Number(status));
  }
  if (remark) {
    conditions.push('remark LIKE ?');
    params.push(`%${remark}%`);
  }
  if (availableStartFrom) {
    conditions.push('available_start_date >= ?');
    params.push(`${availableStartFrom} 00:00:00`);
  }
  if (availableStartTo) {
    conditions.push('available_start_date <= ?');
    params.push(`${availableStartTo} 23:59:59`);
  }
  if (availableEndFrom) {
    conditions.push('available_end_date >= ?');
    params.push(`${availableEndFrom} 00:00:00`);
  }
  if (availableEndTo) {
    conditions.push('available_end_date <= ?');
    params.push(`${availableEndTo} 23:59:59`);
  }

  const where = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';

  const [[{ count }]] = await pool.query(
    `SELECT COUNT(*) AS count FROM apps ${where}`, params
  );

  const [rows] = await pool.query(
    `SELECT * FROM apps ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  return { data: rows, total: count };
}

async function findAppById(id) {
  const [rows] = await pool.execute(
    'SELECT * FROM apps WHERE id = ? LIMIT 1',
    [id]
  );
  return rows[0] || null;
}

async function findAppByAppId(appId) {
  const [rows] = await pool.execute(
    'SELECT * FROM apps WHERE app_id = ? LIMIT 1',
    [appId]
  );
  return rows[0] || null;
}

async function updateApp(id, payload) {
  const {
    name, platform, status, remark, availableStartDate, availableEndDate, limitOnline, onlineLimit,
    verifyCode, trialEnabled, trialHours, trialAllowFree, minVersion, announcement,
    signMode, kickOldDevice,
    dayPoints, weekPoints, monthPoints, quarterPoints, halfYearPoints, yearPoints, permanentPoints
  } = payload;
  await pool.execute(
    `UPDATE apps SET
      name = ?, platform = ?, status = ?, remark = ?, available_start_date = ?, available_end_date = ?,
      limit_online = ?, online_limit = ?, verify_code = ?,
      trial_enabled = ?, trial_hours = ?, trial_allow_free = ?,
      min_version = ?, announcement = ?, sign_mode = ?, kick_old_device = ?,
      day_points = ?, week_points = ?, month_points = ?, quarter_points = ?,
      half_year_points = ?, year_points = ?, permanent_points = ?
     WHERE id = ?`,
    [
      name, platform || null,
      status === undefined || status === null ? 1 : Number(status), remark || null,
      availableStartDate || null, availableEndDate || null,
      limitOnline ? 1 : 0, onlineLimit || 0, verifyCode || null,
      trialEnabled ? 1 : 0, trialHours || 0, trialAllowFree ? 1 : 0,
      minVersion || null, announcement || null, signMode || 'dual', kickOldDevice ? 1 : 0,
      dayPoints || 0, weekPoints || 0, monthPoints || 0, quarterPoints || 0,
      halfYearPoints || 0, yearPoints || 0, permanentPoints || 0,
      id
    ]
  );
}

async function deleteApp(id) {
  await pool.execute('DELETE FROM apps WHERE id = ?', [id]);
}

async function updateAppSecret(id, newSecretHash, newSecretEnc) {
  await pool.execute(
    'UPDATE apps SET app_secret = ?, app_secret_enc = ? WHERE id = ?',
    [newSecretHash, newSecretEnc || null, id]
  );
}

async function countApps() {
  const [[{ count }]] = await pool.query('SELECT COUNT(*) AS count FROM apps');
  return count;
}

async function countOnlineByApp(appId) {
  const [[{ count }]] = await pool.execute(
    `SELECT COUNT(*) AS count FROM sessions s
     JOIN activations a ON a.id = s.activation_id
     WHERE a.app_id = ? AND s.status = 'online'`,
    [appId]
  );
  return count;
}

async function kickOldestByApp(appId) {
  const [rows] = await pool.execute(
    `SELECT s.id, s.token FROM sessions s
     JOIN activations a ON a.id = s.activation_id
     WHERE a.app_id = ? AND s.status = 'online'
     ORDER BY s.heartbeat_at ASC
     LIMIT 1`,
    [appId]
  );
  if (rows.length === 0) return null;
  await pool.execute("UPDATE sessions SET status = 'kicked' WHERE id = ?", [rows[0].id]);
  return rows[0].token;
}

module.exports = {
  createApp,
  listApps,
  findAppById,
  findAppByAppId,
  updateApp,
  deleteApp,
  updateAppSecret,
  countApps,
  countOnlineByApp,
  kickOldestByApp
};
