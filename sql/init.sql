-- 卡密平台数据库初始化
-- 应用 + 固定类型卡密 + 激活/会话

CREATE DATABASE IF NOT EXISTS card_platform DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE card_platform;

-- 应用表
CREATE TABLE IF NOT EXISTS apps (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL COMMENT '应用名称',
  platform VARCHAR(50) DEFAULT NULL COMMENT '发布平台',
  app_id VARCHAR(32) NOT NULL UNIQUE COMMENT '应用标识（分发用）',
  app_secret VARCHAR(64) NOT NULL COMMENT '应用密钥（分发用，hash存储）',
  status TINYINT UNSIGNED NOT NULL DEFAULT 1 COMMENT '1=正常 0=禁用',
  remark VARCHAR(255) DEFAULT NULL COMMENT '备注说明',
  available_start_date DATETIME DEFAULT NULL COMMENT '应用可用起始日期',
  available_end_date DATETIME DEFAULT NULL COMMENT '应用可用截止日期',
  limit_online TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否限制在线数',
  online_limit INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '在线用户上限 0=不限',
  verify_code VARCHAR(64) DEFAULT NULL COMMENT '收费验证代码(预留)',
  trial_enabled TINYINT(1) NOT NULL DEFAULT 0 COMMENT '开启试用',
  trial_hours INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '试用时长(小时)',
  trial_allow_free TINYINT(1) NOT NULL DEFAULT 0 COMMENT '允许设备免费试用',
  min_version VARCHAR(32) DEFAULT NULL COMMENT '最低版本号',
  announcement VARCHAR(255) DEFAULT NULL COMMENT '客户端公告',
  sign_mode VARCHAR(16) NOT NULL DEFAULT 'dual' COMMENT '签名验证模式 dual=双模式兼容 compatible=兼容模式 forced=强制模式',
  kick_old_device TINYINT(1) NOT NULL DEFAULT 0 COMMENT '设备超限顶号',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_app_id (app_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 卡密类型映射表（固定配置）
CREATE TABLE IF NOT EXISTS card_type_configs (
  `type` VARCHAR(20) PRIMARY KEY COMMENT '类型标识',
  `name` VARCHAR(20) NOT NULL COMMENT '显示名称',
  valid_days INT UNSIGNED NOT NULL COMMENT '有效天数',
  sort_order TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '排序'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO card_type_configs (`type`, `name`, valid_days, sort_order) VALUES
  ('day',       '天卡',    1,    1),
  ('week',      '周卡',    7,    2),
  ('month',     '月卡',    30,   3),
  ('quarter',   '季卡',    90,   4),
  ('half_year', '半年卡',  180,  5),
  ('year',      '年卡',    365,  6),
  ('permanent', '永久卡',  3650, 7);

-- 卡密表
CREATE TABLE IF NOT EXISTS cards (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  card_code VARCHAR(32) NOT NULL UNIQUE COMMENT '卡密',
  card_type VARCHAR(20) NOT NULL COMMENT '卡类型 day/week/month/quarter/half_year/year/permanent',
  valid_days INT UNSIGNED NOT NULL COMMENT '有效天数（冗余，查类型配置可得）',
  activation_scope ENUM('single','multi') NOT NULL DEFAULT 'single' COMMENT '激活范围 single=单应用 multi=多应用',
  app_id INT UNSIGNED DEFAULT NULL COMMENT '绑定应用ID（单应用模式时使用）',
  status ENUM('unused','active','disabled','expired','merged') NOT NULL DEFAULT 'unused' COMMENT '状态',
  device_limit INT UNSIGNED NOT NULL DEFAULT 1 COMMENT '每应用设备限制',
  batch_no VARCHAR(64) DEFAULT NULL COMMENT '批次号',
  remark VARCHAR(255) DEFAULT NULL COMMENT '备注',
  activated_at DATETIME DEFAULT NULL COMMENT '首次激活时间（全部激活才填）',
  expires_at DATETIME DEFAULT NULL COMMENT '过期时间（从首次激活算）',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_card_code (card_code),
  INDEX idx_status (status),
  INDEX idx_card_type (card_type),
  INDEX idx_batch_no (batch_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 激活记录表
CREATE TABLE IF NOT EXISTS activations (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  card_id INT UNSIGNED DEFAULT NULL COMMENT '卡密ID（试用会话为NULL）',
  app_id INT UNSIGNED NOT NULL COMMENT '应用ID',
  device_limit INT UNSIGNED NOT NULL DEFAULT 1 COMMENT '该应用的设备限制数',
  status ENUM('active','unbound') NOT NULL DEFAULT 'active' COMMENT '状态',
  activated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '激活时间',
  expires_at DATETIME DEFAULT NULL COMMENT '到期时间',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_card_id (card_id),
  INDEX idx_app_id (app_id),
  INDEX idx_card_app (card_id, app_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 在线会话表
CREATE TABLE IF NOT EXISTS sessions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  activation_id INT UNSIGNED NOT NULL COMMENT '激活记录ID',
  device_id VARCHAR(64) NOT NULL COMMENT '设备ID',
  token VARCHAR(64) NOT NULL UNIQUE COMMENT '会话令牌',
  status ENUM('online','offline','kicked','disabled','expired') NOT NULL DEFAULT 'online' COMMENT '状态',
  heartbeat_at DATETIME DEFAULT NULL COMMENT '最后心跳时间',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_token (token),
  INDEX idx_activation_id (activation_id),
  INDEX idx_heartbeat_at (heartbeat_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
