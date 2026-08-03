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
  let apps = [];
  let allCards = [];
  // Store: { id, cardCode, cardType, activationScope, deviceLimit }
  let deviceLimitCard = null;
  let unbindCard = null;
  let kickCard = null;
  let exportCardIds = [];

  try {
    // ==================== 1. 创建3个应用 ====================
    console.log('\n=== 1. 创建3个应用 ===');
    for (let i = 1; i <= 3; i++) {
      const r = await req('POST', '/admin/apps', adminHeaders, { name: '高级测试应用' + i });
      check('创建应用' + i + '成功', r.status === 201 && r.body && r.body.appId);
      if (r.body && r.body.appId) {
        apps.push(r.body);
        console.log('   应用' + i + ':', r.body.id, 'appId:', r.body.appId);
      }
    }
    check('成功创建3个应用', apps.length === 3);

    // ==================== 2. 创建多种类型的卡密（每种至少一张） ====================
    console.log('\n=== 2. 创建多种类型的卡密 ===');
    const cardTypes = ['day', 'week', 'month', 'quarter', 'half_year', 'year', 'permanent'];
    for (const ct of cardTypes) {
      const r = await req('POST', '/admin/cards', adminHeaders, {
        cardType: ct,
        activationScope: 'multi',
        quantity: 1,
      });
      check('创建 ' + ct + ' 类型卡密成功', r.status === 201 && Array.isArray(r.body) && r.body.length === 1);
      if (r.body && r.body[0]) {
        allCards.push(r.body[0]);
        console.log('   ' + ct + ': ' + r.body[0].cardCode + ' (ID:' + r.body[0].id + ')');
      }
    }
    check('已创建7种类型卡密', allCards.length === 7);

    // ==================== 3. 批量生成卡密（quantity=5） ====================
    console.log('\n=== 3. 批量生成卡密（quantity=5） ===');
    const batchR = await req('POST', '/admin/cards', adminHeaders, {
      cardType: 'month',
      activationScope: 'multi',
      quantity: 5,
      batchNo: 'BATCH-' + Date.now(),
      remark: '批量测试',
    });
    check('批量生成5张成功', batchR.status === 201 && Array.isArray(batchR.body) && batchR.body.length === 5);
    if (batchR.body) {
      for (const c of batchR.body) {
        allCards.push(c);
      }
      console.log('   批量生成的卡密IDs:', batchR.body.map(c => c.id).join(', '));
    }

    // ==================== 4. 搜索卡密 ====================
    console.log('\n=== 4. 搜索卡密 ===');
    // Use first card's cardCode to search
    const firstCode = allCards[0].cardCode;
    const searchPrefix = firstCode.substring(0, 6);
    const searchR = await req('GET', '/admin/cards?page=1&pageSize=20&search=' + encodeURIComponent(searchPrefix), adminHeaders);
    check('搜索卡密返回 200', searchR.status === 200 && searchR.body);
    if (searchR.body && searchR.body.data) {
      check('搜索结果包含匹配卡密', searchR.body.data.some(c => c.card_code === firstCode));
      console.log('   搜索关键词:', searchPrefix, '| 命中:', searchR.body.total, '条');
    }

    // ==================== 5. 按类型筛选卡密 ====================
    console.log('\n=== 5. 按类型筛选卡密 ===');
    const filterR = await req('GET', '/admin/cards?page=1&pageSize=20&cardType=month', adminHeaders);
    check('按类型筛选返回 200', filterR.status === 200 && filterR.body);
    if (filterR.body && filterR.body.data) {
      check('筛选结果都是 month 类型', filterR.body.data.every(c => c.card_type === 'month' || c.cardType === 'month'));
      console.log('   month 类型卡密数:', filterR.body.total);
    }

    // ==================== 6. 激活、心跳、验证循环（多设备） ====================
    console.log('\n=== 6. 激活、心跳、验证循环（多设备） ===');
    // Create a dedicated multi-device card with deviceLimit=2
    const multiDevCardR = await req('POST', '/admin/cards', adminHeaders, {
      cardType: 'month',
      activationScope: 'multi',
      quantity: 1,
      deviceLimit: 2,
      remark: '多设备测试',
    });
    check('创建多设备测试卡密成功', multiDevCardR.status === 201 && multiDevCardR.body && multiDevCardR.body[0]);
    const multiActCard = multiDevCardR.body[0];
    console.log('   多设备卡密:', multiActCard.cardCode, '| 设备上限: 2');

    const devices = ['DEV-ADV-A', 'DEV-ADV-B', 'DEV-ADV-C'];
    const tokens = [];

    for (let i = 0; i < devices.length; i++) {
      const appIdx = i < 2 ? 0 : 1; // first 2 on app1, last on app2
      const r = await req('POST', '/api/activate', {}, {
        appId: apps[appIdx].appId,
        appSecret: apps[appIdx].appSecret,
        cardCode: multiActCard.cardCode,
        deviceId: devices[i],
      });
      check('多设备激活-' + devices[i] + ' 成功', r.status === 201 && r.body && r.body.token);
      if (r.body && r.body.token) tokens.push(r.body.token);

      if (r.body && r.body.token) {
        // Heartbeat
        const hb = await req('POST', '/api/heartbeat', {}, { token: r.body.token });
        check('心跳-' + devices[i] + ' 成功', hb.status === 200 && hb.body && hb.body.success === true);

        // Verify
        const vf = await req('POST', '/api/verify', {}, { token: r.body.token });
        check('验证-' + devices[i] + ' 有效', vf.status === 200 && vf.body && vf.body.valid === true);
      }
    }
    check('多设备激活全部成功', tokens.length === devices.length);

    // ==================== 7. 设备超限测试 ====================
    console.log('\n=== 7. 设备超限测试 ===');
    // Create a card with deviceLimit=1 and try to activate on 2 devices
    const limitR = await req('POST', '/admin/cards', adminHeaders, {
      cardType: 'month',
      activationScope: 'multi',
      quantity: 1,
      deviceLimit: 1,
    });
    check('创建设备限制卡密成功', limitR.status === 201 && Array.isArray(limitR.body) && limitR.body[0]);
    deviceLimitCard = limitR.body[0];
    console.log('   限制卡密:', deviceLimitCard.cardCode, '| 设备上限: 1');

    // First device — should succeed
    const d1 = await req('POST', '/api/activate', {}, {
      appId: apps[0].appId,
      appSecret: apps[0].appSecret,
      cardCode: deviceLimitCard.cardCode,
      deviceId: 'DEV-LIMIT-1',
    });
    check('第一设备激活成功', d1.status === 201 && d1.body && d1.body.token);

    // Second device — should be rejected
    const d2 = await req('POST', '/api/activate', {}, {
      appId: apps[0].appId,
      appSecret: apps[0].appSecret,
      cardCode: deviceLimitCard.cardCode,
      deviceId: 'DEV-LIMIT-2',
    });
    check('第二设备激活被拒绝', d2.status !== 200 && d2.status !== 201);
    console.log('   第二设备返回状态:', d2.status);

    // ==================== 8. 重置应用密钥 ====================
    console.log('\n=== 8. 重置应用密钥 ===');
    const resetR = await req('POST', '/admin/apps/' + apps[0].id + '/reset-secret', adminHeaders);
    check('重置密钥成功', resetR.status === 200 && resetR.body && resetR.body.appSecret);
    const oldSecret = apps[0].appSecret;
    apps[0].appSecret = resetR.body.appSecret;
    check('新密钥与旧密钥不同', resetR.body.appSecret !== oldSecret);
    console.log('   应用1 旧密钥:', oldSecret.substring(0, 16) + '...');
    console.log('   应用1 新密钥:', apps[0].appSecret.substring(0, 16) + '...');

    // ==================== 9. 解绑设备 ====================
    console.log('\n=== 9. 解绑设备 ===');
    // Create a card, activate it, then unbind
    const unbindR = await req('POST', '/admin/cards', adminHeaders, {
      cardType: 'month',
      activationScope: 'multi',
      quantity: 1,
    });
    check('创建解绑测试卡密成功', unbindR.status === 201 && unbindR.body && unbindR.body[0]);
    unbindCard = unbindR.body[0];

    const actUnbind = await req('POST', '/api/activate', {}, {
      appId: apps[1].appId,
      appSecret: apps[1].appSecret,
      cardCode: unbindCard.cardCode,
      deviceId: 'DEV-UNBIND',
    });
    check('解绑前激活成功', actUnbind.status === 201 && actUnbind.body && actUnbind.body.token);

    // Get card detail to find activationId
    const detailBefore = await req('GET', '/admin/cards/' + unbindCard.id, adminHeaders);
    if (detailBefore.status === 200 && detailBefore.body && detailBefore.body.activations && detailBefore.body.activations.length > 0) {
      const activationId = detailBefore.body.activations[0].id;
      console.log('   激活记录ID:', activationId);

      const unbindResult = await req('POST', '/admin/cards/' + unbindCard.id + '/unbind/' + activationId, adminHeaders);
      check('解绑成功', unbindResult.status === 200 && unbindResult.body && unbindResult.body.success === true);

      // Verify token is now invalid
      const vfAfter = await req('POST', '/api/verify', {}, { token: actUnbind.body.token });
      check('解绑后 token 失效', vfAfter.status === 200 && vfAfter.body && vfAfter.body.valid === false);
    } else {
      check('获取卡密详情用于解绑', false);
    }

    // ==================== 10. 踢下线会话 ====================
    console.log('\n=== 10. 踢下线会话 ===');
    const kickR = await req('POST', '/admin/cards', adminHeaders, {
      cardType: 'week',
      activationScope: 'multi',
      quantity: 1,
    });
    check('创建踢下线测试卡密成功', kickR.status === 201 && kickR.body && kickR.body[0]);
    kickCard = kickR.body[0];

    const actKick = await req('POST', '/api/activate', {}, {
      appId: apps[1].appId,
      appSecret: apps[1].appSecret,
      cardCode: kickCard.cardCode,
      deviceId: 'DEV-KICK',
    });
    check('踢下线前激活成功', actKick.status === 201 && actKick.body && actKick.body.token);

    const detailKick = await req('GET', '/admin/cards/' + kickCard.id, adminHeaders);
    if (detailKick.status === 200 && detailKick.body && detailKick.body.sessions && detailKick.body.sessions.length > 0) {
      const session = detailKick.body.sessions[0];
      console.log('   会话ID:', session.id, '| 当前状态:', session.status);

      const kickResult = await req('POST', '/admin/cards/' + kickCard.id + '/kick/' + session.id, adminHeaders);
      check('踢下线操作成功', kickResult.status === 200 && kickResult.body && kickResult.body.success === true);

      // Verify token is invalid after kick
      const vfKick = await req('POST', '/api/verify', {}, { token: actKick.body.token });
      check('踢下线后 token 失效', vfKick.status === 200 && vfKick.body && vfKick.body.valid === false);
    } else {
      check('获取卡密详情用于踢下线', false);
    }

    // ==================== 11. 批量导出 ====================
    console.log('\n=== 11. 批量导出 ===');
    // Export first 3 cards by ID
    exportCardIds = allCards.slice(0, 3).map(c => c.id);
    console.log('   导出卡密IDs:', exportCardIds.join(', '));
    const exportR = await req('POST', '/admin/cards/batch-export', adminHeaders, { ids: exportCardIds });
    check('批量导出返回 200', exportR.status === 200 && exportR.body);
    if (exportR.body && exportR.body.downloadUrl) {
      check('批量导出返回 downloadUrl', typeof exportR.body.downloadUrl === 'string' && exportR.body.downloadUrl.length > 0);
      console.log('   下载地址:', exportR.body.downloadUrl);
    } else if (Array.isArray(exportR.body)) {
      // Some implementations may return array directly
      check('批量导出返回数组', exportR.body.length > 0);
    }

    // ==================== 12. 卡密详情（含激活记录和会话） ====================
    console.log('\n=== 12. 卡密详情（含激活记录和会话） ===');
    // Use the multiActCard that has been activated multiple times
    const detailR = await req('GET', '/admin/cards/' + multiActCard.id, adminHeaders);
    check('卡密详情返回 200', detailR.status === 200 && detailR.body);
    if (detailR.status === 200 && detailR.body) {
      console.log('   卡密状态:', detailR.body.status);
      console.log('   激活记录数:', (detailR.body.activations || []).length);
      console.log('   会话数:', (detailR.body.sessions || []).length);

      check('包含 activations 字段', Array.isArray(detailR.body.activations));
      check('包含 sessions 字段', Array.isArray(detailR.body.sessions));
      check('激活记录数 >= 2（2个应用各一条）', detailR.body.activations.length >= 2);
    }

    // Also test :id/activations endpoint
    const actsR = await req('GET', '/admin/cards/' + multiActCard.id + '/activations', adminHeaders);
    check('激活记录列表返回 200', actsR.status === 200 && Array.isArray(actsR.body));
    if (actsR.body) {
      check('激活记录数匹配', actsR.body.length === (detailR.body ? detailR.body.activations.length : actsR.body.length));
      console.log('   激活记录端点返回:', actsR.body.length, '条');
    }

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
