/* 临时 E2E 验证脚本：登录系统 + 积分 + 日志 全链路 */
const BASE = 'http://localhost:5175';
const log = (...a) => console.log(...a);
const results = [];
function check(name, cond, extra = '') {
  results.push({ name, ok: !!cond, extra });
  log(`${cond ? '✅' : '❌'} ${name}${extra ? ' | ' + extra : ''}`);
}

async function req(path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}

(async () => {
  // 1. 登录
  let r = await req('/admin/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin123' } });
  check('超管登录', r.status === 200 && r.data.token && r.data.admin.level === 1, `level=${r.data.admin?.level}`);
  const adminToken = r.data?.token;

  // 2. me
  r = await req('/admin/auth/me', { token: adminToken });
  check('GET /me', r.status === 200 && r.data.admin.username === 'admin');

  // 3. 错误密码登录
  r = await req('/admin/auth/login', { method: 'POST', body: { username: 'admin', password: 'wrong' } });
  check('错误密码 401', r.status === 401);

  // 4. 无 token 访问
  r = await req('/admin/stats');
  check('无 token 401', r.status === 401);

  // 5. 创建代理
  const agentName = 'agent' + Date.now().toString().slice(-6);
  r = await req('/admin/accounts', { method: 'POST', token: adminToken, body: { username: agentName, password: 'agent123', level: 3, remark: 'E2E代理' } });
  check('创建代理', r.status === 201 && r.data.username === agentName, r.data.username);
  const agentId = r.data?.id;

  // 6. 给代理充 500 积分
  r = await req(`/admin/accounts/${agentId}/adjust-points`, { method: 'POST', token: adminToken, body: { points: 500, remark: 'E2E充值' } });
  check('充值500积分', r.status === 200, `balance=${r.data.points}`);

  // 7. 代理登录
  r = await req('/admin/auth/login', { method: 'POST', body: { username: agentName, password: 'agent123' } });
  check('代理登录', r.status === 200 && r.data.admin.level === 3 && r.data.admin.mustChangePassword === 1, `mustChangePassword=${r.data.admin?.mustChangePassword}`);
  const agentToken = r.data?.token;

  // 8. 代理访问账号列表（应403）
  r = await req('/admin/accounts', { token: agentToken });
  check('代理访问账号列表 403', r.status === 403);

  // 9. 代理访问操作日志（应403）
  r = await req('/admin/logs/operations', { token: agentToken });
  check('代理访问操作日志 403', r.status === 403);

  // 10. 创建应用（带积分价）
  const appName = 'E2E应用' + Date.now().toString().slice(-4);
  r = await req('/admin/apps', {
    method: 'POST', token: adminToken,
    body: { name: appName, platform: '小精灵', monthPoints: 50, dayPoints: 2, weekPoints: 10, quarterPoints: 120, halfYearPoints: 200, yearPoints: 300, permanentPoints: 500 },
  });
  check('创建应用带积分价', r.status === 201, r.data.appId);
  const appId = r.data?.id;

  // 11. 代理查应用列表
  r = await req('/admin/apps', { token: agentToken });
  check('代理可查看应用列表', r.status === 200 && r.data.total > 0);

  // 12. 代理开 5 张月卡（50分×5=250）
  r = await req('/admin/cards', { method: 'POST', token: agentToken, body: { cardType: 'month', activationScope: 'single', appId, quantity: 5, remark: 'E2E' } });
  check('代理开卡扣积分', r.status === 201 && r.data.pointsDeducted === 250 && r.data.pointsBalance === 250, `deducted=${r.data.pointsDeducted}, balance=${r.data.pointsBalance}`);

  // 13. 代理开卡列表只含自己的
  r = await req('/admin/cards?page=1&pageSize=50', { token: agentToken });
  check('代理卡密列表隔离', r.status === 200 && r.data.data.every((c) => c.created_by === agentId), `total=${r.data.total}`);

  // 14. 代理开未设价的卡型（半年卡 0 价）
  r = await req('/admin/cards', { method: 'POST', token: agentToken, body: { cardType: 'half_year', activationScope: 'single', appId, quantity: 1 } });
  check('未设价卡型报错', r.status === 400 && r.data.code === 'POINTS_PRICE_NOT_SET', r.data.message);

  // 15. 代理批量操作 403
  r = await req('/admin/cards/batch/disable', { method: 'POST', token: agentToken, body: { ids: [1] } });
  check('代理批量操作 403', r.status === 403);

  // 16. 管理员账号（2级）登录可看日志
  r = await req('/admin/accounts', { method: 'POST', token: adminToken, body: { username: 'admin2' + Date.now().toString().slice(-5), password: 'admin123', level: 2 } });
  const lv2Id = r.data?.id;
  const lv2Name = r.data?.username;
  check('创建管理员(2级)', r.status === 201, lv2Name);
  r = await req('/admin/auth/login', { method: 'POST', body: { username: lv2Name, password: 'admin123' } });
  const lv2Token = r.data?.token;
  r = await req('/admin/logs/operations', { token: lv2Token });
  check('2级可查看操作日志', r.status === 200);
  r = await req('/admin/logs/logins', { token: lv2Token });
  check('2级可查看登录日志', r.status === 200);
  r = await req('/admin/accounts', { token: lv2Token });
  check('2级不可查看账号列表 403', r.status === 403);

  // 17. 超管查操作日志/登录日志/积分流水
  r = await req('/admin/logs/operations?page=1&pageSize=10', { token: adminToken });
  check('超管操作日志', r.status === 200 && r.data.total >= 5, `total=${r.data.total}`);
  r = await req('/admin/logs/logins?page=1&pageSize=10', { token: adminToken });
  check('超管登录日志(含失败)', r.status === 200 && r.data.total >= 3, `total=${r.data.total}`);
  r = await req('/admin/point-logs?page=1&pageSize=10', { token: adminToken });
  check('超管积分流水', r.status === 200 && r.data.total >= 2, `total=${r.data.total}`);

  // 18. 禁用代理后其 token 立即失效
  r = await req(`/admin/accounts/${agentId}`, { method: 'PUT', token: adminToken, body: { status: 0 } });
  check('禁用代理', r.status === 200);
  r = await req('/admin/auth/me', { token: agentToken });
  check('禁用后 token 立即失效', r.status === 403, `status=${r.status}`);

  const failed = results.filter((x) => !x.ok).length;
  log(`\n===== 结果: ${results.length - failed}/${results.length} 通过 =====`);
  process.exit(failed > 0 ? 1 : 0);
})().catch((e) => { console.error('脚本异常:', e); process.exit(1); });
