/* 升级签名鉴权：apps 表新增 app_secret_enc（AES 加密的明文 AppSecret，用于服务端 HMAC 验签） */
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

  const [[col]] = await conn.query(
    `SELECT COUNT(*) AS cnt FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'apps' AND COLUMN_NAME = 'app_secret_enc'`
  );

  if (col.cnt === 0) {
    await conn.query('ALTER TABLE apps ADD COLUMN app_secret_enc VARCHAR(255) NULL COMMENT "AES加密的AppSecret明文(签名验签用)"');
    console.log('✅ 已添加列 apps.app_secret_enc');
  } else {
    console.log('ℹ️ 列 apps.app_secret_enc 已存在，跳过');
  }

  await conn.end();
  console.log('迁移完成。说明：已有应用的 app_secret_enc 为空，客户端仍走明文方式；在后台对该应用「重置密钥」后可启用签名鉴权。');
})().catch((e) => {
  console.error('迁移失败:', e.message);
  process.exit(1);
});
