'use strict';

/**
 * 迁移脚本：分级账号体系 + 积分体系 + 日志体系
 * 1. 新建 admin_users / login_logs / admin_logs / point_logs 表
 * 2. apps 表新增 7 个积分价字段
 * 3. cards 表新增 created_by / created_by_name（开卡人）
 * 4. seed 默认 1 级超管 admin / admin123（首登强制改密）
 */
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const { pool } = require('../src/config/mysql');

const conn = pool;

async function main() {
  // 1. 账号表
  await conn.query(`
    CREATE TABLE IF NOT EXISTS admin_users (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      username VARCHAR(50) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      level TINYINT UNSIGNED NOT NULL DEFAULT 3 COMMENT '1=平台主 2=管理员 3=代理',
      points INT NOT NULL DEFAULT 0 COMMENT '积分余额（代理开卡扣减）',
      status TINYINT UNSIGNED NOT NULL DEFAULT 1 COMMENT '1=启用 0=禁用',
      remark VARCHAR(255) DEFAULT NULL,
      last_login_at DATETIME DEFAULT NULL,
      must_change_password TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否首次登录需改密',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 2. 登录日志
  await conn.query(`
    CREATE TABLE IF NOT EXISTS login_logs (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      username VARCHAR(50) NOT NULL,
      success TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1=成功 0=失败',
      message VARCHAR(255) DEFAULT NULL,
      ip VARCHAR(64) DEFAULT NULL,
      user_agent VARCHAR(255) DEFAULT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_login_logs_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 3. 操作日志
  await conn.query(`
    CREATE TABLE IF NOT EXISTS admin_logs (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      admin_id INT UNSIGNED DEFAULT NULL,
      username VARCHAR(50) DEFAULT NULL,
      module VARCHAR(50) NOT NULL,
      action VARCHAR(50) NOT NULL,
      target VARCHAR(255) DEFAULT NULL,
      detail TEXT DEFAULT NULL,
      ip VARCHAR(64) DEFAULT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_admin_logs_created (created_at),
      INDEX idx_admin_logs_admin (admin_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 4. 积分流水
  await conn.query(`
    CREATE TABLE IF NOT EXISTS point_logs (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      admin_id INT UNSIGNED NOT NULL,
      username VARCHAR(50) NOT NULL,
      type VARCHAR(20) NOT NULL COMMENT 'recharge=充值 adjust=调整 consume=开卡消费',
      points INT NOT NULL COMMENT '变动积分（扣减为负数）',
      balance_after INT NOT NULL DEFAULT 0,
      remark VARCHAR(255) DEFAULT NULL,
      operator_id INT UNSIGNED DEFAULT NULL,
      operator_name VARCHAR(50) DEFAULT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_point_logs_admin (admin_id),
      INDEX idx_point_logs_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 5. apps 表积分价字段
  const appCols = [
    ['day_points', 'INT NOT NULL DEFAULT 0 COMMENT \'天卡积分价(0=代理不可开)\''],
    ['week_points', 'INT NOT NULL DEFAULT 0 COMMENT \'周卡积分价\''],
    ['month_points', 'INT NOT NULL DEFAULT 0 COMMENT \'月卡积分价\''],
    ['quarter_points', 'INT NOT NULL DEFAULT 0 COMMENT \'季卡积分价\''],
    ['half_year_points', 'INT NOT NULL DEFAULT 0 COMMENT \'半年卡积分价\''],
    ['year_points', 'INT NOT NULL DEFAULT 0 COMMENT \'年卡积分价\''],
    ['permanent_points', 'INT NOT NULL DEFAULT 0 COMMENT \'永久卡积分价\''],
  ];
  const [appExisting] = await conn.query(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'apps'"
  );
  const appColSet = new Set(appExisting.map((r) => r.COLUMN_NAME));
  for (const [name, def] of appCols) {
    if (!appColSet.has(name)) {
      await conn.query(`ALTER TABLE apps ADD COLUMN ${name} ${def}`);
    }
  }

  // 6. cards 表开卡人
  const [cardExisting] = await conn.query(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'cards'"
  );
  const cardColSet = new Set(cardExisting.map((r) => r.COLUMN_NAME));
  if (!cardColSet.has('created_by')) {
    await conn.query('ALTER TABLE cards ADD COLUMN created_by INT UNSIGNED DEFAULT NULL COMMENT \'开卡人(admin_users.id)\'');
  }
  if (!cardColSet.has('created_by_name')) {
    await conn.query('ALTER TABLE cards ADD COLUMN created_by_name VARCHAR(50) DEFAULT NULL COMMENT \'开卡人用户名\'');
  }
  const [cardIndexes] = await conn.query("SHOW INDEX FROM cards WHERE Key_name = 'idx_cards_created_by'");
  if (cardIndexes.length === 0) {
    await conn.query('ALTER TABLE cards ADD INDEX idx_cards_created_by (created_by)');
  }

  // 7. seed 超管
  const [[{ c }]] = await conn.query("SELECT COUNT(*) AS c FROM admin_users WHERE username = 'admin'");
  if (c === 0) {
    const hash = await bcrypt.hash('admin123', 10);
    await conn.query(
      'INSERT INTO admin_users (username, password_hash, level, must_change_password) VALUES (?, ?, 1, 1)',
      ['admin', hash]
    );
    console.log('已创建默认超管: admin / admin123（首次登录需修改密码）');
  } else {
    console.log('默认超管已存在，跳过');
  }

  console.log('迁移完成');
  await pool.end();
}

main().catch((e) => {
  console.error('迁移失败:', e.message);
  process.exitCode = 1;
});
