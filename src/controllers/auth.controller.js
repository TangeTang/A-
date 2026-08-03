const authService = require('../services/auth.service');
const cloudFnService = require('../services/cloud-function.service');

function readToken(req) {
  const header = req.header('authorization') || '';
  if (header.startsWith('Bearer ')) {
    return header.slice(7);
  }
  const body = req.body || {};
  return body.token || req.query.token;
}

async function activate(req, res, next) {
  try {
    const result = await authService.activate(req.body);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

async function trialActivate(req, res, next) {
  try {
    const result = await authService.trialActivate(req.body);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

async function verify(req, res, next) {
  try {
    const result = await authService.verify(readToken(req));
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function heartbeat(req, res, next) {
  try {
    const result = await authService.heartbeat(readToken(req));
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function logout(req, res, next) {
  try {
    const result = await authService.logout(readToken(req));
    res.json(result);
  } catch (error) {
    next(error);
  }
}

async function executeCloudFunction(req, res, next) {
  try {
    const result = await cloudFnService.execute(req.body);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  activate,
  trialActivate,
  verify,
  heartbeat,
  logout,
  executeCloudFunction
};
