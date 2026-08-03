const sessionModel = require('../models/session.model');
const env = require('../config/env');

let intervalId = null;

function startHeartbeatCleanup() {
  if (intervalId) return;

  const ttl = env.heartbeatTtlSeconds;
  const intervalMs = 150 * 1000;

  intervalId = setInterval(async () => {
    try {
      const affected = await sessionModel.expireStaleSessions(ttl);
      if (affected > 0) {
        console.log(`心跳清理: ${affected} 个超时会话已标记为离线`);
      }
    } catch (err) {
      console.error('心跳清理失败:', err.message);
    }
  }, intervalMs);

  console.log(`心跳清理已启动 (TTL=${ttl}s, 间隔=${intervalMs / 1000}s)`);
}

function stopHeartbeatCleanup() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
}

module.exports = { startHeartbeatCleanup, stopHeartbeatCleanup };
