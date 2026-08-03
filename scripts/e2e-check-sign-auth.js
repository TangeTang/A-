/* 验证签名鉴权升级：签名激活 / 明文兼容 / 防重放 / 防篡改 / 防过期 */
const crypto = require('crypto');
const BASE = 'http://localhost:3000';

async function req(path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}

function hmac(secret, str) {
  return crypto.createHmac('sha256', secret).update(str).digest('hex');
}

let passed = 0, failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed++; console.log(`✅ ${name}`); }
  else { failed++; console.log(`❌ ${name} ${detail}`); }
}

(async () => {
  // 1. 管理员登录（2级账号，测试中已改密）
  let r = await req('/admin/auth/login', { method: 'POST', body: { username: 'admin266716', password: 'test123456' } });
  if (!r.data?.token) {
    console.log('登录失败（可能密码已变，尝试 admin123）');
    r = await req('/admin/auth/login', { method: 'POST', body: { username: 'admin266716', password: 'admin123' } });
  }
  const adminToken = r.data?.token;
  check('管理员登录', !!adminToken);
  if (!adminToken) return;

  // 2. 创建应用（生成 app_secret_enc）
  const appName = '签名验证' + Date.now().toString().slice(-6);
  r = await req('/admin/apps', { method: 'POST', token: adminToken, body: { name: appName, platform: '测试', monthPoints: 10 } });
  const app = r.data;
  check('创建应用并返回明文密钥', !!app?.appId && !!app?.appSecret, JSON.stringify(r.data));
  const appId = app.appId, appSecret = app.appSecret;

  // 3. 创建卡密（多张，供各场景使用；appId 用数据库数字 id）
  r = await req('/admin/cards', { method: 'POST', token: adminToken, body: { cardType: 'month', activationScope: 'single', appId: app.id, quantity: 5 } });
  const codes = (r.data?.cards || []).map(c => c.cardCode);
  check('创建卡密', codes.length === 5, JSON.stringify(r.data));

  const ts = () => String(Math.floor(Date.now() / 1000));
  const nonce = () => crypto.randomBytes(8).toString('hex');

  // 4. 签名激活成功
  const n1 = nonce(), t1 = ts();
  const sign1 = hmac(appSecret, `${appId}${t1}${n1}${codes[0]}`);
  r = await req('/api/activate', { method: 'POST', body: { appId, cardCode: codes[0], deviceId: 'SIGN-DEV-1', timestamp: t1, nonce: n1, sign: sign1 } });
  check('签名激活成功', r.status === 201 && !!r.data?.token, `${r.status} ${r.data?.message || JSON.stringify(r.data)}`);

  // 5. 明文兼容激活成功
  r = await req('/api/activate', { method: 'POST', body: { appId, appSecret, cardCode: codes[1], deviceId: 'SIGN-DEV-2' } });
  check('明文密钥兼容激活成功', r.status === 201 && !!r.data?.token, `${r.status} ${r.data?.message || JSON.stringify(r.data)}`);

  // 6. 签名篡改 → SIGN_INVALID
  const n2 = nonce(), t2 = ts();
  const badSign = hmac(appSecret, `${appId}${t2}${n2}${codes[2]}`).slice(0, 63) + '0';
  r = await req('/api/activate', { method: 'POST', body: { appId, cardCode: codes[2], deviceId: 'SIGN-DEV-3', timestamp: t2, nonce: n2, sign: badSign } });
  check('篡改签名被拒绝 SIGN_INVALID', r.status === 401 && r.data?.code === 'SIGN_INVALID', `${r.status} ${r.data?.message}`);

  // 7. 时间戳过期 → SIGN_EXPIRED
  const n3 = nonce();
  const t3 = String(Math.floor(Date.now() / 1000) - 600);
  const sign3 = hmac(appSecret, `${appId}${t3}${n3}${codes[2]}`);
  r = await req('/api/activate', { method: 'POST', body: { appId, cardCode: codes[2], deviceId: 'SIGN-DEV-4', timestamp: t3, nonce: n3, sign: sign3 } });
  check('过期时间戳被拒绝 SIGN_EXPIRED', r.status === 401 && r.data?.code === 'SIGN_EXPIRED', `${r.status} ${r.data?.message}`);

  // 8. nonce 重放 → SIGN_REPLAY（复用步骤4的 nonce）
  r = await req('/api/activate', { method: 'POST', body: { appId, cardCode: codes[2], deviceId: 'SIGN-DEV-5', timestamp: t1, nonce: n1, sign: hmac(appSecret, `${appId}${t1}${n1}${codes[2]}`) } });
  check('nonce 重放被拒绝 SIGN_REPLAY', r.status === 401 && r.data?.code === 'SIGN_REPLAY', `${r.status} ${r.data?.message}`);

  // 9. 缺少鉴权参数 → 401
  r = await req('/api/activate', { method: 'POST', body: { appId, cardCode: codes[2], deviceId: 'SIGN-DEV-6' } });
  check('缺少签名与密钥被拒绝', r.status === 401, `${r.status} ${r.data?.message}`);

  // 10. 旧应用（无 app_secret_enc）用签名 → 提示重置密钥
  r = await req('/admin/apps?page=1&pageSize=100', { token: adminToken });
  const oldApp = (r.data?.data || []).find(a => a.platform === 'E2E' && a.dayPoints === 30) || (r.data?.data || []).find(a => !a.signEnabled);
  if (oldApp && oldApp.appId && oldApp.appId !== appId) {
    const n4 = nonce(), t4 = ts();
    r = await req('/api/activate', { method: 'POST', body: { appId: oldApp.appId, cardCode: 'UNKNOWN', deviceId: 'SIGN-DEV-7', timestamp: t4, nonce: n4, sign: hmac('x'.repeat(32), `${oldApp.appId}${t4}${n4}UNKNOWN`) } });
    check('旧应用签名被拒绝(需重置密钥)', r.status === 401 && r.data?.code === 'SIGN_INVALID' && /重置密钥/.test(r.data?.message || ''), `${r.status} ${r.data?.message}`);
  } else {
    console.log('⚠️ 未找到旧应用，跳过旧应用签名测试');
  }

  console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
  process.exit(failed > 0 ? 1 : 0);
})();
