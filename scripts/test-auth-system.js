'use strict';
const BASE = 'http://localhost:3000';

async function req(method, path, headers = {}, body) {
  const opts = { method, headers: { 'Content-Type': 'application/json', ...headers } };
  if (body !== undefined) opts.body = JSON.stringify(body);
  const res = await fetch(BASE + path, opts);
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, body: data };
}

(async () => {
  // 1. 登录（错误密码 → 401 + 登录日志失败）
  let r = await req('POST', '/admin/auth/login', {}, { username: 'admin', password: 'wrong' });
  console.log('1a 错误密码登录:', r.status, r.body && r.body.code);

  // 2. 正确登录
  r = await req('POST', '/admin/auth/login', {}, { username: 'admin', password: 'admin123' });
  console.log('1b 正确登录:', r.status, r.body && { admin: r.body.admin, hasToken: !!r.body.token });
  if (r.status !== 200 || !r.body.token) { console.error('登录失败'); process.exit(1); }
  const token = r.body.token;
  const admin = r.body.admin;
  const AUTH = { Authorization: `Bearer ${token}` };

  // 3. me
  r = await req('GET', '/admin/auth/me', AUTH);
  console.log('2 me:', r.status, r.body.admin && { username: r.body.admin.username, level: r.body.admin.level, mustChangePassword: r.body.admin.mustChangePassword });

  // 4. 未登录访问受保护接口 → 401
  r = await req('GET', '/admin/stats');
  console.log('3 未登录访问stats:', r.status);

  // 5. 创建代理账号（1级）
  const uname = 'proxy_test_' + Date.now().toString().slice(-6);
  r = await req('POST', '/admin/accounts', AUTH, { username: uname, password: 'proxy123', level: 3, remark: '测试代理' });
  console.log('4 创建代理:', r.status, r.body);
  const proxyId = r.body && r.body.id;

  // 6. 给代理充值 100 积分
  r = await req('POST', `/admin/accounts/${proxyId}/adjust-points`, AUTH, { points: 100, remark: '测试充值' });
  console.log('5 代理充值:', r.status, r.body);

  // 7. 代理登录
  r = await req('POST', '/admin/auth/login', {}, { username: uname, password: 'proxy123' });
  console.log('6 代理登录:', r.status, r.body && { points: r.body.admin && r.body.admin.points, mustChangePassword: r.body.admin && r.body.admin.mustChangePassword });
  const proxyToken = r.body.token;
  const PAUTH = { Authorization: `Bearer ${proxyToken}` };

  // 8. 代理创建应用 → 应被拒绝 (403)
  r = await req('POST', '/admin/apps', PAUTH, { name: 'proxy-app' });
  console.log('7 代理创建应用:', r.status, r.body && r.body.code);

  // 9. 超管创建应用并设置积分价
  r = await req('POST', '/admin/apps', AUTH, { name: 'points-app-' + Date.now().toString().slice(-4), platform: '小精灵', dayPoints: 5, monthPoints: 50, permanentPoints: 3650 });
  console.log('8 超管创建应用(带积分价):', r.status, r.body && { name: r.body.name, dayPoints: r.body.dayPoints });
  const appId = r.body && r.body.id;

  // 10. 代理开卡（单应用 month 2张 = 100分）
  r = await req('POST', '/admin/cards', PAUTH, { cardType: 'month', activationScope: 'single', appId, quantity: 2 });
  console.log('9 代理开卡2张月卡:', r.status, r.body && { cards: r.body.cards && r.body.cards.length, pointsDeducted: r.body.pointsDeducted, pointsBalance: r.body.pointsBalance, batchNo: r.body.batchNo });

  // 11. 代理开卡 未设置积分价的类型 → POINTS_PRICE_NOT_SET
  r = await req('POST', '/admin/cards', PAUTH, { cardType: 'week', activationScope: 'single', appId, quantity: 1 });
  console.log('10 代理开周卡(未设价):', r.status, r.body && r.body.code);

  // 12. 代理查看卡密列表（只能看自己的）
  r = await req('GET', '/admin/cards?page=1&pageSize=50', PAUTH);
  console.log('11 代理卡密列表:', r.status, 'total=', r.body && r.body.total, '全部属于自己=', (r.body.data || []).every((c) => c.createdByName === uname));

  // 13. 代理批量操作 → 403
  r = await req('POST', '/admin/cards/batch/delete', PAUTH, { ids: [1] });
  console.log('12 代理批量删除:', r.status, r.body && r.body.code);

  // 14. 日志
  r = await req('GET', '/admin/logs/logins?page=1&pageSize=5', AUTH);
  console.log('13 登录日志:', r.status, 'total=', r.body && r.body.total, '最新=', r.body.data && r.body.data[0] && { username: r.body.data[0].username, success: r.body.data[0].success, message: r.body.data[0].message });
  r = await req('GET', '/admin/logs/operations?page=1&pageSize=5', AUTH);
  console.log('14 操作日志:', r.status, 'total=', r.body && r.body.total);
  r = await req('GET', '/admin/point-logs?page=1&pageSize=5', AUTH);
  console.log('15 积分流水:', r.status, 'total=', r.body && r.body.total, '最新=', r.body.data && r.body.data[0] && { username: r.body.data[0].username, type: r.body.data[0].type, points: r.body.data[0].points, balanceAfter: r.body.data[0].balance_after });

  // 15. 修改密码（原密码错误）
  r = await req('POST', '/admin/auth/password', PAUTH, { oldPassword: 'wrong', newPassword: 'newpass123' });
  console.log('16 代理改密(原密码错):', r.status, r.body && r.body.code);
  r = await req('POST', '/admin/auth/password', PAUTH, { oldPassword: 'proxy123', newPassword: 'newpass123' });
  console.log('17 代理改密(正确):', r.status);

  // 16. 禁用代理后登录 → 403
  r = await req('PUT', `/admin/accounts/${proxyId}`, AUTH, { status: 0 });
  console.log('18 禁用代理:', r.status, r.body);
  r = await req('POST', '/admin/auth/login', {}, { username: uname, password: 'newpass123' });
  console.log('19 禁用后登录:', r.status, r.body && r.body.code);

  process.exitCode = 0;
})().catch((e) => { console.error(e); process.exit(1); });
