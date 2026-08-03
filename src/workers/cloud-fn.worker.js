/**
 * 云函数执行沙箱（worker_threads 线程隔离 + vm 上下文隔离）
 * 通过 workerData 传入代码与入参，执行结果经 postMessage 回传主进程。
 * 提供受限能力：只读查询（卡密/应用）、出站 HTTP（仅 http/https）、日志。
 */
const { parentPort, workerData } = require('worker_threads');
const vm = require('vm');
const { pool } = require('../config/mysql');

const { code, input, fnKey, fnName, appId, appName, timeoutMs } = workerData;

// ---- 只读数据查询（白名单，固定 SQL 防注入） ----
async function queryCard(cardCode) {
  const [rows] = await pool.execute(
    `SELECT c.card_code AS code, c.card_type, c.status, c.activated_at, c.expires_at,
            c.device_limit, c.activation_scope, c.app_id, a.name AS app_name
     FROM cards c LEFT JOIN apps a ON a.id = c.app_id
     WHERE c.card_code = ? LIMIT 1`,
    [cardCode]
  );
  if (!rows.length) return null;
  const r = rows[0];
  return {
    code: r.code,
    cardType: r.card_type,
    status: r.status,
    activatedAt: r.activated_at,
    expiresAt: r.expires_at,
    deviceLimit: r.device_limit,
    activationScope: r.activation_scope,
    appId: r.app_id,
    appName: r.app_name
  };
}

async function queryApp(targetAppId) {
  const [rows] = await pool.execute(
    `SELECT app_id, name, platform, status, remark, min_version, announcement
     FROM apps WHERE app_id = ? LIMIT 1`,
    [targetAppId]
  );
  if (!rows.length) return null;
  const r = rows[0];
  return {
    appId: r.app_id,
    name: r.name,
    platform: r.platform,
    status: r.status,
    remark: r.remark,
    minVersion: r.min_version,
    announcement: r.announcement
  };
}

// ---- 出站 HTTP（仅 http/https，带超时） ----
async function httpRequest(method, url, opts = {}) {
  const { headers, body, timeout = 8000 } = opts;
  const u = new URL(String(url));
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('仅支持 http/https 协议');
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(u.toString(), {
      method,
      headers: { 'User-Agent': 'card-platform-cloud-fn', ...(headers || {}) },
      body,
      signal: ctrl.signal
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* 非 JSON 响应 */ }
    return {
      status: res.status,
      headers: Object.fromEntries(res.headers.entries()),
      text,
      json
    };
  } finally {
    clearTimeout(timer);
  }
}

const ctx = {
  input,
  app: { appId, appName },
  fn: { fnKey, name: fnName },
  log: (...args) => parentPort.postMessage({ type: 'log', args: args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))) }),
  query: { card: queryCard, app: queryApp },
  http: {
    get: (url, opts) => httpRequest('GET', url, opts),
    post: (url, body, opts) =>
      httpRequest('POST', url, {
        ...(opts || {}),
        body: typeof body === 'string' ? body : JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', ...((opts && opts.headers) || {}) }
      })
  }
};

async function run() {
  // vm 沙箱：用户代码访问不到 require/process 等宿主全局
  const sandbox = {
    module: { exports: {} },
    ctx,
    console: { log: ctx.log }
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { timeout: Math.min(timeoutMs || 5000, 30000) });

  const handler = sandbox.module.exports;
  if (typeof handler !== 'function') {
    throw new Error('函数代码必须以 module.exports = async (ctx) => {...} 形式导出');
  }
  const result = await handler(ctx);
  parentPort.postMessage({ type: 'result', result: result === undefined ? null : result });
}

run().catch((e) => {
  parentPort.postMessage({ type: 'error', message: (e && e.message) || String(e) });
});
