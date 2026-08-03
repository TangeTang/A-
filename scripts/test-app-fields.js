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
  const opts = { method, headers: { 'Content-Type': 'application/json', ...headers } };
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
  const created = [];
  try {
    // ============ 1. 创建全字段应用 ============
    console.log('\n=== 1. 创建全字段应用 ===');
    const r1 = await req('POST', '/admin/apps', adminHeaders, {
      name: '热血江湖',
      platform: '小精灵',
      remark: '云机内部',
      availableStartDate: '2026-01-01',
      availableEndDate: '2027-12-31',
      limitOnline: true,
      onlineLimit: 10,
      verifyCode: 'hello',
      trialEnabled: true,
      trialHours: 24,
      trialAllowFree: true,
      minVersion: '1.2.0',
      announcement: '欢迎使用热血江湖',
      signMode: 'dual',
      kickOldDevice: true,
      status: 1
    });
    check('创建全字段应用成功', r1.status === 201 && r1.body && r1.body.appId);
    if (r1.body && r1.body.appId) {
      created.push(r1.body);
      console.log('   应用:', r1.body.name, 'appId:', r1.body.appId);
    }

    // ============ 2. 列表筛选 platform/name/status ============
    console.log('\n=== 2. 列表筛选 ===');
    const r2 = await req('GET', '/admin/apps?page=1&pageSize=20&platform=' + encodeURIComponent('小精灵'), adminHeaders);
    check('按发布平台筛选返回 200', r2.status === 200 && r2.body);
    if (r2.body && r2.body.data) {
      check('筛选结果包含指定平台', r2.body.data.length > 0 && r2.body.data.every((a) => a.platform === '小精灵'));
      console.log('   命中:', r2.body.total, '条');
    }
    const r2b = await req('GET', '/admin/apps?page=1&pageSize=20&name=' + encodeURIComponent('热血'), adminHeaders);
    check('按名称模糊筛选命中', r2b.status === 200 && r2b.body && r2b.body.total >= 1);

    // ============ 3. 应用详情 ============
    console.log('\n=== 3. 应用详情 ===');
    const r3 = await req('GET', '/admin/apps/' + created[0].id, adminHeaders);
    check('详情返回 200 且包含新字段', r3.status === 200 && r3.body && r3.body.platform === '小精灵' && r3.body.trial_enabled === 1 && r3.body.sign_mode === 'dual' && r3.body.kick_old_device === 1 && r3.body.limit_online === 1 && r3.body.online_limit === 10);
    if (r3.body) console.log('   platform:', r3.body.platform, '| trial:', r3.body.trial_enabled, '| minVersion:', r3.body.min_version);

    // ============ 4. 编辑应用 ============
    console.log('\n=== 4. 编辑应用 ===');
    const r4 = await req('PUT', '/admin/apps/' + created[0].id, adminHeaders, {
      name: '热血江湖',
      platform: '蜂窝',
      remark: '更新备注',
      availableStartDate: '2026-01-01',
      availableEndDate: null,
      limitOnline: false,
      onlineLimit: 0,
      verifyCode: '',
      trialEnabled: false,
      trialHours: 0,
      trialAllowFree: false,
      minVersion: '',
      announcement: '新公告内容',
      signMode: 'forced',
      kickOldDevice: false,
      status: 0
    });
    check('编辑应用成功', r4.status === 200);
    const r4b = await req('GET', '/admin/apps/' + created[0].id, adminHeaders);
    check('编辑后字段生效', r4b.status === 200 && r4b.body.platform === '蜂窝' && r4b.body.status === 0 && r4b.body.sign_mode === 'forced' && r4b.body.available_end_date === null && r4b.body.announcement === '新公告内容');
    // 部分字段更新不应重置其他字段
    const r4c = await req('PUT', '/admin/apps/' + created[0].id, adminHeaders, { remark: '仅改备注' });
    const r4d = await req('GET', '/admin/apps/' + created[0].id, adminHeaders);
    check('部分更新不重置其他字段', r4c.status === 200 && r4d.status === 200 && r4d.body.remark === '仅改备注' && r4d.body.name === '热血江湖' && r4d.body.platform === '蜂窝' && r4d.body.sign_mode === 'forced');

    // ============ 5. 试用激活端点 ============
    console.log('\n=== 5. 试用激活 /api/trial ===');
    // 恢复启用但保持试用关闭
    await req('PUT', '/admin/apps/' + created[0].id, adminHeaders, { name: '热血江湖', status: 1, trialEnabled: false });
    const r5 = await req('POST', '/api/trial', {}, {
      appId: created[0].appId,
      appSecret: created[0].appSecret,
      deviceId: 'DEV-TRIAL-1'
    });
    check('试用关闭时被拒绝', r5.status === 403 && r5.body && r5.body.code === 'TRIAL_NOT_ENABLED');
    console.log('   返回:', r5.status, r5.body && r5.body.code);

    // 开启试用 + 最低版本号
    await req('PUT', '/admin/apps/' + created[0].id, adminHeaders, { trialEnabled: true, trialHours: 24, trialAllowFree: true, minVersion: '1.2.0' });
    const r5b = await req('POST', '/api/trial', {}, {
      appId: created[0].appId,
      appSecret: created[0].appSecret,
      deviceId: 'DEV-TRIAL-2',
      version: '2.0.0'
    });
    check('试用开启后激活成功', r5b.status === 201 && r5b.body && r5b.body.token && r5b.body.trial === true);
    if (r5b.body) {
      console.log('   trial token:', r5b.body.token.slice(0, 16) + '...', '| expiresAt:', r5b.body.expiresAt, '| announcement:', r5b.body.announcement);
      const vf = await req('POST', '/api/verify', {}, { token: r5b.body.token });
      check('试用 token 验证有效', vf.status === 200 && vf.body && vf.body.valid === true);
      const hb = await req('POST', '/api/heartbeat', {}, { token: r5b.body.token });
      check('试用 token 心跳成功', hb.status === 200 && hb.body && hb.body.success === true);
    }

    // 试用 + 最低版本校验
    const r5c = await req('POST', '/api/trial', {}, {
      appId: created[0].appId,
      appSecret: created[0].appSecret,
      deviceId: 'DEV-TRIAL-3',
      version: '1.0.0'
    });
    check('试用版本过低被拒绝', r5c.status === 403 && r5c.body && r5c.body.code === 'VERSION_TOO_LOW');
    console.log('   返回:', r5c.status, r5c.body && r5c.body.code);

    // ============ 6. 在线数限制（不顶号） ============
    console.log('\n=== 6. 在线数限制 ===');
    const r6 = await req('POST', '/admin/apps', adminHeaders, {
      name: '在线限制测试',
      platform: '小精灵',
      status: 1,
      limitOnline: true,
      onlineLimit: 1,
      kickOldDevice: false
    });
    check('创建在线限制应用成功', r6.status === 201 && r6.body && r6.body.appId);
    if (r6.body && r6.body.appId) {
      created.push(r6.body);
      // 需要一张卡
      const cr = await req('POST', '/admin/cards', adminHeaders, { cardType: 'month', activationScope: 'single', appId: r6.body.id, quantity: 1 });
      check('创建单应用卡密成功', cr.status === 201 && cr.body && cr.body[0]);
      if (cr.body && cr.body[0]) {
        const a1 = await req('POST', '/api/activate', {}, { appId: r6.body.appId, appSecret: r6.body.appSecret, cardCode: cr.body[0].cardCode, deviceId: 'DEV-OL-1' });
        check('第一设备激活成功', a1.status === 201 && a1.body && a1.body.token);
        const a2 = await req('POST', '/api/activate', {}, { appId: r6.body.appId, appSecret: r6.body.appSecret, cardCode: cr.body[0].cardCode, deviceId: 'DEV-OL-2' });
        check('在线数满时第二设备被拒(不顶号)', a2.status === 403 && a2.body && a2.body.code === 'ONLINE_LIMIT_REACHED');
        console.log('   返回:', a2.status, a2.body && a2.body.code);
      }
    }

    // ============ 7. 应用可用日期校验 ============
    console.log('\n=== 7. 应用可用日期 ===');
    const r7 = await req('POST', '/admin/apps', adminHeaders, {
      name: '未来可用应用',
      platform: '小精灵',
      status: 1,
      availableStartDate: '2030-01-01',
      availableEndDate: '2031-01-01'
    });
    check('创建未来可用应用成功', r7.status === 201 && r7.body && r7.body.appId);
    if (r7.body && r7.body.appId) {
      const cr = await req('POST', '/admin/cards', adminHeaders, { cardType: 'day', activationScope: 'single', appId: r7.body.id, quantity: 1 });
      if (cr.status === 201 && cr.body && cr.body[0]) {
        const a = await req('POST', '/api/activate', {}, { appId: r7.body.appId, appSecret: r7.body.appSecret, cardCode: cr.body[0].cardCode, deviceId: 'DEV-DATE-1' });
        check('未到起始日期激活被拒', a.status === 403 && a.body && a.body.code === 'APP_NOT_AVAILABLE');
        console.log('   返回:', a.status, a.body && a.body.code);
      } else {
        check('创建日期测试卡密', false);
      }
    }

    // ============ 8. 删除应用 ============
    console.log('\n=== 8. 删除应用 ===');
    const r8 = await req('DELETE', '/admin/apps/' + created[0].id, adminHeaders);
    check('删除应用成功', r8.status === 200 && r8.body && r8.body.success === true);
    const r8b = await req('GET', '/admin/apps/' + created[0].id, adminHeaders);
    check('删除后详情 404', r8b.status === 404);

  } catch (err) {
    console.error('  [FATAL]', err.message);
    failed++;
  }

  const total = passed + failed;
  console.log('\n' + '='.repeat(40));
  console.log('  测试完成: ' + passed + '/' + total + ' passed');
  console.log('='.repeat(40));
  process.exit(failed > 0 ? 1 : 0);
}

main();
