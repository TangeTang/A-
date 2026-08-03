/* 云函数端到端验证：service 直调 + HTTP */
const crypto = require('crypto');
const cloudFnService = require('../src/services/cloud-function.service');
const { sha256, encryptSecret } = require('../src/utils/crypto');
const appModel = require('../src/models/app.model');

const B = 'http://localhost:5175';
async function req(path, { method = 'GET', token, body } = {}) {
  const h = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = 'Bearer ' + token;
  const r = await fetch(B + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let d = null;
  try { d = t ? JSON.parse(t) : null; } catch (e) { d = t; }
  return { status: r.status, data: d };
}

let ok = 0, ng = 0;
const chk = (n, c, d) => { c ? ok++ : ng++; console.log((c ? '✅' : '❌') + ' ' + n + (d ? ' ' + d : '')); };

(async () => {
  // 1. 登录（level 2 管理员）
  const login = await req('/admin/auth/login', { method: 'POST', body: { username: 'admin266716', password: 'test123456' } });
  const t = login.data.token;

  // 2. 创建测试应用（HTTP，level 2 可创建）
  const appName = '云函数验证' + Date.now().toString().slice(-6);
  const appRes = await req('/admin/apps', { method: 'POST', token: t, body: { name: appName, platform: '测试' } });
  chk('创建测试应用', appRes.status === 201 && appRes.data.appId, JSON.stringify(appRes.data && { appId: appRes.data.appId }));
  const appId = appRes.data.appId;
  const rawSecret = appRes.data.appSecret;
  const admin = { id: 1, username: 'admin', level: 1 };

  // 3. 创建云函数（service，模拟平台主）
  const fnRes = await cloudFnService.createFn(admin, {
    name: '求和函数',
    appId,
    code: `module.exports = async (ctx) => {
  const a = ctx.input.a || 0;
  const b = ctx.input.b || 0;
  ctx.log('计算中');
  return { sum: a + b, appId: ctx.app.appId, fn: ctx.fn.name };
};`
  });
  chk('创建云函数', !!fnRes.fnKey, JSON.stringify(fnRes));
  const fnId = fnRes.id;

  // 4. 管理端测试执行：计算
  let r = await cloudFnService.testFn(fnId, { a: 3, b: 4 });
  chk('测试执行(计算)', r.code === 0 && r.data.sum === 7 && r.data.appId === appId, JSON.stringify(r.data));

  // 5. 客户端 HTTP 执行（HMAC 签名）
  const args = { a: 10, b: 20 };
  const argsJson = JSON.stringify(args);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomBytes(8).toString('hex');
  const extra = 'cf:' + fnRes.fnKey + ':' + sha256(argsJson);
  const sign = crypto.createHmac('sha256', rawSecret).update(appId + timestamp + nonce + extra).digest('hex');
  r = await req('/api/cloud-function/execute', {
    method: 'POST',
    body: { appId, fnKey: fnRes.fnKey, args, timestamp, nonce, sign }
  });
  chk('客户端签名调用', r.status === 200 && r.data.code === 0 && r.data.data.sum === 30, JSON.stringify(r.data));

  // 6. 篡改参数 → 签名不匹配
  const sign2 = crypto.createHmac('sha256', rawSecret).update(appId + timestamp + nonce + 'cf:' + fnRes.fnKey + ':' + sha256(JSON.stringify({ a: 1 }))).digest('hex');
  r = await req('/api/cloud-function/execute', {
    method: 'POST',
    body: { appId, fnKey: fnRes.fnKey, args: { a: 100, b: 200 }, timestamp, nonce, sign: sign2 }
  });
  chk('篡改参数被拒', r.status === 401, JSON.stringify(r.data));

  // 7. 死循环 → 超时
  const timeoutFn = await cloudFnService.createFn(admin, {
    name: '死循环函数', appId, timeoutMs: 2000,
    code: 'module.exports = async () => { while (true) {} }'
  });
  const t0 = Date.now();
  r = await cloudFnService.testFn(timeoutFn.id, {});
  chk('死循环超时', r.code === 'FN_TIMEOUT' && Date.now() - t0 < 6000, r.code + ' ' + (Date.now() - t0) + 'ms');

  // 8. 抛异常 → FN_ERROR
  const errFn = await cloudFnService.createFn(admin, {
    name: '抛错函数', appId,
    code: 'module.exports = async () => { throw new Error("自定义错误"); }'
  });
  r = await cloudFnService.testFn(errFn.id, {});
  chk('异常返回', r.code === 'FN_ERROR' && /自定义错误/.test(r.message || ''), JSON.stringify(r));

  // 9. 只读查询能力：查卡密
  const cardCode = (await require('../src/models/card.model').listCards(1, 1, {})).data[0]?.code;
  if (cardCode) {
    const queryFn = await cloudFnService.createFn(admin, {
      name: '查卡函数', appId,
      code: `module.exports = async (ctx) => {
  const card = await ctx.query.card(ctx.input.code);
  return card ? { status: card.status, type: card.cardType } : { status: 'not_found' };
};`
    });
    r = await cloudFnService.testFn(queryFn.id, { code: cardCode });
    chk('查询卡密(只读)', r.code === 0 && r.data.status && r.data.status !== 'not_found', JSON.stringify(r.data));
  } else {
    console.log('⚠️ 无卡密数据，跳过查询测试');
  }

  // 10. 出站网络：调用本地健康检查接口
  const netFn = await cloudFnService.createFn(admin, {
    name: '网络函数', appId,
    code: `module.exports = async (ctx) => {
  const res = await ctx.http.get('${B}/health');
  return { status: res.status, json: res.json };
};`
  });
  r = await cloudFnService.testFn(netFn.id, {});
  chk('出站HTTP(health)', r.code === 0 && r.data.json && r.data.json.status === 'ok', JSON.stringify(r.data));

  // 11. 权限：level 2 账号访问管理接口 → 403
  r = await req('/admin/cloud-functions', { token: t });
  chk('管理接口 level1 限制', r.status === 403 && r.data.code === 'LEVEL_FORBIDDEN', JSON.stringify(r.data));

  // 12. 调用统计与日志
  const detail = await cloudFnService.getFn(fnId);
  chk('调用统计更新', detail.callCount >= 1 && !!detail.lastCalledAt, 'count=' + detail.callCount);
  const logs = await cloudFnService.listLogs(fnId, { page: 1, pageSize: 5 });
  chk('调用日志', logs.total >= 1 && logs.data.some(l => l.status === 'ok'), 'total=' + logs.total);

  // 13. 明文兼容执行（旧客户端 appSecret 方式）
  r = await req('/api/cloud-function/execute', {
    method: 'POST',
    body: { appId, fnKey: fnRes.fnKey, args: { a: 5, b: 6 }, appSecret: rawSecret }
  });
  chk('明文兼容调用', r.status === 200 && r.data.code === 0 && r.data.data.sum === 11, JSON.stringify(r.data));

  console.log('结果: ' + ok + ' 通过, ' + ng + ' 失败');
  process.exit(ng > 0 ? 1 : 0);
})().catch((e) => { console.error('ERR', e); process.exit(1); });
