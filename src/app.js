const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const pinoHttp = require('pino-http');
const env = require('./config/env');
const adminRoutes = require('./routes/admin.routes');
const adminAuthRoutes = require('./routes/admin-auth.routes');
const authRoutes = require('./routes/auth.routes');
const userConfigRoutes = require('./routes/user-config.routes');
const { errorMiddleware } = require('./middlewares/error.middleware');

const app = express();

app.use(helmet());

// 日志脱敏：Authorization/Cookie 头与 URL 中的令牌类凭证不落日志
function maskSensitiveUrl(url) {
  const [path, query = ''] = String(url).split('?');
  const segs = path.split('/');
  if (segs[1] === 'api') {
    if (['verify', 'heartbeat', 'logout'].includes(segs[2]) && segs.length === 4) {
      segs[3] = '[REDACTED]'; // 会话 token
    } else if (segs[2] === 'activate' && segs.length === 8) {
      segs[4] = '[REDACTED]'; // appSecret 明文（未签名模式）
    }
  }
  const maskedPath = segs.join('/');
  const maskedQuery = query.replace(/(passcode|appSecret|secret|sign)=[^&]*/gi, '$1=[REDACTED]');
  return maskedQuery ? `${maskedPath}?${maskedQuery}` : maskedPath;
}

app.use(
  pinoHttp({
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-api-key"]'],
      censor: '[REDACTED]',
    },
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: maskSensitiveUrl(req.url),
          headers: req.headers,
          remoteAddress: req.socket && req.socket.remoteAddress,
          remotePort: req.socket && req.socket.remotePort,
        };
      },
    },
  })
);
// CORS：配置了 CORS_ORIGINS 白名单则仅放行白名单；留空则默认拒绝跨域（同源请求不受影响）
app.use(cors(env.corsOrigins.length > 0 ? { origin: env.corsOrigins } : { origin: false }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
// 兼容无 body / 非标准 Content-Type 的请求（按键精灵等客户端可能不按 JSON 发送）
// GET 请求时把 URL query 参数合并进 req.body，方便按键精灵用 HttpGet 传参
// 同时把 URL path 参数（/api/activate/:appId/:secret/...）合并进 req.body
app.use((req, res, next) => {
  if (!req.body) req.body = {};
  if (req.method === 'GET') {
    if (Object.keys(req.query || {}).length) {
      req.body = { ...req.body, ...req.query };
    }
    if (Object.keys(req.params || {}).length) {
      req.body = { ...req.body, ...req.params };
    }
  }
  // 兼容按键精灵/易语言等客户端默认按表单编码发送 JSON 的场景：
  // express.urlencoded 会把整段 JSON 字符串解析成单个键的对象（{"…json…": ""}），
  // 这里还原为 JSON 对象，避免 appId/userId 等字段取不到。
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    const keys = Object.keys(req.body);
    if (keys.length === 1) {
      const firstKey = String(keys[0]).trim();
      if (firstKey.startsWith('{') || firstKey.startsWith('[')) {
        try {
          req.body = JSON.parse(firstKey);
        } catch (error) {
          // 解析失败则保持原对象
        }
      }
    }
  }
  next();
});

app.get('/health', (req, res) => res.json({ status: 'ok' }));
app.use('/admin/auth', adminAuthRoutes);
app.use('/admin', adminRoutes);
app.use('/api', authRoutes);
// 按键精灵用户配置存取（原 user-config-service，保持 /config/* 路径不变）
app.use('/config', userConfigRoutes);

app.use(errorMiddleware);

module.exports = app;
