/* 云函数：建表 cloud_functions + cloud_function_logs */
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

  await conn.query(`
    CREATE TABLE IF NOT EXISTS cloud_functions (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(120) NOT NULL COMMENT '函数名称',
      fn_key CHAR(16) NOT NULL COMMENT '调用标识（客户端调用用）',
      description VARCHAR(255) NULL COMMENT '函数说明',
      app_id VARCHAR(32) NOT NULL COMMENT '绑定应用AppID（调用鉴权）',
      code MEDIUMTEXT NOT NULL COMMENT '函数代码，module.exports = async (ctx) => {...}',
      timeout_ms INT NOT NULL DEFAULT 5000 COMMENT '超时(毫秒)',
      status TINYINT NOT NULL DEFAULT 1 COMMENT '1启用 0禁用',
      call_count INT NOT NULL DEFAULT 0 COMMENT '累计调用次数',
      last_called_at DATETIME NULL COMMENT '最近调用时间',
      created_by INT NOT NULL COMMENT '创建人',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uk_fn_key (fn_key),
      KEY idx_app_id (app_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='云函数定义'
  `);
  console.log('✅ cloud_functions 表已就绪');

  await conn.query(`
    CREATE TABLE IF NOT EXISTS cloud_function_logs (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      fn_id BIGINT UNSIGNED NOT NULL COMMENT '函数ID',
      app_id VARCHAR(32) NULL COMMENT '调用应用',
      status VARCHAR(16) NOT NULL COMMENT 'ok/error/timeout',
      latency_ms INT NOT NULL DEFAULT 0 COMMENT '耗时(毫秒)',
      error_msg VARCHAR(500) NULL COMMENT '错误信息',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_fn_id (fn_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='云函数调用日志'
  `);
  console.log('✅ cloud_function_logs 表已就绪');

  await conn.end();
  console.log('迁移完成');
})().catch((e) => {
  console.error('迁移失败:', e.message);
  process.exit(1);
});
