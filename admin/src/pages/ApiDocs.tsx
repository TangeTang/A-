import { Copy, Check } from 'lucide-react';
import { useState } from 'react';
import { usePageHeader } from '../components/page-header';
import { BASE_URL } from '../api';

function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          } catch { /* ignore */ }
        }}
        className="absolute right-2 top-2 flex items-center gap-1 rounded-md border border-gray-700 px-2 py-1 text-xs text-gray-400 hover:bg-gray-800 hover:text-gray-200"
      >
        {copied ? <Check size={12} className="text-green-400" /> : <Copy size={12} />}
        {copied ? '已复制' : '复制'}
      </button>
      <pre className="overflow-x-auto rounded-xl bg-gray-900 p-4 text-xs leading-relaxed text-gray-100">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="mb-3 text-base font-bold text-gray-900">{title}</h2>
      {children}
    </div>
  );
}

function Endpoint({ method, path, desc }: { method: string; path: string; desc: string }) {
  const methodColor =
    method === 'GET'
      ? 'bg-blue-100 text-blue-700'
      : method === 'POST'
        ? 'bg-green-100 text-green-700'
        : method === 'PUT'
          ? 'bg-amber-100 text-amber-700'
          : 'bg-red-100 text-red-700';
  return (
    <div className="flex items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
      <span className={`w-14 shrink-0 rounded-md px-2 py-0.5 text-center text-xs font-bold ${methodColor}`}>{method}</span>
      <code className="text-sm font-medium text-gray-900">{path}</code>
      <span className="ml-auto hidden text-xs text-gray-500 sm:block">{desc}</span>
    </div>
  );
}

const publicEndpoints = [
  { method: 'POST', path: '/api/activate', desc: '卡密激活（获取令牌）' },
  { method: 'POST', path: '/api/trial', desc: '试用激活（需应用开启试用）' },
  { method: 'POST', path: '/api/verify', desc: '令牌校验（可用 Authorization 头）' },
  { method: 'POST', path: '/api/heartbeat', desc: '心跳续期（在线状态）' },
  { method: 'POST', path: '/api/logout', desc: '退出登录（结束会话）' },
];

const adminEndpoints = [
  { method: 'POST', path: '/admin/auth/login', desc: '后台登录' },
  { method: 'GET', path: '/admin/auth/me', desc: '当前登录信息' },
  { method: 'POST', path: '/admin/auth/password', desc: '修改密码' },
  { method: 'GET', path: '/admin/stats', desc: '仪表盘统计' },
  { method: 'GET', path: '/admin/apps', desc: '应用列表' },
  { method: 'POST', path: '/admin/apps', desc: '创建应用' },
  { method: 'GET', path: '/admin/cards', desc: '卡密列表' },
  { method: 'POST', path: '/admin/cards', desc: '创建卡密' },
  { method: 'GET', path: '/admin/accounts', desc: '账号列表（1级）' },
  { method: 'GET', path: '/admin/point-logs', desc: '积分流水（1级）' },
  { method: 'GET', path: '/admin/logs/operations', desc: '操作日志（1-2级）' },
  { method: 'GET', path: '/admin/logs/logins', desc: '登录日志（1-2级）' },
];

const configEndpoints = [
  { method: 'POST', path: '/config/save', desc: '保存云端配置（JSON）' },
  { method: 'GET', path: '/config/get', desc: '读取云端配置' },
  { method: 'GET', path: '/config/list/:userId/:projectName', desc: '列出项目下的配置索引' },
];

