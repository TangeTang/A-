'use strict';

/**
 * 用户配置存取服务（原独立 user-config-service 合并而来）
 * 按键精灵客户端按 userId + projectName + configIndex + passcode 存取 JSON 配置。
 * 配置以文件形式存于 data/user-config 目录（可用 USER_CONFIG_DIR 覆盖）。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const querystring = require('querystring');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const DATA_DIR = process.env.USER_CONFIG_DIR
  ? path.resolve(PROJECT_ROOT, process.env.USER_CONFIG_DIR)
  : path.join(PROJECT_ROOT, 'data', 'user-config');

const writeQueues = new Map();

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function validateKey(value, fieldName) {
  if (!value || typeof value !== 'string') {
    return `${fieldName} 必须是非空字符串`;
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(value)) {
    return `${fieldName} 只能包含字母、数字、下划线、中划线`;
  }
  return null;
}

function hashPasscode(passcode, salt) {
  // 带盐哈希：salt 为空时兼容旧数据（无盐明文哈希）
  return crypto.createHash('sha256').update(salt ? `${passcode}${salt}` : passcode).digest('hex');
}

function getConfigPath(userId, projectName, configIndex) {
  return path.join(DATA_DIR, `${userId}__${projectName}__${configIndex}.json`);
}

function getLegacyConfigPath(userId, configIndex) {
  return path.join(DATA_DIR, `${userId}__${configIndex}.json`);
}

function runQueuedWrite(key, task) {
  const previous = writeQueues.get(key) || Promise.resolve();
  const current = previous.catch(() => {}).then(task);
  writeQueues.set(key, current.finally(() => {
    if (writeQueues.get(key) === current) {
      writeQueues.delete(key);
    }
  }));
  return current;
}

async function waitForPendingWrite(key) {
  const pending = writeQueues.get(key);
  if (pending) {
    await pending.catch(() => {});
  }
}

function parseBody(rawBody) {
  if (!rawBody) {
    return {};
  }
  if (typeof rawBody === 'object') {
    return rawBody;
  }
  const bodyText = String(rawBody).trim();
  if (!bodyText) {
    return {};
  }
  try {
    return JSON.parse(bodyText);
  } catch (jsonError) {
    const formBody = querystring.parse(bodyText);
    if (Object.keys(formBody).length > 0) {
      return formBody;
    }
  }
  return {};
}

function normalizeSaveBody(rawBody) {
  const body = parseBody(rawBody);
  let config = body.config;
  if (typeof config === 'string') {
    try {
      config = JSON.parse(config);
    } catch (error) {
      config = config;
    }
  }
  return {
    userId: body.userId,
    projectName: body.projectName,
    configIndex: body.configIndex,
    passcode: body.passcode,
    config,
  };
}

async function save(rawBody) {
  const { userId, projectName, configIndex, passcode, config } = normalizeSaveBody(rawBody);

  const userError = validateKey(userId, 'userId');
  const projectError = validateKey(projectName, 'projectName');
  const indexError = validateKey(configIndex, 'configIndex');
  const passcodeError = validateKey(passcode, 'passcode');

  if (userError || projectError || indexError || passcodeError) {
    const error = new Error(userError || projectError || indexError || passcodeError);
    error.status = 400;
    throw error;
  }
  if (config === undefined) {
    const error = new Error('config 不能为空');
    error.status = 400;
    throw error;
  }

  const storageKey = `${userId}__${projectName}__${configIndex}`;
  const filePath = getConfigPath(userId, projectName, configIndex);

  ensureDataDir();
  await runQueuedWrite(storageKey, async () => {
    // 防未认证覆盖：目标配置已存在时，必须提供原口令才允许覆盖（写队列内检查，避免并发竞争）
    let existing = null;
    try {
      const existingContent = await fs.promises.readFile(filePath, 'utf8');
      existing = JSON.parse(existingContent);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (existing) {
      const expectedHash = existing.salt
        ? hashPasscode(passcode, existing.salt)
        : hashPasscode(passcode);
      if (existing.passcodeHash !== expectedHash) {
        const wrongPasscode = new Error('口令码错误，无法覆盖已存在的配置');
        wrongPasscode.status = 403;
        throw wrongPasscode;
      }
    }
    const salt = crypto.randomBytes(8).toString('hex');
    const payload = {
      userId,
      projectName,
      configIndex,
      salt,
      passcodeHash: hashPasscode(passcode, salt),
      config,
      updatedAt: new Date().toISOString(),
    };
    const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tempPath, JSON.stringify(payload, null, 2), 'utf8');
    await fs.promises.rename(tempPath, filePath);
  });

  return { userId, projectName, configIndex };
}

async function get(query) {
  const { userId, projectName, configIndex, passcode } = query;

  const userError = validateKey(userId, 'userId');
  const projectError = validateKey(projectName, 'projectName');
  const indexError = validateKey(configIndex, 'configIndex');
  const passcodeError = validateKey(passcode, 'passcode');

  if (userError || projectError || indexError || passcodeError) {
    const error = new Error(userError || projectError || indexError || passcodeError);
    error.status = 400;
    throw error;
  }

  const storageKey = `${userId}__${projectName}__${configIndex}`;
  const filePath = getConfigPath(userId, projectName, configIndex);
  const legacyFilePath = getLegacyConfigPath(userId, configIndex);

  await waitForPendingWrite(storageKey);

  let content;
  let legacy = false;
  try {
    content = await fs.promises.readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
    try {
      content = await fs.promises.readFile(legacyFilePath, 'utf8');
      legacy = true;
    } catch (legacyError) {
      if (legacyError.code !== 'ENOENT') {
        throw legacyError;
      }
      const notFound = new Error('配置不存在');
      notFound.status = 404;
      throw notFound;
    }
  }

  const data = JSON.parse(content);
  const expectedHash = data.salt ? hashPasscode(passcode, data.salt) : hashPasscode(passcode);
  if (data.passcodeHash !== expectedHash) {
    const error = new Error('口令码错误');
    error.status = 403;
    throw error;
  }

  return {
    userId: data.userId,
    projectName: data.projectName || projectName,
    configIndex: data.configIndex,
    config: data.config,
    updatedAt: data.updatedAt,
    legacy,
  };
}

async function list(userId, projectName) {
  const userError = validateKey(userId, 'userId');
  const projectError = validateKey(projectName, 'projectName');
  if (userError || projectError) {
    const error = new Error(userError || projectError);
    error.status = 400;
    throw error;
  }

  ensureDataDir();
  const files = await fs.promises.readdir(DATA_DIR);
  const prefix = `${userId}__${projectName}__`;
  const configIndexes = files
    .filter((file) => file.startsWith(prefix) && file.endsWith('.json'))
    .map((file) => file.slice(prefix.length, -5));
  return { userId, projectName, configIndexes };
}

// ---------- 管理端 ----------

function parseConfigFileName(file) {
  // 新格式：userId__projectName__configIndex.json
  // 旧格式：userId__configIndex.json
  const base = file.slice(0, -5); // 去掉 .json
  const parts = base.split('__');
  if (parts.length === 3) {
    return { userId: parts[0], projectName: parts[1], configIndex: parts[2], legacy: false };
  }
  if (parts.length === 2) {
    return { userId: parts[0], projectName: null, configIndex: parts[1], legacy: true };
  }
  return null;
}

async function listAll({ keyword = '', page = 1, pageSize = 20 } = {}) {
  ensureDataDir();
  const files = (await fs.promises.readdir(DATA_DIR)).filter((f) => f.endsWith('.json'));

  const items = [];
  for (const file of files) {
    const parsed = parseConfigFileName(file);
    if (!parsed) continue;
    const kw = keyword.trim().toLowerCase();
    if (kw && !`${parsed.userId} ${parsed.projectName || ''} ${parsed.configIndex}`.toLowerCase().includes(kw)) {
      continue;
    }
    try {
      const content = await fs.promises.readFile(path.join(DATA_DIR, file), 'utf8');
      const data = JSON.parse(content);
      items.push({
        userId: parsed.userId,
        projectName: parsed.projectName || data.projectName || '',
        configIndex: parsed.configIndex,
        legacy: parsed.legacy,
        updatedAt: data.updatedAt || null,
      });
    } catch (error) {
      items.push({
        userId: parsed.userId,
        projectName: parsed.projectName || '',
        configIndex: parsed.configIndex,
        legacy: parsed.legacy,
        updatedAt: null,
      });
    }
  }

  items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  const total = items.length;
  const start = (page - 1) * pageSize;
  const data = items.slice(start, start + pageSize);
  return { data, total, page, pageSize };
}

async function getDetail({ userId, projectName, configIndex }) {
  const filePath = getConfigPath(userId, projectName, configIndex);
  const legacyFilePath = getLegacyConfigPath(userId, configIndex);
  const storageKey = `${userId}__${projectName}__${configIndex}`;
  await waitForPendingWrite(storageKey);

  let content;
  let legacy = false;
  try {
    content = await fs.promises.readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
    try {
      content = await fs.promises.readFile(legacyFilePath, 'utf8');
      legacy = true;
    } catch (legacyError) {
      if (legacyError.code !== 'ENOENT') {
        throw legacyError;
      }
      const notFound = new Error('配置不存在');
      notFound.status = 404;
      throw notFound;
    }
  }

  const data = JSON.parse(content);
  const { passcodeHash, ...rest } = data;
  return { ...rest, projectName: data.projectName || projectName, legacy };
}

async function remove({ userId, projectName, configIndex }) {
  const filePath = getConfigPath(userId, projectName, configIndex);
  const storageKey = `${userId}__${projectName}__${configIndex}`;
  await waitForPendingWrite(storageKey);

  try {
    await fs.promises.unlink(filePath);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
    // 尝试删除旧格式文件
    const legacyFilePath = getLegacyConfigPath(userId, configIndex);
    try {
      await fs.promises.unlink(legacyFilePath);
    } catch (legacyError) {
      if (legacyError.code !== 'ENOENT') {
        throw legacyError;
      }
      const notFound = new Error('配置不存在');
      notFound.status = 404;
      throw notFound;
    }
  }
  return { userId, projectName, configIndex };
}

module.exports = { save, get, list, listAll, getDetail, remove, DATA_DIR };
