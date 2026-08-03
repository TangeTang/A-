const dotenv = require('dotenv');

dotenv.config();

const nodeEnv = process.env.NODE_ENV || 'development';
const jwtSecret = process.env.JWT_SECRET || 'change-me';

if (jwtSecret === 'change-me') {
  const message = '检测到默认密钥（JWT_SECRET 仍为 change-me），请先在 .env 中设置随机密钥';
  if (nodeEnv === 'production') {
    throw new Error(`[启动失败] ${message}。注意：JWT_SECRET 同时派生 AppSecret 加密密钥，修改后已存应用密钥需重置`);
  }
  console.warn(`[警告] ${message}`);
}

module.exports = {
  port: Number(process.env.PORT || 3000),
  nodeEnv,
  jwtSecret,
  corsOrigins: (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  mysql: {
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE || 'card_platform'
  },
  redisUrl: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  heartbeatTtlSeconds: Number(process.env.HEARTBEAT_TTL_SECONDS || 300)
};
