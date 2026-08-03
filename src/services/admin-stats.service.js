const { pool } = require('../config/mysql');

function pad(n) {
  return String(n).padStart(2, '0');
}

function fmtDate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function lastNDays(n) {
  const days = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i--) {
    days.push(fmtDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)));
  }
  return days;
}

// 用日期 map 补零缺失的天数
function fillDays(rows, days) {
  const map = new Map(rows.map((r) => [fmtDate(r.d), Number(r.cnt)]));
  return days.map((date) => ({ date, count: map.get(date) || 0 }));
}

// 代理(level 3)只能看到自己创建卡密的相关数据，管理员/平台主看全局
function buildScope(admin) {
  if (admin && admin.level === 3) {
    return { agent: true, id: admin.id };
  }
  return { agent: false, id: null };
}

// 当前周期开始时间：最近 days 天（含今天）
function rangeStart(days) {
  return `DATE_SUB(CURDATE(), INTERVAL ${days - 1} DAY)`;
}

// 上一周期：[2*days-1 天前, days-1 天前)
function prevRangeStart(days) {
  return `DATE_SUB(CURDATE(), INTERVAL ${2 * days - 1} DAY)`;
}

async function getStats(admin, rawDays) {
  const scope = buildScope(admin);
  const days = [7, 14, 30].includes(rawDays) ? rawDays : 14;
  const where = scope.agent ? 'WHERE created_by = ?' : '';
  const p = scope.agent ? [scope.id] : [];
  const dayList = lastNDays(days);
  const curStart = rangeStart(days);
  const prevStart = prevRangeStart(days);

  const [
    [[{ appCount }]],
    [[{ cardCount }]],
    [[{ activationCount }]],
    [[{ onlineCount }]],
    [statusRows],
    [typeRows],
    [[{ validCards }]],
    [[{ onlineCards }]],
    [[{ deviceSlots }]],
    [[{ prevCards }]],
    [[{ prevActivations }]],
    [cardsByDayRows],
    [activationsByDayRows],
    [appsByDayRows],
    [topAppRows],
  ] = await Promise.all([
    scope.agent
      ? pool.query('SELECT COUNT(DISTINCT app_id) AS appCount FROM cards WHERE created_by = ?', [scope.id])
      : pool.query('SELECT COUNT(*) AS appCount FROM apps'),
    pool.query(`SELECT COUNT(*) AS cardCount FROM cards ${where}`, p),
    scope.agent
      ? pool.query(
          'SELECT COUNT(*) AS activationCount FROM activations a JOIN cards c ON c.id = a.card_id WHERE c.created_by = ?',
          [scope.id]
        )
      : pool.query('SELECT COUNT(*) AS activationCount FROM activations'),
    scope.agent
      ? pool.query(
          "SELECT COUNT(*) AS onlineCount FROM sessions s JOIN activations a ON a.id = s.activation_id JOIN cards c ON c.id = a.card_id WHERE s.status = 'online' AND c.created_by = ?",
          [scope.id]
        )
      : pool.query("SELECT COUNT(*) AS onlineCount FROM sessions WHERE status = 'online'"),
    pool.query(`SELECT status, COUNT(*) AS cnt FROM cards ${where} GROUP BY status`, p),
    pool.query(`SELECT card_type AS type, COUNT(*) AS cnt FROM cards ${where} GROUP BY card_type`, p),
    // 已激活且在有效期内的卡密数
    scope.agent
      ? pool.query(
          "SELECT COUNT(*) AS validCards FROM cards WHERE status = 'active' AND expires_at > NOW() AND created_by = ?",
          [scope.id]
        )
      : pool.query("SELECT COUNT(*) AS validCards FROM cards WHERE status = 'active' AND expires_at > NOW()"),
    // 其中当前有在线会话的卡密数（多设备去重，按卡密计）
    scope.agent
      ? pool.query(
          "SELECT COUNT(DISTINCT c.id) AS onlineCards FROM cards c JOIN activations a ON a.card_id = c.id JOIN sessions s ON s.activation_id = a.id WHERE c.status = 'active' AND c.expires_at > NOW() AND s.status = 'online' AND c.created_by = ?",
          [scope.id]
        )
      : pool.query(
          "SELECT COUNT(DISTINCT c.id) AS onlineCards FROM cards c JOIN activations a ON a.card_id = c.id JOIN sessions s ON s.activation_id = a.id WHERE c.status = 'active' AND c.expires_at > NOW() AND s.status = 'online'"
        ),
    // 有效卡可开设备总位（在线设备数环比用分母）
    scope.agent
      ? pool.query(
          "SELECT COALESCE(SUM(device_limit), 0) AS deviceSlots FROM cards WHERE status = 'active' AND expires_at > NOW() AND created_by = ?",
          [scope.id]
        )
      : pool.query(
          "SELECT COALESCE(SUM(device_limit), 0) AS deviceSlots FROM cards WHERE status = 'active' AND expires_at > NOW()"
        ),
    // 上一周期（环比用）新增卡密总数
    scope.agent
      ? pool.query(
          `SELECT COUNT(*) AS prevCards FROM cards WHERE created_at >= ${prevStart} AND created_at < ${curStart} AND created_by = ?`,
          [scope.id]
        )
      : pool.query(
          `SELECT COUNT(*) AS prevCards FROM cards WHERE created_at >= ${prevStart} AND created_at < ${curStart}`
        ),
    // 上一周期（环比用）激活总数
    scope.agent
      ? pool.query(
          `SELECT COUNT(*) AS prevActivations FROM activations a JOIN cards c ON c.id = a.card_id WHERE a.activated_at >= ${prevStart} AND a.activated_at < ${curStart} AND c.created_by = ?`,
          [scope.id]
        )
      : pool.query(
          `SELECT COUNT(*) AS prevActivations FROM activations WHERE activated_at >= ${prevStart} AND activated_at < ${curStart}`
        ),
    scope.agent
      ? pool.query(
          `SELECT DATE(created_at) AS d, COUNT(*) AS cnt FROM cards WHERE created_at >= ${curStart} AND created_by = ? GROUP BY DATE(created_at)`,
          [scope.id]
        )
      : pool.query(
          `SELECT DATE(created_at) AS d, COUNT(*) AS cnt FROM cards WHERE created_at >= ${curStart} GROUP BY DATE(created_at)`
        ),
    scope.agent
      ? pool.query(
          `SELECT DATE(a.activated_at) AS d, COUNT(*) AS cnt FROM activations a JOIN cards c ON c.id = a.card_id WHERE a.activated_at >= ${curStart} AND c.created_by = ? GROUP BY DATE(a.activated_at)`,
          [scope.id]
        )
      : pool.query(
          `SELECT DATE(activated_at) AS d, COUNT(*) AS cnt FROM activations WHERE activated_at >= ${curStart} GROUP BY DATE(activated_at)`
        ),
    // 近 days 天应用创建趋势
    scope.agent
      ? pool.query(`SELECT 1 AS d, 0 AS cnt FROM dual WHERE FALSE`)
      : pool.query(
          `SELECT DATE(created_at) AS d, COUNT(*) AS cnt FROM apps WHERE created_at >= ${curStart} GROUP BY DATE(created_at)`
        ),
    scope.agent
      ? pool.query(
          `SELECT a.name, COUNT(c.id) AS cnt FROM cards c
           JOIN apps a ON a.id = c.app_id
           WHERE c.app_id IS NOT NULL AND c.created_by = ?
           GROUP BY a.id, a.name
           ORDER BY cnt DESC LIMIT 6`,
          [scope.id]
        )
      : pool.query(
          `SELECT a.name, COUNT(c.id) AS cnt FROM cards c
           JOIN apps a ON a.id = c.app_id
           WHERE c.app_id IS NOT NULL
           GROUP BY a.id, a.name
           ORDER BY cnt DESC LIMIT 6`
        ),
  ]);

  return {
    scope: scope.agent ? 'self' : 'all',
    days,
    totals: {
      apps: Number(appCount),
      cards: Number(cardCount),
      activations: Number(activationCount),
      online: Number(onlineCount),
      deviceSlots: Number(deviceSlots),
    },
    prevTotals: {
      cards: Number(prevCards),
      activations: Number(prevActivations),
    },
    cardStatus: statusRows.map((r) => ({ status: r.status, count: Number(r.cnt) })),
    cardTypes: typeRows.map((r) => ({ type: r.type, count: Number(r.cnt) })),
    sessionStatus: [
      { status: 'online', count: Number(onlineCards) },
      { status: 'offline', count: Math.max(0, Number(validCards) - Number(onlineCards)) },
    ],
    appsByDay: fillDays(appsByDayRows, dayList),
    cardsByDay: fillDays(cardsByDayRows, dayList),
    activationsByDay: fillDays(activationsByDayRows, dayList),
    topApps: topAppRows.map((r) => ({ name: r.name, count: Number(r.cnt) })),
  };
}

