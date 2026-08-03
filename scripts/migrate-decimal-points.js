/* 积分支持小数：积分价 / 积分余额 / 积分流水列 INT → DECIMAL(10,2) */
const mysql = require('mysql2/promise');
require('dotenv').config();

(async () => {
  const conn = await mysql.createConnection({
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE || 'card_platform',
  });

  // 1. apps 表积分价字段
  const appCols = [
    ['day_points', '天卡积分价(0=代理不可开)'],
    ['week_points', '周卡积分价'],
    ['month_points', '月卡积分价'],
    ['quarter_points', '季卡积分价'],
    ['half_year_points', '半年卡积分价'],
    ['year_points', '年卡积分价'],
    ['permanent_points', '永久卡积分价'],
  ];
  for (const [name, comment] of appCols) {
    await conn.query(
      `ALTER TABLE apps MODIFY COLUMN ${name} DECIMAL(10,2) NOT NULL DEFAULT 0 COMMENT '${comment}'`
    );
  }
  console.log('✅ apps 积分价字段已改为 DECIMAL(10,2)');

  // 2. admin_users 积分余额
  await conn.query(
    "ALTER TABLE admin_users MODIFY COLUMN points DECIMAL(10,2) NOT NULL DEFAULT 0 COMMENT '积分余额（代理开卡扣减，支持小数）'"
  );
  console.log('✅ admin_users.points 已改为 DECIMAL(10,2)');

  // 3. point_logs 积分流水
  await conn.query(
    "ALTER TABLE point_logs MODIFY COLUMN points DECIMAL(10,2) NOT NULL COMMENT '变动积分（扣减为负数，支持小数）'"
  );
  await conn.query(
    "ALTER TABLE point_logs MODIFY COLUMN balance_after DECIMAL(10,2) NOT NULL DEFAULT 0"
  );
  console.log('✅ point_logs 积分字段已改为 DECIMAL(10,2)');

  await conn.end();
  console.log('迁移完成：积分支持最多两位小数');
})().catch((e) => {
  console.error('迁移失败:', e.message);
  process.exit(1);
});
