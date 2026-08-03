/* 开数支持大数值：device_limit 列 TINYINT UNSIGNED(最大255) → INT UNSIGNED(最大42亿) */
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

  // 1. cards 表开数
  await conn.query(
    "ALTER TABLE cards MODIFY COLUMN device_limit INT UNSIGNED NOT NULL DEFAULT 1 COMMENT '每应用设备限制'"
  );
  console.log('✅ cards.device_limit 已改为 INT UNSIGNED（支持最大 42 亿开）');

  // 2. activations 表设备限制快照
  await conn.query(
    "ALTER TABLE activations MODIFY COLUMN device_limit INT UNSIGNED NOT NULL DEFAULT 1 COMMENT '该应用的设备限制数'"
  );
  console.log('✅ activations.device_limit 已改为 INT UNSIGNED');

  await conn.end();
  console.log('迁移完成：开数支持超过 1000');
})().catch((e) => {
  console.error('迁移失败:', e.message);
  process.exit(1);
});
