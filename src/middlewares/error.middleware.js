const { ZodError } = require('zod');
const errorCodes = require('../constants/error-codes');

function errorMiddleware(error, req, res, next) {
  if (error instanceof ZodError) {
    return res.status(400).json({
      code: errorCodes.VALIDATION_ERROR,
      message: '请求参数不合法',
      details: error.flatten()
    });
  }

  const status = error.status || 500;
  const code = error.code || errorCodes.INTERNAL_ERROR;
  if (status === 500) {
    console.error('服务器内部错误:', error);
  }
  return res.status(status).json({
    code,
    message: error.message || '服务器错误'
  });
}

module.exports = { errorMiddleware };
