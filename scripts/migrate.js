const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const mysql = require('mysql2/promise');

async function migrate() {
  const sql = fs.readFileSync(path.resolve(__dirname, '..', 'sql', 'init.sql'), 'utf-8');

  const connection = await mysql.createConnection({
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || 'root',
    multipleStatements: true
  });

  try {
    await connection.query(sql);
    console.log('数据库初始化完成');
  } finally {
    await connection.end();
  }
}

migrate().catch(err => {
  console.error('迁移失败:', err.message);
  process.exit(1);
});
