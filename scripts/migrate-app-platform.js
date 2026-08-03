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
    "ALTER TABLE apps ADD COLUMN platform VARCHAR(50) DEFAULT NULL COMMENT '发布平台' AFTER name"
  ];

  for (const stmt of stmts) {
    try {
      await pool.execute(stmt);
      console.log('[OK]', stmt);
    } catch (err) {
      if (err.code === 'ER_DUP_FIELDNAME' || (err.message && err.message.includes('Duplicate column'))) {
        console.log('[SKIP] platform 列已存在');
      } else {
        console.log('[WARN]', err.message);
      }
    }
  }

  await pool.end();
  console.log('Done.');
}

main().catch((e) => { console.error('Migration failed:', e.message); process.exit(1); });
