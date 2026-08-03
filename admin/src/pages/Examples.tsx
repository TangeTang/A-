import { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { usePageHeader } from '../components/page-header';

const TABS = [
  { key: 'js', label: 'JavaScript' },
  { key: 'python', label: 'Python' },
  { key: 'epl', label: '易语言' },
  { key: 'anjian', label: '按键精灵安卓版' },
] as const;

type TabKey = (typeof TABS)[number]['key'];

const SNIPPETS: Record<TabKey, string> = {
  js: `// ============ JavaScript 对接示例（Node.js 环境） ============
// 需要 Node 18+（内置 fetch）与内置 crypto 模块

const crypto = require('crypto');

const BASE_URL = 'http://你的服务器地址:3000';

// 应用的 AppID / AppSecret（在后台「应用管理」获取，可重置）
const APP_ID = 'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX';
const APP_SECRET = 'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX';
// 卡密编号（用户购买后获得；留空 '' 表示走免费试用）
const CARD_CODE = 'A1B2C3D4';
// 设备唯一标识（建议使用机器码/序列号）
const DEVICE_ID = 'DEVICE-001';

// 生成签名参数（HMAC-SHA256，防篡改/防重放）
// extra：激活接口传 cardCode，试用接口传空字符串
function signParams(extra = '') {
  const timestamp = String(Math.floor(Date.now() / 1000)); // 当前 Unix 秒级时间戳
  const nonce = crypto.randomBytes(8).toString('hex');     // 每次请求唯一的随机串
  // 签名串 = appId + timestamp + nonce + extra
  const sign = crypto.createHmac('sha256', APP_SECRET)
    .update(APP_ID + timestamp + nonce + extra)
    .digest('hex');
  return { timestamp, nonce, sign };
}

async function activate() {
  const res = await fetch(BASE_URL + '/api/activate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      appId: APP_ID,
      ...signParams(CARD_CODE),   // 签名参数（时间戳/随机串/签名）
      cardCode: CARD_CODE,
      deviceId: DEVICE_ID,
      version: '1.0.0',
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error('[' + data.code + '] ' + data.message);
  }
  console.log('激活成功，令牌：', data.token);
  console.log('到期时间：', data.expiresAt);
  // 将 token 保存到本地，后续校验/心跳使用
  saveToken(data.token);
  return data;
}

async function trial() {
  const res = await fetch(BASE_URL + '/api/trial', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      appId: APP_ID,
      ...signParams(),            // 试用接口无附加参数
      deviceId: DEVICE_ID,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error('[' + data.code + '] ' + data.message);
  console.log('试用成功，到期时间：', data.expiresAt);
  return data;
}

async function verify(token) {
  const res = await fetch(BASE_URL + '/api/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
  });
  const data = await res.json();
  if (!data.valid) {
    console.log('校验失败：', data.reason);
    // 提示用户重新激活
  } else {
    console.log('校验通过，到期时间：', data.expiresAt);
  }
  return data;
}

async function heartbeat(token) {
  try {
    const res = await fetch(BASE_URL + '/api/heartbeat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error('[' + data.code + '] ' + data.message);
    }
    console.log('心跳成功');
  } catch (err) {
    console.log('心跳失败：', err.message);
  }
}

// ============ 启动流程（重要）：有卡号 → 激活；卡号为空 → 免费试用 ============
// 正式版：CARD_CODE 填用户购买的卡密。服务端幂等：同一设备重复激活同一张卡会直接返回原令牌（不会报设备上限/堆积会话）。
// 换卡续费：把上方 CARD_CODE 改成新卡号并重启脚本，系统自动把原卡剩余时长并入新卡，
// 原卡立即作废（只有新卡有效），到期时间 = 原卡剩余天数 + 新卡天数，返回的是新卡的令牌。
// 试用版：CARD_CODE 留空（''）即走 /api/trial 免费试用。试用按设备计：
// 每个设备在该应用的累计试用时间 = 后台配置的试用时长，用完后该设备无法再次试用该应用，需购买卡密激活。
async function main() {
  let data;
  if (CARD_CODE) {
    data = await activate();            // 有卡密 → 正常激活（换卡即叠加生效）
  } else {
    data = await trial();               // 卡密为空 → 走免费试用（每个设备仅一次）
  }
  const token = data.token;             // 使用返回的令牌
  verify(token);                        // 启动校验一次
  // 运行期间每 10 分钟心跳一次
  setInterval(() => heartbeat(token), 10 * 60 * 1000);
}
main();

// ============ 调用云函数 ============
const FN_KEY = 'b2c3d4e5f6a7b8c9'; // 内置示例「两数相加」（args:{a,b} 求和）；需在后台「云函数」把函数绑定到你的应用

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

async function callCloudFunction(args) {
  // 云函数签名串 = appId + timestamp + nonce + 'cf:' + fnKey + ':' + sha256(JSON.stringify(args))
  const argsJson = JSON.stringify(args);
  const extra = 'cf:' + FN_KEY + ':' + sha256(argsJson);
  const res = await fetch(BASE_URL + '/api/cloud-function/execute', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      appId: APP_ID,
      ...signParams(extra),
      fnKey: FN_KEY,
      args,
    }),
  });
  const data = await res.json();
  if (data.code !== 0) {
    throw new Error('[' + data.code + '] ' + (data.message || '执行失败'));
  }
  console.log('云函数返回：', data.data);
  return data.data;
}

// ============ 云端配置（按键精灵配置中心） ============
// 无需 AppID/AppSecret 与签名，使用 userId + projectName + configIndex + passcode 存取
// 四个字段仅允许字母、数字、下划线、中划线；config 为任意 JSON
const CFG_BASE = BASE_URL + '/config';
const CFG = {
  userId: 'user_001',
  projectName: 'my_project',
  configIndex: 'setting_1',
  passcode: 'my_pass',
};

// 保存配置
async function saveConfig(config) {
  const res = await fetch(CFG_BASE + '/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...CFG, config }),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(data.message);
  console.log('配置已保存：', data);
  return data;
}

// 读取配置
async function getConfig() {
  const res = await fetch(CFG_BASE + '/get?' + new URLSearchParams(CFG));
  const data = await res.json();
  if (!data.ok) throw new Error(data.message);
  console.log('读取到配置：', data.data.config, '更新时间：', data.data.updatedAt);
  return data.data;
}

// 列出某项目下的全部配置索引
async function listConfigs() {
  const res = await fetch(CFG_BASE + '/list/' + CFG.userId + '/' + CFG.projectName);
  const data = await res.json();
  if (!data.ok) throw new Error(data.message);
  console.log('配置索引列表：', data.configIndexes);
  return data.configIndexes;
}
`,

  python: `# ============ Python 对接示例 ============
# 依赖：pip install requests

import json
import requests
import time
import secrets
import hashlib
import hmac

BASE_URL = 'http://你的服务器地址:3000'

# 应用的 AppID / AppSecret（在后台「应用管理」获取，可重置）
APP_ID = 'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX'
APP_SECRET = 'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX'
CARD_CODE = 'A1B2C3D4'       # 用户购买的卡密编号（留空 '' 表示走免费试用）
DEVICE_ID = 'DEVICE-001'     # 设备唯一标识


def sign_params(extra=''):
    """生成签名参数（HMAC-SHA256，防篡改/防重放）。
    extra：激活接口传 cardCode，试用接口传空字符串。
    """
    timestamp = str(int(time.time()))          # 当前 Unix 秒级时间戳
    nonce = secrets.token_hex(8)               # 每次请求唯一的随机串
    raw = APP_ID + timestamp + nonce + extra   # 签名串 = appId + timestamp + nonce + extra
    sign = hmac.new(APP_SECRET.encode(), raw.encode(), hashlib.sha256).hexdigest()
    return {'timestamp': timestamp, 'nonce': nonce, 'sign': sign}


def activate():
    """激活卡密，返回 token"""
    resp = requests.post(f'{BASE_URL}/api/activate', json={
        'appId': APP_ID,
        **sign_params(CARD_CODE),   # 签名参数
        'cardCode': CARD_CODE,
        'deviceId': DEVICE_ID,
        'version': '1.0.0',
    })
    data = resp.json()
    if resp.status_code != 201:
        raise Exception(f"[{data.get('code')}] {data.get('message')}")
    print('激活成功，令牌：', data['token'])
    print('到期时间：', data['expiresAt'])
    return data['token']


def trial():
    """试用激活（需应用开启试用），无附加签名参数"""
    resp = requests.post(f'{BASE_URL}/api/trial', json={
        'appId': APP_ID,
        **sign_params(),            # 试用接口无附加参数
        'deviceId': DEVICE_ID,
    })
    data = resp.json()
    if resp.status_code != 201:
        raise Exception(f"[{data.get('code')}] {data.get('message')}")
    print('试用成功，到期时间：', data['expiresAt'])
    return data['token']


def verify(token):
    """校验令牌是否有效"""
    resp = requests.post(f'{BASE_URL}/api/verify',
                         headers={'Authorization': f'Bearer {token}'})
    data = resp.json()
    if not data.get('valid'):
        print('校验失败：', data.get('reason'))
    else:
        print('校验通过，到期时间：', data.get('expiresAt'))
    return data


def heartbeat(token):
    """心跳续期"""
    resp = requests.post(f'{BASE_URL}/api/heartbeat',
                         headers={'Authorization': f'Bearer {token}'})
    if resp.status_code != 200:
        raise Exception(resp.json().get('message'))
    print('心跳成功')


def logout(token):
    """退出登录"""
    requests.post(f'{BASE_URL}/api/logout',
                  headers={'Authorization': f'Bearer {token}'})


# ============ 调用云函数 ============
FN_KEY = 'b2c3d4e5f6a7b8c9'  # 内置示例「两数相加」（args:{a,b} 求和）；需在后台「云函数」把函数绑定到你的应用


def call_cloud_function(args):
    """调用云端函数。参数会参与签名，防止被篡改。

    签名串 = appId + timestamp + nonce + 'cf:' + fnKey + ':' + sha256(JSON.stringify(args))
    """
    args_json = json.dumps(args, separators=(',', ':'))          # 紧凑 JSON，与 JS 端保持一致
    extra = 'cf:' + FN_KEY + ':' + hashlib.sha256(args_json.encode()).hexdigest()
    resp = requests.post(f'{BASE_URL}/api/cloud-function/execute', json={
        'appId': APP_ID,
        **sign_params(extra),   # 复用上面的签名函数，extra 非空
        'fnKey': FN_KEY,
        'args': args,
    })
    data = resp.json()
    if data.get('code') != 0:                                   # 执行超时/出错时 code 非 0
        raise Exception(f"[{data.get('code')}] {data.get('message')}")
    print('云函数返回：', data.get('data'))
    return data.get('data')


if __name__ == '__main__':
    # 有卡号 → 正常激活（服务端幂等：同卡同设备重复激活返回原令牌）
    # 换卡续费：改 CARD_CODE 为新卡号重启即自动叠加（原卡剩余并入新卡、原卡作废，到期 = 原卡剩余 + 新卡天数）
    # 卡号为空 → 走免费试用（/api/trial，每个设备仅一次；试用时间 = 后台配置的试用时长，用完后无法再次试用该应用）
    if CARD_CODE:
        token = activate()
    else:
        token = trial()
    # 启动校验一次
    verify(token)
    # 运行期间每 10 分钟心跳一次
    while True:
        time.sleep(600)
        try:
            heartbeat(token)
        except Exception as e:
            print('心跳失败：', e)
            break


# ============ 云端配置（按键精灵配置中心） ============
# 无需 AppID/AppSecret 与签名，使用 userId + projectName + configIndex + passcode 存取
# 四个字段仅允许字母、数字、下划线、中划线；config 为任意 JSON
CFG_BASE = BASE_URL + '/config'
CFG = {
    'userId': 'user_001',
    'projectName': 'my_project',
    'configIndex': 'setting_1',
    'passcode': 'my_pass',
}


def save_config(config):
    """保存配置，config 为任意 JSON 对象"""
    resp = requests.post(f'{CFG_BASE}/save', json={**CFG, 'config': config})
    data = resp.json()
    if not data.get('ok'):
        raise Exception(data.get('message'))
    print('配置已保存：', data)
    return data


def get_config():
    """读取配置"""
    resp = requests.get(f'{CFG_BASE}/get', params=CFG)
    data = resp.json()
    if not data.get('ok'):
        raise Exception(data.get('message'))
    print('读取到配置：', data['data']['config'], '更新时间：', data['data']['updatedAt'])
    return data['data']


def list_configs():
    """列出项目下全部配置索引"""
    resp = requests.get(f"{CFG_BASE}/list/{CFG['userId']}/{CFG['projectName']}")
    data = resp.json()
    if not data.get('ok'):
        raise Exception(data.get('message'))
    print('配置索引列表：', data.get('configIndexes'))
    return data.get('configIndexes')
`,

  epl: `'. ============ 易语言对接示例 ============
' 需配合 精易模块（网页_访问_对象）或自带 彗星HTTP模块
'
' 关于签名鉴权：平台支持两种鉴权方式。
' 1) 明文方式（本示例）：直接提交 appSecret，旧客户端兼容，仍可使用。
' 2) 签名方式（推荐）：请求携带 timestamp + nonce + sign，
'    其中 sign = HMAC_SHA256(appSecret, appId + timestamp + nonce + cardCode)。
'    易语言实现 HMAC-SHA256 需精易模块「取数据摘要」/ HMAC 相关命令，
'    或调用加密 DLL；如需完整签名源码请联系平台方获取。
' 3) 云函数明文/签名均可调用：明文方式要求应用为「双模式兼容/兼容模式」；
'    强制签名模式需实现 HMAC-SHA256（签名串 = appId+timestamp+nonce+"cf:"+fnKey+":"+sha256(argsJson)）。
' 注意：POST 提交 JSON 时，附加协议头需传 "Content-Type: application/json"，
'      否则服务端按表单编码解析会取不到字段（报 xxx 必须是非空字符串）。
.版本 2
.支持库 spec

.程序集 窗口程序集_启动窗口
.子程序 __启动窗口_创建完毕

' 常量配置
.局部变量 AppID, 文本型
.局部变量 AppSecret, 文本型
.局部变量 卡密, 文本型
.局部变量 设备号, 文本型
.局部变量 返回文本, 文本型
.局部变量 令牌, 文本型

AppID = "XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
AppSecret = "XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
卡密 = "A1B2C3D4"
设备号 = "DEVICE-001"

' 使用方式：每次启动直接执行下方"激活"得到令牌后使用（服务端幂等，重复激活返回原令牌）。
' 换卡续费：把上面 卡密 改成新卡号重开程序即可，系统自动把原卡剩余时长并入新卡，
' 原卡立即作废（只有新卡有效），到期 = 原卡剩余天数 + 新卡天数，无需手动操作后台。

' ---------- 0. 免费试用（卡密为空时；每个设备仅一次） ----------
' 无需填写卡密。试用时间 = 后台配置的试用时长，用完后该设备无法再次试用本应用，需购买卡密激活。
' 需应用开启「试用」并勾选「允许设备免费试用」；强制签名模式请改用签名方式（见顶部说明）
.局部变量 试用数据, 文本型
试用数据 = "{""appId"":""" + AppID + """,""appSecret"":""" + AppSecret + """,""deviceId"":""" + 设备号 + """,""version"":""1.0.0""}"
返回文本 = 网页_访问_对象 ("http://你的服务器地址:3000/api/trial", 1, 试用数据, , , , , , , , , , , , , )
Json对象.解析 (返回文本)
如果真 (Json对象.取属性对象 ("token").取数据文本 () ≠ "")
    令牌 = Json对象.取属性对象 ("token").取数据文本 ()
    调试输出 ("试用成功，到期时间：" + Json对象.取属性对象 ("expiresAt").取数据文本 ())
否则
    调试输出 ("试用失败：" + Json对象.取属性对象 ("message").取数据文本 ())
如果真结束

' ---------- 1. 激活卡密（明文方式） ----------
' 若已实现 HMAC-SHA256，请在提交数据中改为
' 同时提交 timestamp、nonce、sign，并去掉 appSecret 字段
.局部变量 提交数据, 文本型
.局部变量 Json对象, 类_json
提交数据 = "{""appId"":""" + AppID + """,""appSecret"":""" + AppSecret + """,""cardCode"":""" + 卡密 + """,""deviceId"":""" + 设备号 + """,""version"":""1.0.0""}"
返回文本 = 网页_访问_对象 ("http://你的服务器地址:3000/api/activate", 1, 提交数据, , , , , , , , , , , , , )
Json对象.解析 (返回文本)
如果真 (Json对象.取属性对象 ("token").取数据文本 () ≠ "")
    令牌 = Json对象.取属性对象 ("token").取数据文本 ()
    调试输出 ("激活成功，令牌：" + 令牌)
    调试输出 ("到期时间：" + Json对象.取属性对象 ("expiresAt").取数据文本 ())
否则
    调试输出 ("激活失败：" + Json对象.取属性对象 ("message").取数据文本 ())
如果真结束

' ---------- 2. 校验令牌（带 Authorization 请求头） ----------
.局部变量 请求头, 文本型
请求头 = "Authorization: Bearer " + 令牌
返回文本 = 网页_访问_对象 ("http://你的服务器地址:3000/api/verify", 1, , , , 请求头, , , , , , , , , , )
Json对象.解析 (返回文本)
如果真 (Json对象.取属性对象 ("valid").取逻辑值 ())
    调试输出 ("校验通过，到期时间：" + Json对象.取属性对象 ("expiresAt").取数据文本 ())
否则
    调试输出 ("校验失败：" + Json对象.取属性对象 ("reason").取数据文本 ())
如果真结束

' ---------- 3. 心跳续期 ----------
返回文本 = 网页_访问_对象 ("http://你的服务器地址:3000/api/heartbeat", 1, , , , 请求头, , , , , , , , , , )
调试输出 ("心跳返回：" + 返回文本)

' ---------- 4. 调用云函数（明文方式） ----------
' fnKey 在后台「云函数」创建后获得（16位十六进制）
' 明文方式要求应用为「双模式兼容/兼容模式」；若为「强制签名」模式则必须走签名方式（见顶部说明）
.局部变量 云函数键, 文本型
.局部变量 云函数参数, 文本型
云函数键 = "b2c3d4e5f6a7b8c9"
云函数参数 = "{""a"":3,""b"":4}"
提交数据 = "{""appId"":""" + AppID + """,""appSecret"":""" + AppSecret + """,""fnKey"":""" + 云函数键 + """,""args"":" + 云函数参数 + "}"
返回文本 = 网页_访问_对象 ("http://你的服务器地址:3000/api/cloud-function/execute", 1, 提交数据, , "Content-Type: application/json", , , , , , , , , , , )
Json对象.解析 (返回文本)
如果真 (Json对象.取属性对象 ("code").取数据文本 () = "0")
    调试输出 ("云函数返回：" + Json对象.取属性对象 ("data").取数据文本 ())
否则
    调试输出 ("云函数失败（" + Json对象.取属性对象 ("code").取数据文本 () + "）：" + Json对象.取属性对象 ("message").取数据文本 ())
如果真结束

' ---------- 5. 云端配置存取（无需签名，口令码保护） ----------
' 字段仅允许字母、数字、下划线、中划线；config 为任意 JSON
.局部变量 配置JSON, 类_json

' 5.1 保存配置 POST /config/save
提交数据 = "{""userId"":""user_001"",""projectName"":""my_project"",""configIndex"":""setting_1"",""passcode"":""my_pass"",""config"":{""delay"":1000,""loop"":10}}"
返回文本 = 网页_访问_对象 ("http://你的服务器地址:3000/config/save", 1, 提交数据, , "Content-Type: application/json", , , , , , , , , , , )
Json对象.解析 (返回文本)
如果真 (Json对象.取属性对象 ("ok").取逻辑值 ())
    调试输出 ("配置保存成功")
否则
    调试输出 ("保存失败：" + Json对象.取属性对象 ("message").取数据文本 ())
如果真结束

' 5.2 读取配置 GET /config/get（参数走 query）
返回文本 = 网页_访问_对象 ("http://你的服务器地址:3000/config/get?userId=user_001&projectName=my_project&configIndex=setting_1&passcode=my_pass", 0, , , , , , , , , , , , , , )
Json对象.解析 (返回文本)
如果真 (Json对象.取属性对象 ("ok").取逻辑值 ())
    调试输出 ("读取配置：" + Json对象.取属性对象 ("data").取属性对象 ("config").取数据文本 ())
否则
    调试输出 ("读取失败：" + Json对象.取属性对象 ("message").取数据文本 ())
如果真结束

' 5.3 列出项目下配置索引 GET /config/list/:userId/:projectName
返回文本 = 网页_访问_对象 ("http://你的服务器地址:3000/config/list/user_001/my_project", 0, , , , , , , , , , , , , , )
Json对象.解析 (返回文本)
调试输出 ("配置索引：" + Json对象.取属性对象 ("configIndexes").取数据文本 ())
`,

  anjian: `Import "zm.luae"   // 紫猫插件：签名需要（zimaoxy.com 免费下载，解压到按键精灵 Plugin 目录）
zm.Init            // 初始化插件
' ============ 按键精灵安卓版 对接示例（签名版） ============
' 返回格式：激活→{token,expiresAt} 校验→{valid,reason} 心跳/退出→{success} 失败→{code,message}
' 签名 sign=HMAC-SHA256(appSecret, appId+timestamp+nonce+cardCode)；不装插件则用下方明文版备选

' ============ 0. 常量配置 ============
Dim BASE_URL, APP_ID, APP_SECRET, CARD_CODE, DEVICE_ID
BASE_URL = "http://你的服务器地址:3000"
APP_ID = "XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
APP_SECRET = "XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
CARD_CODE = "A1B2C3D4"          ' 卡密编号（留空 "" 表示走免费试用）
DEVICE_ID = "DEVICE-001"

' ============ 1. 基础请求示例 ============
' 注意：HttpGet 返回 JSON 字符串，必须用 Encode.JsonToTable 转换后才能取字段
TracePrint "【步骤0】开始网络请求测试"
Dim resp, data

' --- Get 请求：测试连通性 ---
Dim healthUrl
healthUrl = BASE_URL & "/health"
TracePrint "【步骤1】发送 GET /health：" & healthUrl
resp = Url.HttpGet({"url":healthUrl})
TracePrint "【步骤1】原始返回：" & resp
If IsNull(resp) Then
    TracePrint "【步骤1】请求失败：返回空"
Else
    data = Encode.JsonToTable(resp)
    If data["status"] = "ok" Then
        TracePrint "【步骤1】网络连接正常"
    Else
        TracePrint "【步骤1】异常：status=" & data["status"]
    End If
End If

' --- Get 请求：测试后端接口 ---
Dim verifyUrl, respStr
verifyUrl = BASE_URL & "/api/verify"
TracePrint "【步骤2】发送 GET /api/verify：" & verifyUrl & "?token=test-token-123"
respStr = Url.HttpGet({"url":verifyUrl & "?token=test-token-123", "timeout":15})
TracePrint "【步骤2】原始返回：" & respStr
If IsNull(respStr) Or respStr = "" Then
    TracePrint "【步骤2】请求失败：返回空（检查网络/服务器）"
Else
    data = Encode.JsonToTable(respStr)
    ' 布尔值不能用 & 连接，需用 If 分支判断
    If data["valid"] = True Then
        If IsNull(data["expiresAt"]) Then
            TracePrint "【步骤2】校验通过"
        Else
            TracePrint "【步骤2】校验通过，到期时间：" & data["expiresAt"]
        End If
    Else
        TracePrint "【步骤2】校验未通过，reason=" & data["reason"]
    End If
End If

' ============ 2. 通用：发送 GET 请求 ============
' 参数拼在 path（URL 不含 &，规避旧版兼容问题）；失败返回 null
' 严禁用 url/data 等与常量撞名的变量（按键精灵变量名不区分大小写且全局共享）
Function HttpGetApi(apiUrl, queryStr)
    Dim fullUrl, r
    If queryStr = "" Then
        fullUrl = apiUrl
    Else
        fullUrl = apiUrl & "?" & queryStr
    End If
    r = Url.HttpGet({"url":fullUrl, "timeout":15})
    If IsNull(r) Or r = "" Then
        TracePrint "【HTTP】" & apiUrl & " 请求失败：返回空（检查网络/服务器）"
        HttpGetApi = null
    Else
        TracePrint "【HTTP】" & apiUrl & " 返回：" & r
        HttpGetApi = Encode.JsonToTable(r)
    End If
End Function

' ============ 3. 激活卡密（签名方式） ============
Function ActivateCard()
    Dim apiUrl, timestamp, nonce, sign, resp
    timestamp = Time()               ' 实测按键 Time() 返回秒级；若你设备返回毫秒级则改 Int(Time()/1000)
    nonce = zm.RndStr(16)
    ' sign = HMAC-SHA256(appSecret, appId+timestamp+nonce+cardCode)，小写 hex
    sign = zm.EncodeHMAC(APP_ID & timestamp & nonce & CARD_CODE, APP_SECRET, "sha256")
    apiUrl = BASE_URL & "/api/activate/" & APP_ID & "/" & timestamp & "/" & nonce & "/" & sign & "/" & CARD_CODE & "/" & DEVICE_ID & "/1.0.0"
    TracePrint "【激活】调用 /api/activate（签名），卡密：" & CARD_CODE
    resp = HttpGetApi(apiUrl, "")

    If IsNull(resp) Then
        TracePrint "【激活】HTTP 请求失败，请检查网络/服务器"
        ActivateCard = null
    ElseIf resp["token"] Then
        TracePrint "【激活】成功，令牌：" & resp["token"]
        ' 到期时间（叠加场景为新卡叠加原卡剩余后的总到期时间）；IsNull 判断避免空值 & 报错
        If IsNull(resp["expiresAt"]) Then
            TracePrint "【激活】到期时间：永久"
        Else
            TracePrint "【激活】到期时间：" & resp["expiresAt"]
        End If
        ActivateCard = resp["token"]
    Else
        TracePrint "【激活】失败（" & resp["code"] & "）：" & resp["message"]
        ActivateCard = null
    End If
End Function
' 明文版备选（不装紫猫插件时用）：删除上面 timestamp/nonce/sign 三行，URL 改为
'   apiUrl = BASE_URL & "/api/activate/" & APP_ID & "/" & APP_SECRET & "/" & CARD_CODE & "/" & DEVICE_ID & "/1.0.0"

' ============ 3.5 免费试用（卡密为空时；每个设备仅一次） ============
' 试用接口无 path 参数版，改用 query 传参（app.js 会把 query 自动并入 body）。
' 试用按设备计：每个设备在该应用的累计试用时间 = 后台配置的试用时长，
' 用完后该设备无法再次试用该应用（返回 code=TRIAL_EXPIRED），需购买卡密激活。
' 需应用开启「试用」并勾选「允许设备免费试用」。
Function TrialActivate()
    Dim apiUrl, timestamp, nonce, sign, resp
    timestamp = Time()               ' 实测按键 Time() 返回秒级；若你设备返回毫秒级则改 Int(Time()/1000)
    nonce = zm.RndStr(16)
    ' 试用接口无附加参数：sign = HMAC-SHA256(appSecret, appId+timestamp+nonce)，小写 hex
    sign = zm.EncodeHMAC(APP_ID & timestamp & nonce, APP_SECRET, "sha256")
    apiUrl = BASE_URL & "/api/trial?appId=" & APP_ID & "&timestamp=" & timestamp & "&nonce=" & nonce & "&sign=" & sign & "&deviceId=" & DEVICE_ID
    TracePrint "【试用】调用 /api/trial（签名），设备：" & DEVICE_ID
    resp = HttpGetApi(apiUrl, "")

    If IsNull(resp) Then
        TracePrint "【试用】HTTP 请求失败，请检查网络/服务器"
        TrialActivate = null
    ElseIf resp["token"] Then
        TracePrint "【试用】成功，到期时间：" & resp["expiresAt"]
        TrialActivate = resp["token"]
    Else
        TracePrint "【试用】失败（" & resp["code"] & "）：" & resp["message"]
        TrialActivate = null
    End If
End Function
' 明文版备选（不装紫猫插件时用）：删除上面 timestamp/nonce/sign 三行，URL 改为
'   apiUrl = BASE_URL & "/api/trial?appId=" & APP_ID & "&appSecret=" & APP_SECRET & "&deviceId=" & DEVICE_ID

' ============ 4. 校验令牌 ============
Function VerifyToken(token)
    Dim apiUrl, resp
    apiUrl = BASE_URL & "/api/verify/" & token
    TracePrint "【校验】调用 /api/verify"
    resp = HttpGetApi(apiUrl, "")

    If IsNull(resp) Then
        TracePrint "【校验】HTTP 请求失败"
        VerifyToken = False
    ElseIf resp["valid"] = True Then
        If IsNull(resp["expiresAt"]) Then
            TracePrint "【校验】通过"
        Else
            TracePrint "【校验】通过，到期时间：" & resp["expiresAt"]
        End If
        VerifyToken = True
    Else
        TracePrint "【校验】失败：" & resp["reason"]
        VerifyToken = False
    End If
End Function

' ============ 5. 心跳续期 ============
Function Heartbeat(token)
    Dim apiUrl, resp
    apiUrl = BASE_URL & "/api/heartbeat/" & token
    resp = HttpGetApi(apiUrl, "")

    If IsNull(resp) Then
        TracePrint "【心跳】HTTP 请求失败"
    ElseIf resp["success"] = True Then
        TracePrint "【心跳】成功"
    Else
        TracePrint "【心跳】失败（" & resp["code"] & "）：" & resp["message"]
    End If
End Function

' ============ 6. 退出登录 ============
Function Logout(token)
    Dim apiUrl, resp
    apiUrl = BASE_URL & "/api/logout/" & token
    resp = HttpGetApi(apiUrl, "")

    If IsNull(resp) Then
        TracePrint "【退出】HTTP 请求失败"
    ElseIf resp["success"] = True Then
        TracePrint "【退出】成功"
    Else
        TracePrint "【退出】失败（" & resp["code"] & "）：" & resp["message"]
    End If
End Function

' ============ 主流程：有卡号 → 激活；卡号为空 → 免费试用 ============
' 服务端幂等：同卡同设备重复激活会直接返回原令牌（不会报设备上限/堆积会话）。
' 换卡续费：只需把上面 CARD_CODE 改成新卡号并重启脚本，系统自动把原卡剩余时长并入新卡，
' 原卡立即作废（只有新卡有效），到期 = 原卡剩余天数 + 新卡天数，返回的是新卡的令牌。
' 试用版：CARD_CODE 留空（""）即走 /api/trial 免费试用。试用按设备计：
' 每个设备在该应用的累计试用时间 = 后台配置的试用时长，用完后该设备无法再次试用该应用，需购买卡密激活。
Dim savedToken
If CARD_CODE <> "" Then
    TracePrint "【主流程】使用配置卡号激活：" & CARD_CODE
    savedToken = ActivateCard()
Else
    TracePrint "【主流程】卡密为空，走免费试用（每个设备仅一次）"
    savedToken = TrialActivate()
End If
If IsNull(savedToken) Then
    TracePrint "【主流程】激活失败，退出脚本"
    ExitScript
End If
Call WriteConfig("saved_token", savedToken, True)
TracePrint "【主流程】激活成功，令牌已保存"

Heartbeat savedToken
' 每 10 分钟心跳一次（循环示例）
While True
    Delay 10 * 60 * 1000
    Heartbeat savedToken
Wend

' ============ 7. 调用云函数（明文方式） ============
' fnKey 在后台「云函数」创建后获得；明文方式要求应用为「双模式兼容/兼容模式」，
' 若为「强制签名」模式需自行用 zm.EncodeHMAC 生成签名（签名串 = cf:fnKey:sha256(argsJson)，参考上方激活签名）
Function CallCloudFn(fnKey, argsJson)
    Dim apiUrl, body, resp
    apiUrl = BASE_URL & "/api/cloud-function/execute"
    body = "{""appId"":""" & APP_ID & """,""appSecret"":""" & APP_SECRET & """,""fnKey"":""" & fnKey & """,""args"":" & argsJson & "}"
    TracePrint "【云函数】调用 " & fnKey & "，参数：" & argsJson
    ' 必须带 header Content-Type: application/json，否则按键精灵默认按表单编码发送 JSON，
    ' 服务端会解析成单键对象导致取不到 appId（报参数错误）
    resp = Url.HttpPost({"url":apiUrl, "data":body, "header":{"Content-Type":"application/json"}, "timeout":15})
    If IsNull(resp) Or resp = "" Then
        TracePrint "【云函数】HTTP 请求失败（检查网络/服务器）"
        CallCloudFn = null
    Else
        TracePrint "【云函数】返回：" & resp
        CallCloudFn = resp
    End If
End Function
' 调用示例（返回 {code:0, data:...}，code 为 0 即成功）
Call CallCloudFn("b2c3d4e5f6a7b8c9", "{""a"":3,""b"":4}")

' ============ 8. 云端配置（配置中心，无需签名） ============
' 字段仅允许字母、数字、下划线、中划线；config 为任意 JSON，口令码保护
' 以下用模拟数据直接演示保存/读取：把固定值换成你脚本里的真实数据（界面输入、脚本变量）即可

' 8.1 保存配置 POST /config/save（模拟数据）
Dim cfgUser = "user_001"                            ' 用户标识（从输入框/脚本变量获取）
Dim cfgProject = "my_project"                       ' 项目名
Dim cfgIndex = "setting_1"                          ' 配置索引（通常直接用配置名）
Dim cfgPass = "my_pass"                             ' 口令码
Dim cfgData = "{""delay"":1000,""loop"":10}"        ' 你的配置 JSON（用 Encode.TableToJson(配置表) 生成）
Dim cfgBody = "{""userId"":""" & cfgUser & """,""projectName"":""" & cfgProject & """,""configIndex"":""" & cfgIndex & """,""passcode"":""" & cfgPass & """,""config"":" & cfgData & "}"
' 旧版 url.post 默认按表单编码发送 JSON，服务端已做兼容（直接可用）；
' 新版建议：ret = Url.HttpPost({"url":BASE_URL & "/config/save", "data":cfgBody, "header":{"Content-Type":"application/json"}, "timeout":15})
Dim cfgRet = url.post(BASE_URL & "/config/save", cfgBody)
Dim cfgR = Encode.JsonToTable(cfgRet)
If cfgR <> null And cfgR["ok"] Then
    ShowMessage "云端配置保存成功"
ElseIf cfgR = null Then
    ShowMessage "云端保存失败：网络异常或返回格式异常"
Else
    ShowMessage "云端保存失败：" & cfgR["message"]
End If

' 8.2 读取配置 GET /config/get（模拟数据，参数走 query，返回 data.config 为存储的 JSON）
Dim cfgGetUrl = BASE_URL & "/config/get?userId=" & cfgUser & "&projectName=" & cfgProject & "&configIndex=" & cfgIndex & "&passcode=" & cfgPass
Dim cfgGetRet = url.get(cfgGetUrl)
If IsNull(cfgGetRet) Or cfgGetRet = "" Then
    ShowMessage "无此配置请保存后再加载"
Else
    Dim cfgGetR = Encode.JsonToTable(cfgGetRet)
    If cfgGetR <> null And cfgGetR["ok"] Then
        ShowMessage "读取到配置：" & Encode.TableToJson(cfgGetR["data"]["config"])
    Else
        ShowMessage "无此配置请保存后再加载"
    End If
End If

' 8.3 列出项目下配置索引 GET /config/list/:userId/:projectName（可选）
Dim cfgListResp
cfgListResp = Url.HttpGet({"url":BASE_URL & "/config/list/" & cfgUser & "/" & cfgProject, "timeout":15})
TracePrint "【配置索引】返回：" & cfgListResp
`,

};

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
      <pre className="max-h-[600px] overflow-auto rounded-xl bg-gray-900 p-4 text-xs leading-relaxed text-gray-100">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export default function Examples() {
  const [tab, setTab] = useState<TabKey>('js');

  usePageHeader({
    title: '对接示例',
    subtitle: '客户端激活、校验、心跳、云函数、云配置的完整接入示例',
  });

  return (
    <div className="space-y-6 pb-16">
      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
              tab === t.key
                ? 'bg-primary text-white'
                : 'border border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div>
        <div className="mb-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-700">
          使用前请先修改：服务器地址、AppID、AppSecret（后台「应用管理」中创建应用后获取）。示例代码仅演示接口调用，实际请按需求调整。
        </div>
        <CodeBlock code={SNIPPETS[tab]} />
      </div>
    </div>
  );
}
