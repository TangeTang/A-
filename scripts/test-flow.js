'use strict';

const BASE = 'http://localhost:5175';
const ADMIN_KEY = 'change-me';
const adminHeaders = { 'x-admin-api-key': ADMIN_KEY, 'Content-Type': 'application/json' };

let passed = 0;
let failed = 0;

function check(name, condition) {
  if (condition) {
    passed++;
    console.log('  [OK] ' + name);
  } else {
    failed++;
    console.log('  [FAIL] ' + name);
  }
}

async function req(method, path, headers, body) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
  };
  if (body !== undefined) opts.body = JSON.stringify(body);
  const res = await fetch(BASE + path, opts);
  let data;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, body: data };
}

async function main() {
  let app1 = null;   // { id, appId, appSecret }
  let app2 = null;
  let singleCard = null;   // single-mode card
  let multiCard = null;    // multi-mode card
  let token = '';
  let multiToken = '';

  try {
    // ==================== 1. Health Check ====================
    console.log('\n=== 1. Health Check ===');
    const health = await req('GET', '/health');
    check('health 返回 200 且 status 为 ok', health.status === 200 && health.body && health.body.status === 'ok');

    // ==================== 2. 创建应用1 ====================
    console.log('\n=== 2. 创建第一个应用 ===');
    const r1 = await req('POST', '/admin/apps', adminHeaders, { name: '测试应用1' });
    check('创建应用返回 201 含 appId/appSecret', r1.status === 201 && r1.body && r1.body.appId && r1.body.appSecret);
    app1 = r1.body;
    console.log('   应用1 ID:', app1.id, 'appId:', app1.appId);

    // ==================== 3. 创建应用2 ====================
    console.log('\n=== 3. 创建第二个应用 ===');
    const r2 = await req('POST', '/admin/apps', adminHeaders, { name: '测试应用2' });
    check('创建应用2返回 201', r2.status === 201 && r2.body && r2.body.appId);
    app2 = r2.body;
    console.log('   应用2 ID:', app2.id, 'appId:', app2.appId);

    // ==================== 4. 列出应用列表 ====================
    console.log('\n=== 4. 列出应用列表 ===');
    const apps = await req('GET', '/admin/apps', adminHeaders);
    check('应用列表返回 200 且 data 为数组', apps.status === 200 && apps.body && Array.isArray(apps.body.data));
    check('列表包含至少2个应用', apps.body.data && apps.body.data.length >= 2);

    // ==================== 5. 创建单应用卡密（single + month） ====================
    console.log('\n=== 5. 创建单应用卡密（single + month） ===');
    const cs = await req('POST', '/admin/cards', adminHeaders, {
      cardType: 'month',
      activationScope: 'single',
      quantity: 1,
    });
    check('创建成功 201 且返回包含 cardCode', cs.status === 201 && Array.isArray(cs.body) && cs.body[0] && cs.body[0].cardCode);
    singleCard = cs.body[0];
    console.log('   single 卡密:', singleCard.cardCode, 'ID:', singleCard.id);

    // ==================== 6. 创建多应用卡密（multi + year） ====================
    console.log('\n=== 6. 创建多应用卡密（multi + year） ===');
    const cm = await req('POST', '/admin/cards', adminHeaders, {
      cardType: 'year',
      activationScope: 'multi',
      quantity: 1,
    });
    check('创建成功 201', cm.status === 201 && Array.isArray(cm.body) && cm.body[0] && cm.body[0].cardCode);
    multiCard = cm.body[0];
    console.log('   multi 卡密:', multiCard.cardCode, 'ID:', multiCard.id);

    // ==================== 7. 列出卡密列表 ====================
    console.log('\n=== 7. 列出卡密列表 ===');
    const cards = await req('GET', '/admin/cards', adminHeaders);
    check('卡密列表返回 200', cards.status === 200);
    check('列表中有 data 和 total', cards.body && typeof cards.body.total !== 'undefined');
    console.log('   总计:', cards.body.total, '条');

    // ==================== 8. 用正确参数激活 single 卡密 ====================
    console.log('\n=== 8. 用正确参数激活 single 卡密 ===');
    const act1 = await req('POST', '/api/activate', {}, {
      appId: app1.appId,
      appSecret: app1.appSecret,
      cardCode: singleCard.cardCode,
      deviceId: 'DEV-FLOW-1',
    });
    check('激活成功 201 且返回 token', act1.status === 201 && act1.body && act1.body.token);
    token = act1.body.token;
    console.log('   Token:', token ? token.substring(0, 30) + '...' : 'N/A');

    // ==================== 9. 验证 token ====================
    console.log('\n=== 9. 验证 token ===');
    const v1 = await req('POST', '/api/verify', {}, { token });
    check('验证成功返回 valid=true', v1.status === 200 && v1.body && v1.body.valid === true);
    if (v1.body && v1.body.cardType) console.log('   卡类型:', v1.body.cardType, '| 过期时间:', v1.body.expiresAt);

    // ==================== 10. 心跳 ====================
    console.log('\n=== 10. 心跳 ===');
    const hb = await req('POST', '/api/heartbeat', {}, { token });
    check('心跳返回 success=true', hb.status === 200 && hb.body && hb.body.success === true);

    // ==================== 11. 用错误 appSecret 激活（应失败） ====================
    console.log('\n=== 11. 用错误 appSecret 激活（应失败） ===');
    const actBad = await req('POST', '/api/activate', {}, {
      appId: app1.appId,
      appSecret: 'wrong-secret-xxx',
      cardCode: singleCard.cardCode,
      deviceId: 'DEV-FLOW-2',
    });
    check('错误 appSecret 返回非 200', actBad.status !== 200);

    // ==================== 12. single 卡密在另一应用激活（应失败） ====================
    console.log('\n=== 12. single 卡密在另一应用激活（应失败） ===');
    const actCross = await req('POST', '/api/activate', {}, {
      appId: app2.appId,
      appSecret: app2.appSecret,
      cardCode: singleCard.cardCode,
      deviceId: 'DEV-FLOW-3',
    });
    check('single 跨应用激活失败', actCross.status !== 200);

    // ==================== 13. multi 卡密在另一应用激活（应成功） ====================
    console.log('\n=== 13. multi 卡密在另一应用激活（应成功） ===');
    const actMulti = await req('POST', '/api/activate', {}, {
      appId: app2.appId,
      appSecret: app2.appSecret,
      cardCode: multiCard.cardCode,
      deviceId: 'DEV-FLOW-M1',
    });
    check('multi 跨应用激活成功', actMulti.status === 201 && actMulti.body && actMulti.body.token);
    multiToken = actMulti.body.token;
    console.log('   multi Token:', multiToken ? multiToken.substring(0, 30) + '...' : 'N/A');

    // ==================== 14. 列出卡密详情 ====================
    console.log('\n=== 14. 列出卡密详情 ===');
    const d1 = await req('GET', '/admin/cards/' + singleCard.id, adminHeaders);
    check('卡密详情返回 200', d1.status === 200 && d1.body);
    if (d1.body) console.log('   卡密状态:', d1.body.status, '| 激活次数:', (d1.body.activations || []).length);

    // ==================== 15. 禁用卡密 ====================
    console.log('\n=== 15. 禁用卡密 ===');
    const dis = await req('POST', '/admin/cards/' + singleCard.id + '/disable', adminHeaders);
    check('禁用成功返回 success=true', dis.status === 200 && dis.body && dis.body.success === true);

    // ==================== 16. 禁用后验证 token（应失败） ====================
    console.log('\n=== 16. 禁用后验证 token（应失败） ===');
    const vAfter = await req('POST', '/api/verify', {}, { token });
    check('禁用后验证返回 valid=false', vAfter.status === 200 && vAfter.body && vAfter.body.valid === false);

    // ==================== 17. 退出登录 ====================
    console.log('\n=== 17. 退出登录 ===');
    const lo = await req('POST', '/api/logout', {}, { token: multiToken });
    check('退出登录成功', lo.status === 200 && lo.body && lo.body.success === true);

  } catch (err) {
    console.error('  [FATAL] 测试运行异常:', err.message);
    failed++;
  }

  // ==================== 最终统计 ====================
  const total = passed + failed;
  console.log('\n' + '='.repeat(40));
  console.log('  测试完成: ' + passed + '/' + total + ' passed');
  console.log('='.repeat(40));

  process.exit(failed > 0 ? 1 : 0);
}

main();