const errorCodes = [
  ['AUTH_INVALID', 401, '用户名或密码错误'],
  ['ACCOUNT_DISABLED', 403, '账号已禁用 / 账号不存在'],
  ['LEVEL_FORBIDDEN', 403, '账号等级无权限'],
  ['INSUFFICIENT_POINTS', 400, '积分不足'],
  ['POINTS_PRICE_NOT_SET', 400, '应用未设置该卡型积分价'],
  ['APP_NOT_FOUND', 404, '应用不存在'],
  ['APP_DISABLED', 403, '应用已禁用'],
  ['APP_SECRET_MISMATCH', 401, '应用密钥错误'],
  ['SIGN_EXPIRED', 401, '请求已过期（时间戳超出 5 分钟窗口）'],
  ['SIGN_INVALID', 401, '签名错误 / 应用未启用签名鉴权'],
  ['SIGN_REPLAY', 401, '请求重复提交（nonce 已被使用）'],
  ['FN_NOT_FOUND', 404, '云函数不存在'],
  ['FN_DISABLED', 403, '云函数已禁用'],
  ['FN_TIMEOUT', 200, '云函数执行超时'],
  ['FN_ERROR', 200, '云函数执行出错'],
  ['CARD_NOT_FOUND', 404, '卡密不存在'],
  ['CARD_DISABLED', 403, '卡密已禁用'],
  ['CARD_EXPIRED', 403, '卡密已过期'],
  ['SCOPE_LIMITED', 403, '单应用卡密绑定限制'],
  ['DEVICE_LIMIT_REACHED', 403, '设备数已达上限'],
  ['APP_NOT_AVAILABLE', 403, '应用不在可用日期范围'],
  ['ONLINE_LIMIT_REACHED', 403, '应用在线用户数已达上限'],
  ['VERSION_TOO_LOW', 403, '客户端版本过低'],
  ['TRIAL_NOT_ENABLED', 403, '应用未开启试用'],
];

