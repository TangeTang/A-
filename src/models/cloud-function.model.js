const { pool } = require('../config/mysql');

async function createFn(payload) {
  const { name, fnKey, description, appId, code, timeoutMs, status, createdBy } = payload;
  const [result] = await pool.execute(
    `INSERT INTO cloud_functions (name, fn_key, description, app_id, code, timeout_ms, status, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [name, fnKey, description || null, appId, code, timeoutMs || 5000, status === undefined ? 1 : Number(status), createdBy]
  );
  return result.insertId;
}

async function listFns({ page = 1, pageSize = 20, keyword = '' } = {}) {
  const offset = (page - 1) * pageSize;
  const conditions = [];
  const params = [];
  if (keyword) {
    conditions.push('(f.name LIKE ? OR f.fn_key LIKE ?)');
    params.push(`%${keyword}%`, `%${keyword}%`);
  }
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const [[{ count }]] = await pool.query(
    `SELECT COUNT(*) AS count FROM cloud_functions f ${where}`, params
  );
  const [rows] = await pool.query(
    `SELECT f.*, a.name AS app_name
     FROM cloud_functions f LEFT JOIN apps a ON a.app_id = f.app_id
     ${where} ORDER BY f.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return {
    data: rows.map(toRow),
    total: count
  };
}

function toRow(r) {
  return {
    id: r.id,
    name: r.name,
    fnKey: r.fn_key,
    description: r.description,
    appId: r.app_id,
    appName: r.app_name || null,
    timeoutMs: r.timeout_ms,
    status: r.status,
    callCount: r.call_count,
    lastCalledAt: r.last_called_at,
    createdBy: r.created_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    // 代码只在详情接口返回，列表不返回
  };
}

async function findFnById(id) {
  const [rows] = await pool.execute('SELECT * FROM cloud_functions WHERE id = ? LIMIT 1', [id]);
  return rows[0] || null;
}

async function findFnByKey(fnKey) {
  const [rows] = await pool.execute('SELECT * FROM cloud_functions WHERE fn_key = ? LIMIT 1', [fnKey]);
  return rows[0] || null;
}

async function updateFn(id, payload) {
  const { name, description, appId, code, timeoutMs, status } = payload;
  await pool.execute(
    `UPDATE cloud_functions SET name = ?, description = ?, app_id = ?, code = ?, timeout_ms = ?, status = ?
     WHERE id = ?`,
    [name, description || null, appId, code, timeoutMs || 5000, Number(status), id]
  );
}

async function deleteFn(id) {
  await pool.execute('DELETE FROM cloud_functions WHERE id = ?', [id]);
}

async function updateCallStats(id) {
  await pool.execute(
    'UPDATE cloud_functions SET call_count = call_count + 1, last_called_at = NOW() WHERE id = ?',
    [id]
  );
}

async function addLog({ fnId, appId, status, latencyMs, errorMsg }) {
  await pool.execute(
    'INSERT INTO cloud_function_logs (fn_id, app_id, status, latency_ms, error_msg) VALUES (?, ?, ?, ?, ?)',
    [fnId, appId || null, status, Math.round(latencyMs), errorMsg || null]
  );
}

async function listLogs({ fnId, page = 1, pageSize = 20 }) {
  const offset = (page - 1) * pageSize;
  const [[{ count }]] = await pool.execute(
    'SELECT COUNT(*) AS count FROM cloud_function_logs WHERE fn_id = ?', [fnId]
  );
  const [rows] = await pool.query(
    'SELECT * FROM cloud_function_logs WHERE fn_id = ? ORDER BY id DESC LIMIT ? OFFSET ?',
    [fnId, pageSize, offset]
  );
  return {
    data: rows.map((r) => ({
      id: r.id,
      fnId: r.fn_id,
      appId: r.app_id,
      status: r.status,
      latencyMs: r.latency_ms,
      errorMsg: r.error_msg,
      createdAt: r.created_at
    })),
    total: count
  };
}

module.exports = {
  createFn,
  listFns,
  findFnById,
  findFnByKey,
  updateFn,
  deleteFn,
  updateCallStats,
  addLog,
  listLogs
};
