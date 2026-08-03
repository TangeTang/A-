/* 验证 POINTS_PRICE_NOT_SET：应用只设置部分卡型价格 */
const BASE = 'http://localhost:5175';
const log = (...a) => console.log(...a);

async function req(path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}

(async () => {
  let r = await req('/admin/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin123' } });
  const adminToken = r.data.token;

  // 新代理账号（避免复用已被禁用的旧账号）
  const agentName = 'price' + Date.now().toString().slice(-6);
  r = await req('/admin/accounts', { method: 'POST', token: adminToken, body: { username: agentName, password: 'agent123', level: 3, remark: '价格验证' } });
  const agentId = r.data.id;
  await req(`/admin/accounts/${agentId}/adjust-points`, { method: 'POST', token: adminToken, body: { points: 500, remark: '验证充值' } });
  log('新代理:', agentName, agentId);

  // 应用只设置 月卡 价格，其余 0
  r = await req('/admin/apps', {
    method: 'POST', token: adminToken,
    body: { name: 'E2E仅月卡', platform: '测试', monthPoints: 30 },
  });
  const appId = r.data.id;
  log('创建仅月卡有价应用:', r.status, appId);

  // 代理登录
  r = await req('/admin/auth/login', { method: 'POST', body: { username: agentName, password: 'agent123' } });
  const agentToken = r.data.token;

  // 代理开半年卡（0价 → 应报 POINTS_PRICE_NOT_SET）
  r = await req('/admin/cards', { method: 'POST', token: agentToken, body: { cardType: 'half_year', activationScope: 'single', appId, quantity: 1 } });
  log('代理开未设价卡型:', r.status, r.data?.code, r.data?.message);
  console.log(r.status === 400 && r.data?.code === 'POINTS_PRICE_NOT_SET' ? '✅ POINTS_PRICE_NOT_SET 验证通过' : '❌ 验证失败');

  // 再开一张有价的月卡确认正常
  r = await req('/admin/cards', { method: 'POST', token: agentToken, body: { cardType: 'month', activationScope: 'single', appId, quantity: 1 } });
  log('代理开有价月卡:', r.status, r.data?.pointsDeducted, r.data?.pointsBalance);
})();
