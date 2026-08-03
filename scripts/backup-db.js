'use strict';

/**
 * 数据库备份脚本：mysqldump 导出到 backups/ 目录
 * 用法：npm run backup  （依赖 mysqldump 命令，连接参数取自 .env）
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const {
  MYSQL_HOST = '127.0.0.1',
  MYSQL_PORT = '3306',
  MYSQL_USER = 'root',
  MYSQL_PASSWORD = '',
  MYSQL_DATABASE = 'card_platform',
} = process.env;

const backupDir = path.resolve(__dirname, '..', 'backups');
fs.mkdirSync(backupDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '_');
const outFile = path.join(backupDir, `${MYSQL_DATABASE}_${stamp}.sql`);

const args = ['-h', MYSQL_HOST, '-P', String(MYSQL_PORT), '-u', MYSQL_USER];
if (MYSQL_PASSWORD) args.push(`-p${MYSQL_PASSWORD}`);
args.push('--single-transaction', '--routines', MYSQL_DATABASE);

console.log(`备份 ${MYSQL_DATABASE} → ${outFile}`);
const dump = spawn('mysqldump', args, {
  stdio: ['ignore', fs.openSync(outFile, 'w'), 'pipe'],
});

dump.stderr.on('data', (d) => process.stderr.write(d));
dump.on('error', (err) => {
  console.error('启动 mysqldump 失败（未安装或不在 PATH）:', err.message);
  process.exit(1);
});
dump.on('close', (code) => {
  if (code === 0) {
    const size = fs.statSync(outFile).size;
    console.log(`备份完成：${outFile}（${(size / 1024).toFixed(1)} KB）`);
  } else {
    console.error(`mysqldump 退出码 ${code}`);
    process.exit(code);
  }
});
