/* 云函数：初始化示例函数（幂等）
 * 仅当 cloud_functions 表为空时插入 5 个示例函数，并绑定到第一个应用；
 * 若无应用则跳过（提示先创建应用后重跑本脚本）。
 * 示例覆盖 ctx 全部能力：回显 / 计算 / 卡密查询 / 应用查询 / HTTP 请求。
 */
'use strict';
const mysql = require('mysql2/promise');
require('dotenv').config();

const EXAMPLES = [
  {
    name: '示例-参数回显',
    description: '回显调用参数与调用上下文，适合首次联调',
    fnKey: 'a1b2c3d4e5f6a7b8',
    timeoutMs: 5000,
    code: `module.exports = async (ctx) => {
  // 回显调用参数，附带调用上下文（应用/函数信息）
  return {
    echo: ctx.input,
    app: ctx.app,
    fn: ctx.fn,
    time: new Date().toISOString()
  };
};`
  },
  {
    name: '示例-两数相加',
    description: '演示 args 传参：args = { a: 3, b: 4 } 返回 { sum: 7 }',
    fnKey: 'b2c3d4e5f6a7b8c9',
    timeoutMs: 5000,
    code: `module.exports = async (ctx) => {
  // 两数相加：args = { a: 3, b: 4 } => { sum: 7 }
  const a = Number((ctx.input && ctx.input.a) || 0);
  const b = Number((ctx.input && ctx.input.b) || 0);
  return { a, b, sum: a + b };
};`
  },
  {
    name: '示例-卡密查询',
    description: '按卡密编号查询卡密信息（只读）：args = { cardCode: "A1B2C3D4" }',
    fnKey: 'c3d4e5f6a7b8c9d0',
    timeoutMs: 5000,
    code: `module.exports = async (ctx) => {
  // 按卡密编号查询卡密信息：args = { cardCode: "A1B2C3D4" }
  const code = ctx.input && ctx.input.cardCode;
  if (!code) {
    throw new Error('缺少参数 cardCode');
  }
  const card = await ctx.query.card(code);
  if (!card) {
    return { found: false, cardCode: code };
  }
  return { found: true, card };
};`
  },
  {
    name: '示例-应用信息查询',
    description: '查询应用信息（只读）：不传 appId 时查询当前调用应用',
    fnKey: 'd4e5f6a7b8c9d0e1',
    timeoutMs: 5000,
    code: `module.exports = async (ctx) => {
  // 查询应用信息：不传 appId 时默认查询当前调用应用
  const target = (ctx.input && ctx.input.appId) || ctx.app.appId;
  const app = await ctx.query.app(target);
  if (!app) {
    return { found: false, appId: target };
  }
  return { found: true, app };
};`
  },
  {
    name: '示例-HTTP请求转发',
    description: '请求外部 http/https 接口并返回：args = { url: "https://example.com/api" }',
    fnKey: 'e5f6a7b8c9d0e1f2',
    timeoutMs: 6000,
    code: `module.exports = async (ctx) => {
  // 请求外部 http/https 接口：args = { url: "https://example.com/api" }
  const url = ctx.input && ctx.input.url;
  if (!url) {
    throw new Error('缺少参数 url');
  }
  const res = await ctx.http.get(url, { timeout: 5000 });
  return {
    status: res.status,
    json: res.json,
    text: String(res.text).slice(0, 500)
  };
};`
  }
];

(async () => {
  const conn = await mysql.createConnection({
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE || 'card_platform'
  });

  const [[{ count }]] = await conn.query('SELECT COUNT(*) AS count FROM cloud_functions');
  if (Number(count) > 0) {
    console.log('ℹ️ cloud_functions 表已有数据，跳过示例云函数初始化');
    await conn.end();
    return;
  }

  const [apps] = await conn.query('SELECT app_id, name FROM apps ORDER BY id ASC LIMIT 1');
  if (!apps.length) {
    console.log('⚠️ 尚无应用，跳过示例云函数。请先创建应用后重跑：node scripts/seed-cloud-functions.js');
    await conn.end();
    return;
  }

  const appId = apps[0].app_id;
  for (const ex of EXAMPLES) {
    await conn.execute(
      `INSERT INTO cloud_functions (name, fn_key, description, app_id, code, timeout_ms, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, 1, 1)`,
      [ex.name, ex.fnKey, ex.description, appId, ex.code, ex.timeoutMs]
    );
    console.log(`✅ 已创建示例云函数：${ex.name}（fnKey=${ex.fnKey}）`);
  }

  console.log(`\n示例云函数已绑定应用：${apps[0].name}（appId=${appId}）`);
  console.log('可在后台「云函数」中查看/测试/编辑，或重新绑定到其他应用');
  await conn.end();
})().catch((e) => {
  console.error('示例云函数初始化失败:', e.message);
  process.exit(1);
});
