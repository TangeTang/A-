'use strict';

/**
 * 一键初始化数据库（新机器部署用）
 * 按顺序执行建库建表 + 所有幂等增量迁移。
 *
 * 注意：migrate-app-platform.js / migrate-app-fields.js / migrate-v2.js
 * 属于历史增量（init.sql 已包含其内容 / 引用旧表名），新库部署无需执行。
 */
const { execSync } = require('child_process');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const steps = [
  'migrate.js',              // init.sql：建库 + 5 张基础表 + 卡型配置
  'migrate-auth-system.js',  // 账号/日志/积分表 + 积分价字段 + 默认超管
  'migrate-sign-auth.js',    // apps.app_secret_enc（签名鉴权）
  'migrate-decimal-points.js', // 积分改为 DECIMAL 支持小数
  'migrate-cloud-functions.js', // 云函数表 + 执行日志表
  'migrate-device-limit.js', // 开数支持大数值：device_limit TINYINT → INT
  'seed-cloud-functions.js', // 示例云函数（表为空时插入，绑定第一个应用）
];

(async () => {
  for (const s of steps) {
    console.log(`\n=====> 执行 ${s}`);
    execSync(`node "${path.join(__dirname, s)}"`, { stdio: 'inherit', cwd: path.resolve(__dirname, '..') });
  }
  console.log('\n数据库初始化全部完成 ✅');
})().catch((e) => {
  console.error('初始化失败:', e.message);
  process.exit(1);
});
