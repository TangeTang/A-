const crypto = require('crypto');
const env = require('../config/env');

// AES-256-GCM 密钥由 JWT_SECRET 派生（32 字节），用于加密 AppSecret 明文（签名验签用）
const AES_KEY = Buffer.from(crypto.createHash('sha256').update(env.jwtSecret).digest('hex'), 'hex');

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function generateCardCode() {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

function generateAppId() {
  return crypto.randomBytes(16).toString('hex');
}

function generateAppSecret() {
  return crypto.randomBytes(16).toString('hex');
}

// 加密明文，返回 "iv:tag:cipher"（hex）
function encryptSecret(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', AES_KEY, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('hex'), tag.toString('hex'), enc.toString('hex')].join(':');
}

// 解密 "iv:tag:cipher"
function decryptSecret(encoded) {
  const [ivHex, tagHex, dataHex] = String(encoded).split(':');
  const decipher = crypto.createDecipheriv('aes-256-gcm', AES_KEY, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
}

// HMAC-SHA256，返回小写 hex
function hmacSha256(key, text) {
  return crypto.createHmac('sha256', key).update(text).digest('hex');
}

// 常数时间字符串比较（防时序攻击）
function safeEqualHex(a, b) {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

module.exports = {
  sha256,
  generateCardCode,
  generateAppId,
  generateAppSecret,
  encryptSecret,
  decryptSecret,
  hmacSha256,
  safeEqualHex
};