// 当前在线会话列表（卡密维度展示：卡号、应用、设备、最近心跳、到期时间）
async function getOnlineSessions(admin) {
  const scope = buildScope(admin);
  const sql = scope.agent
    ? `SELECT s.id AS session_id, s.device_id, s.heartbeat_at AS last_heartbeat, s.created_at AS login_at,
              c.card_code, c.card_type, c.expires_at,
              a.name AS app_name
       FROM sessions s
       JOIN activations act ON act.id = s.activation_id
       JOIN cards c ON c.id = act.card_id
       JOIN apps a ON a.id = act.app_id
       WHERE s.status = 'online' AND c.created_by = ?
       ORDER BY s.heartbeat_at DESC
       LIMIT 50`
    : `SELECT s.id AS session_id, s.device_id, s.heartbeat_at AS last_heartbeat, s.created_at AS login_at,
              c.card_code, c.card_type, c.expires_at,
              a.name AS app_name
       FROM sessions s
       JOIN activations act ON act.id = s.activation_id
       JOIN cards c ON c.id = act.card_id
       JOIN apps a ON a.id = act.app_id
       WHERE s.status = 'online'
       ORDER BY s.heartbeat_at DESC
       LIMIT 50`;
  const [rows] = scope.agent ? await pool.query(sql, [scope.id]) : await pool.query(sql);
  return rows.map((r) => ({
    sessionId: r.session_id,
    cardCode: r.card_code,
    cardType: r.card_type,
    appName: r.app_name,
    deviceId: r.device_id,
    loginAt: r.login_at,
    lastHeartbeat: r.last_heartbeat,
    expiresAt: r.expires_at,
  }));
}

module.exports = { getStats, getOnlineSessions };
