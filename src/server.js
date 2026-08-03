const app = require('./app');
const env = require('./config/env');
const { redis } = require('./config/redis');
const { pool } = require('./config/mysql');
const { startHeartbeatCleanup } = require('./services/heartbeat-cleanup');

async function bootstrap() {
  await pool.query('SELECT 1');
  redis.connect().catch(err => {
    console.warn('Redis 未连接，部分缓存功能不可用:', err.message);
  });

  startHeartbeatCleanup();

  app.listen(env.port, () => {
    console.log(`Server listening on port ${env.port}`);
  });
}

bootstrap().catch((error) => {
  console.error('Bootstrap failed:', error);
  process.exit(1);
});