export default function ApiDocs() {
  usePageHeader({
    title: 'API文档',
    subtitle: '客户端与后台服务对接接口说明',
  });

  return (
    <div className="space-y-8 pb-16">
      {/* 鉴权说明 */}
      <Section title="1. 客户端鉴权说明">
        <div className="space-y-3 text-sm leading-relaxed text-gray-700">
          <p>
            客户端接入使用 <strong>AppID + AppSecret</strong>（在「应用管理」创建应用时生成，可重置）。
            激活与试用接口支持两种鉴权方式：
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <p className="mb-1 text-xs font-bold text-emerald-600">签名鉴权（推荐，新客户端）</p>
              <p className="text-sm text-gray-800">
                请求携带 <code className="rounded bg-emerald-100 px-1">timestamp</code> +{' '}
                <code className="rounded bg-emerald-100 px-1">nonce</code> +{' '}
                <code className="rounded bg-emerald-100 px-1">sign</code>（HMAC-SHA256），
                防篡改、防重放、防过期。
              </p>
              <p className="mt-2 text-xs text-gray-500">
                sign = HMAC-SHA256(appSecret, appId + timestamp + nonce + 附加参数)
              </p>
            </div>
            <div className="rounded-xl border border-gray-200 p-4">
              <p className="mb-1 text-xs font-bold text-gray-500">明文密钥（兼容，旧客户端）</p>
              <p className="text-sm text-gray-800">
                直接携带 <code className="rounded bg-gray-100 px-1">appSecret</code> 明文，便于老版本平滑过渡。
              </p>
              <p className="mt-2 text-xs text-gray-500">建议尽快迁移到签名方式</p>
            </div>
          </div>
          <div className="rounded-xl border border-gray-200 p-4">
            <p className="mb-1 text-xs font-medium text-gray-400">签名验证模式（应用管理中设置）</p>
            <ul className="list-disc space-y-0.5 pl-4 text-sm text-gray-800">
              <li><strong>双模式兼容 dual</strong>（默认，推荐）：自动识别，签名或明文均可</li>
              <li><strong>兼容模式 compatible</strong>：签名与明文两种方式都接受</li>
              <li><strong>强制签名 forced</strong>：只接受签名方式，明文密钥请求返回 <code className="rounded bg-gray-100 px-1">SIGN_INVALID</code></li>
            </ul>
            <p className="mt-1.5 text-xs text-gray-500">云函数调用接口同样受该模式约束。</p>
          </div>
          <div className="rounded-xl border border-gray-200 p-4">
            <p className="mb-2 text-xs font-medium text-gray-400">签名生成步骤（激活 / 试用请求）</p>
            <ol className="list-decimal space-y-1 pl-4 text-sm text-gray-800">
              <li>取当前 Unix 秒级时间戳 <code className="rounded bg-gray-100 px-1">timestamp</code></li>
              <li>生成一次性随机串 <code className="rounded bg-gray-100 px-1">nonce</code>（8-64 位，每次请求必须不同）</li>
              <li>拼接待签名串：激活为 <code className="rounded bg-gray-100 px-1">appId + timestamp + nonce + cardCode</code>；试用为 <code className="rounded bg-gray-100 px-1">appId + timestamp + nonce</code></li>
              <li>以 AppSecret 为密钥计算 HMAC-SHA256，输出 64 位小写 hex 作为 <code className="rounded bg-gray-100 px-1">sign</code></li>
            </ol>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-gray-200 p-4">
              <p className="mb-1 text-xs font-medium text-gray-400">字段</p>
              <p className="text-sm text-gray-800">appId：32 位应用标识</p>
              <p className="text-sm text-gray-800">appSecret：32 位应用密钥</p>
              <p className="text-sm text-gray-800">cardCode：8 位卡密编号</p>
              <p className="text-sm text-gray-800">deviceId：设备唯一标识</p>
            </div>
            <div className="rounded-xl border border-gray-200 p-4">
              <p className="mb-1 text-xs font-medium text-gray-400">激活成功后</p>
              <p className="text-sm text-gray-800">返回 token（64 位十六进制）作为会话令牌</p>
              <p className="text-sm text-gray-800">后续校验/心跳/退出均使用该 token</p>
              <p className="text-sm text-gray-800">token 可通过请求头 <code className="rounded bg-gray-100 px-1">Authorization: Bearer &lt;token&gt;</code> 或表单字段 token 传递</p>
            </div>
          </div>
        </div>
      </Section>

      {/* 公共接口 */}
      <Section title="2. 客户端接口（/api）">
        <div className="space-y-2">
          {publicEndpoints.map((ep) => (
            <Endpoint key={ep.path} {...ep} />
          ))}
        </div>

        <h3 className="mb-2 mt-5 text-sm font-semibold text-gray-800">2.1 激活卡密 POST /api/activate</h3>
        <CodeBlock code={`POST ${BASE_URL}/api/activate
Content-Type: application/json

// 方式一：签名鉴权（推荐）
{
  "appId": "XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
  "cardCode": "A1B2C3D4",
  "deviceId": "DEVICE-001",
  "version": "1.0.0",
  "timestamp": "1754000000",
  "nonce": "f3a1b2c4d5e6f7a8",
  "sign": "<64位小写hex>"
}

// 方式二：明文密钥（旧客户端兼容）
{
  "appId": "XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
  "appSecret": "XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
  "cardCode": "A1B2C3D4",
  "deviceId": "DEVICE-001",
  "version": "1.0.0"
}

// 成功 201
{
  "token": "7c98bd7d7d51a3f665cd...",
  "expiresAt": "2026-08-30T10:01:38.000Z",
  "announcement": null
}

// 失败示例 401
{ "code": "SIGN_INVALID", "message": "签名错误，请检查应用密钥与签名参数" }`} />

        <h3 className="mb-2 mt-5 text-sm font-semibold text-gray-800">2.2 校验令牌 POST /api/verify</h3>
        <CodeBlock code={`POST ${BASE_URL}/api/verify
Authorization: Bearer <token>
// 或 body: { "token": "<token>" }

// 成功
{
  "valid": true,
  "sessionId": 1,
  "activationId": 1,
  "cardId": 1,
  "appId": 18,
  "deviceId": "DEVICE-001",
  "expiresAt": "2026-08-30T10:01:38.000Z"
}

// 失效
{ "valid": false, "reason": "会话已过期" }`} />

        <h3 className="mb-2 mt-5 text-sm font-semibold text-gray-800">2.3 心跳续期 POST /api/heartbeat</h3>
        <CodeBlock code={`POST ${BASE_URL}/api/heartbeat
Authorization: Bearer <token>

// 成功
{ "success": true, "announcement": null }`} />

        <h3 className="mb-2 mt-5 text-sm font-semibold text-gray-800">2.4 试用激活 POST /api/trial</h3>
        <CodeBlock code={`POST ${BASE_URL}/api/trial
Content-Type: application/json

// 签名鉴权（签名串 = appId + timestamp + nonce，无附加参数）
{
  "appId": "XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
  "deviceId": "DEVICE-001",
  "timestamp": "1754000000",
  "nonce": "a1b2c3d4e5f6a7b8",
  "sign": "<64位小写hex>"
}

// 成功 201
{
  "token": "...",
  "expiresAt": "...",
  "trial": true,
  "announcement": null
}`} />

        <h3 className="mb-2 mt-5 text-sm font-semibold text-gray-800">2.5 调用云函数 POST /api/cloud-function/execute</h3>
        <p className="mb-2 text-xs leading-relaxed text-gray-500">
          云函数由平台主在后台创建并绑定应用，客户端使用绑定应用的 AppID/AppSecret 签名调用。
          签名串与其他接口不同：<code className="rounded bg-gray-100 px-1">extra = "cf:" + fnKey + ":" + sha256(JSON.stringify(args))</code>，
          即 <code className="rounded bg-gray-100 px-1">sign = HMAC-SHA256(appSecret, appId + timestamp + nonce + extra)</code>，参数被签名保护。
        </p>
        <CodeBlock code={`POST ${BASE_URL}/api/cloud-function/execute
Content-Type: application/json

// 签名方式（推荐）
{
  "appId": "XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
  "fnKey": "1e2190a3e8c83a30",
  "args": { "a": 3, "b": 4 },
  "timestamp": "1754000000",
  "nonce": "b2c3d4e5f6a7b8c9",
  "sign": "<64位小写hex>"
}

// 明文密钥（旧客户端兼容）
{
  "appId": "XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
  "appSecret": "XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
  "fnKey": "1e2190a3e8c83a30",
  "args": { "a": 3, "b": 4 }
}

// 成功（HTTP 200）
{ "code": 0, "data": { "sum": 7 } }

// 执行超时（HTTP 200，code 非 0）
{ "code": "FN_TIMEOUT", "message": "函数执行超时（5000ms）" }

// 执行出错（HTTP 200，code 非 0）
{ "code": "FN_ERROR", "message": "自定义错误" }`} />

        <h3 className="mb-2 mt-5 text-sm font-semibold text-gray-800">2.6 云函数代码能力（ctx）</h3>
        <p className="mb-2 text-xs leading-relaxed text-gray-500">
          云函数以 <code className="rounded bg-gray-100 px-1">module.exports = async (ctx) =&gt; {"{...}"}</code> 导出，
          在独立沙箱中执行（线程隔离 + 上下文隔离），支持以下能力：
        </p>
        <CodeBlock code={`// ctx 可用能力
ctx.input          // 调用方传入的参数（args）
ctx.app            // { appId, appName } 当前调用应用
ctx.fn             // { fnKey, name } 当前函数

// 只读数据查询（无法修改数据）
await ctx.query.card('A1B2C3D4')
  // => { code, cardType, status, activatedAt, expiresAt, deviceLimit, activationScope, appId, appName }
await ctx.query.app('XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX')
  // => { appId, name, platform, status, remark, minVersion, announcement }

// 出站网络请求（仅 http/https）
await ctx.http.get('https://example.com/api')
  // => { status, headers, text, json }
await ctx.http.post('https://example.com/api', { hello: 'world' })

// 日志输出（后台暂不展示）
ctx.log('任意信息')

// 返回结果（JSON 可序列化）
return { ok: true };`} />
      </Section>

      {/* 云端配置接口 */}
      <Section title="3. 云端配置接口（/config）">
        <p className="mb-3 text-sm leading-relaxed text-gray-500">
          「云配置」用于按键精灵等客户端按 <strong>userId + projectName + configIndex + passcode</strong> 存取 JSON 配置，
          无需 AppID/AppSecret 与签名，口令码以 SHA-256 加盐哈希存储。
          四个字段均只允许字母、数字、下划线、中划线（<code className="rounded bg-gray-100 px-1.5 py-0.5 text-xs">[a-zA-Z0-9_-]</code>）。
          配置以文件形式存储于服务器 <code className="rounded bg-gray-100 px-1.5 py-0.5 text-xs">data/user-config</code> 目录。
          错误响应统一格式：<code className="rounded bg-gray-100 px-1.5 py-0.5 text-xs">{'{ "ok": false, "message": "中文描述" }'}</code>。
        </p>
        <div className="space-y-2">
          {configEndpoints.map((ep) => (
            <Endpoint key={ep.path} {...ep} />
          ))}
        </div>

        <h3 className="mb-2 mt-5 text-sm font-semibold text-gray-800">3.1 保存配置 POST /config/save</h3>
        <CodeBlock code={`POST ${BASE_URL}/config/save
Content-Type: application/json

// config 为任意 JSON（对象/数组/字符串），随口令码加密存储
{
  "userId": "user_001",
  "projectName": "my_project",
  "configIndex": "setting_1",
  "passcode": "my_pass",
  "config": { "delay": 1000, "loop": 10, "enabled": true }
}

// 成功
{ "ok": true, "message": "保存成功",
  "userId": "user_001", "projectName": "my_project", "configIndex": "setting_1" }

// 失败（字段非法）400
{ "ok": false, "message": "userId 只能包含字母、数字、下划线、中划线" }`} />

        <h3 className="mb-2 mt-5 text-sm font-semibold text-gray-800">3.2 读取配置 GET /config/get</h3>
        <CodeBlock code={`GET ${BASE_URL}/config/get?userId=user_001&projectName=my_project&configIndex=setting_1&passcode=my_pass

// 成功
{ "ok": true, "data": {
  "userId": "user_001",
  "projectName": "my_project",
  "configIndex": "setting_1",
  "config": { "delay": 1000, "loop": 10, "enabled": true },
  "updatedAt": "2026-08-01T10:00:00.000Z",
  "legacy": false
} }

// 口令错误 403
{ "ok": false, "message": "口令码错误" }

// 不存在 404
{ "ok": false, "message": "配置不存在" }`} />

        <h3 className="mb-2 mt-5 text-sm font-semibold text-gray-800">3.3 列出配置索引 GET /config/list/:userId/:projectName</h3>
        <CodeBlock code={`GET ${BASE_URL}/config/list/user_001/my_project

// 成功
{ "ok": true, "userId": "user_001", "projectName": "my_project",
  "configIndexes": ["setting_1", "setting_2", "setting_3"] }`} />
      </Section>

      {/* 后台接口 */}
      <Section title="4. 管理后台接口（/admin）">
        <p className="mb-3 text-sm text-gray-500">
          后台接口统一使用 <code className="rounded bg-gray-100 px-1.5 py-0.5 text-xs">Authorization: Bearer &lt;JWT&gt;</code> 鉴权（登录接口除外）。
          账号分三级：1 平台主（全部权限）、2 管理员（应用/卡密/日志）、3 代理（按积分开卡，仅看自己的卡）。
        </p>
        <div className="space-y-2">
          {adminEndpoints.map((ep) => (
            <Endpoint key={ep.path} {...ep} />
          ))}
        </div>
        <h3 className="mb-2 mt-5 text-sm font-semibold text-gray-800">3.1 后台登录 POST /admin/auth/login</h3>
        <CodeBlock code={`POST ${BASE_URL}/admin/auth/login
Content-Type: application/json

{ "username": "admin", "password": "admin123" }

// 成功
{
  "token": "eyJhbGciOiJIUzI1NiIs...",
  "admin": {
    "id": 1,
    "username": "admin",
    "level": 1,
    "points": 0,
    "status": 1,
    "mustChangePassword": 1,
    "lastLoginAt": "2026-07-31T10:00:00.000Z"
  }
}`} />
      </Section>

      {/* 错误码 */}
      <Section title="5. 错误码说明">
        <p className="mb-3 text-sm text-gray-500">
          错误响应统一格式：<code className="rounded bg-gray-100 px-1.5 py-0.5 text-xs">{'{ "code": "XXX", "message": "中文描述" }'}</code>
        </p>
        <div className="overflow-x-auto rounded-xl border border-gray-200">
          <table className="w-full min-w-max text-left text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50">
                <th className="px-4 py-3 font-medium text-gray-500">错误码</th>
                <th className="px-4 py-3 font-medium text-gray-500">HTTP状态</th>
                <th className="px-4 py-3 font-medium text-gray-500">含义</th>
              </tr>
            </thead>
            <tbody>
              {errorCodes.map(([code, status, desc]) => (
                <tr key={code} className="border-b border-gray-100">
                  <td className="px-4 py-2.5">
                    <code className="rounded bg-gray-100 px-1.5 py-0.5 text-xs">{code}</code>
                  </td>
                  <td className="px-4 py-2.5 text-gray-600">{status}</td>
                  <td className="px-4 py-2.5 text-gray-700">{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
