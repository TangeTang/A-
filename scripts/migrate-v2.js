const mysql = require('mysql2/promise');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

async function migrate() {
  const connection = await mysql.createConnection({
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || 'root',
    database: process.env.MYSQL_DATABASE || 'card_platform'
  });

  try {
    await connection.query(
      "ALTER TABLE card_sessions MODIFY COLUMN status ENUM('online','offline','invalid','kicked','disabled') NOT NULL DEFAULT 'online'"
    );
    console.log('card_sessions.status ENUM 已扩展');
  } finally {
    await connection.end();
  }
}

migrate().catch(err => {
  console.error('迁移失败:', err.message);
  process.exit(1);
});
