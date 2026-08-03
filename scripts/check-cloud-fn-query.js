/* 云函数只读查询能力验证 */
const { pool } = require('../src/config/mysql');
const cloudFnService = require('../src/services/cloud-function.service');
const appModel = require('../src/models/app.model');

(async () => {
  const app = await appModel.findAppByAppId('7246005035f8002eea8524f4f472ce75');
  if (!app) { console.log('❌ 测试应用不存在'); process.exit(1); }

  const [r] = await pool.execute(
    'INSERT INTO cards (card_code, card_type, app_id, status, activation_scope, device_limit, valid_days) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ['C0FFEE11', 'month', app.id, 'unused', 'single', 1, 30]
  );
  const cardId = r.insertId;

  const fn = await cloudFnService.createFn({ id: 1, username: 'admin', level: 1 }, {
    name: '查卡测试',
    appId: app.app_id,
    code: `module.exports = async (ctx) => {
  const card = await ctx.query.card(ctx.input.code);
  if (!card) return { found: false };
  return { found: true, status: card.status, type: card.cardType, scope: card.activationScope };
};`
  });

  const res = await cloudFnService.testFn(fn.id, { code: 'C0FFEE11' });
  const pass = res.code === 0 && res.data && res.data.found && res.data.status === 'unused' && res.data.type === 'month';
  console.log((pass ? '✅' : '❌') + ' 只读查询卡密: ' + JSON.stringify(res.data));

  // 清理测试数据
  await pool.execute('DELETE FROM cards WHERE id = ?', [cardId]);
  await pool.execute('DELETE FROM cloud_functions WHERE id = ?', [fn.id]);
  console.log('测试数据已清理');
  process.exit(pass ? 0 : 1);
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
