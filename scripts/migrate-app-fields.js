const mysql = require('mysql2/promise');

async function main() {
  const pool = mysql.createPool({
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: parseInt(process.env.MYSQL_PORT || '3306'),
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || 'root',
    database: process.env.MYSQL_DATABASE || 'card_platform',
    waitForConnections: true,
    connectionLimit: 2
  });

  const stmts = [
    "ALTER TABLE apps ADD COLUMN remark VARCHAR(255) DEFAULT NULL COMMENT '备注说明' AFTER status",
    "ALTER TABLE apps ADD COLUMN available_start_date DATETIME DEFAULT NULL COMMENT '应用可用起始日期' AFTER remark",
    "ALTER TABLE apps ADD COLUMN available_end_date DATETIME DEFAULT NULL COMMENT '应用可用截止日期' AFTER available_start_date",
    "ALTER TABLE apps ADD COLUMN limit_online TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否限制在线数' AFTER available_end_date",
    "ALTER TABLE apps ADD COLUMN online_limit INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '在线用户上限 0=不限' AFTER limit_online",
    "ALTER TABLE apps ADD COLUMN verify_code VARCHAR(64) DEFAULT NULL COMMENT '收费验证代码(预留)' AFTER online_limit",
    "ALTER TABLE apps ADD COLUMN trial_enabled TINYINT(1) NOT NULL DEFAULT 0 COMMENT '开启试用' AFTER verify_code",
    "ALTER TABLE apps ADD COLUMN trial_hours INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '试用时长(小时)' AFTER trial_enabled",
    "ALTER TABLE apps ADD COLUMN trial_allow_free TINYINT(1) NOT NULL DEFAULT 0 COMMENT '允许设备免费试用' AFTER trial_hours",
    "ALTER TABLE apps ADD COLUMN min_version VARCHAR(32) DEFAULT NULL COMMENT '最低版本号' AFTER trial_allow_free",
    "ALTER TABLE apps ADD COLUMN announcement VARCHAR(255) DEFAULT NULL COMMENT '客户端公告' AFTER min_version",
    "ALTER TABLE apps ADD COLUMN sign_mode VARCHAR(16) NOT NULL DEFAULT 'dual' COMMENT '签名验证模式 dual=双模式兼容 compatible=兼容模式 forced=强制模式' AFTER announcement",
    "ALTER TABLE apps ADD COLUMN kick_old_device TINYINT(1) NOT NULL DEFAULT 0 COMMENT '设备超限顶号' AFTER sign_mode",
    "ALTER TABLE activations MODIFY card_id INT UNSIGNED DEFAULT NULL COMMENT '卡密ID（试用会话为NULL）'"
  ];

  for (const stmt of stmts) {
    try {
      await pool.execute(stmt);
      console.log('[OK]', stmt.split(' ').slice(0, 6).join(' ') + '...');
    } catch (err) {
      if (err.code === 'ER_DUP_FIELDNAME' || (err.message && err.message.includes('Duplicate column'))) {
        console.log('[SKIP] 已存在:', stmt.split(' ')[4]);
      } else {
        console.log('[WARN]', err.message);
      }
    }
  }

  await pool.end();
  console.log('Done.');
}

main().catch((e) => { console.error('Migration failed:', e.message); process.exit(1); });
