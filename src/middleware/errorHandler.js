import { ZodError } from 'zod';
import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';

/**
 * Global Express error handler producing consistent JSON error payloads.
 */
export function errorHandler(err, req, res, _next) {
  let statusCode = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Internal server error';
  let details = null;

  if (err instanceof ApiError) {
    statusCode = err.statusCode;
    code = err.code;
    message = err.message;
    details = err.details;
  } else if (err instanceof ZodError) {
    statusCode = 400;
    code = 'VALIDATION_ERROR';
    message = 'Validation failed';
    details = err.issues.map((issue) => ({
      field: issue.path.join('.') || 'body',
      message: issue.message
    }));
  } else if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    statusCode = 400;
    code = 'INVALID_JSON';
    message = 'Malformed JSON request body';
  } else if (err?.message === 'Not allowed by CORS') {
    statusCode = 403;
    code = 'CORS_FORBIDDEN';
    message = 'Origin not allowed by CORS policy';
  } else if (err?.code === '23505') {
    statusCode = 409;
    code = 'CONFLICT';
    message = 'A record with these unique details already exists';
  } else if (err?.code === '23503') {
    statusCode = 400;
    code = 'FOREIGN_KEY_VIOLATION';
    message = 'Referenced record does not exist or cannot be removed while referenced';
  } else if (err?.code === '23514') {
    statusCode = 400;
    code = 'CHECK_CONSTRAINT_VIOLATION';
    message = 'Input violates database integrity constraints';
  }

  if (statusCode >= 500 && !env.isTest) {
    console.error(`[ERROR] ${req.method} ${req.originalUrl}:`, err);
  }

  const payload = {
    success: false,
    message,
    error: {
      code,
      ...(details ? { details } : {})
    }
  };

  if (!env.isProduction && !env.isTest && statusCode >= 500 && err?.stack) {
    payload.error.stack = err.stack;
  }

  return res.status(statusCode).json(payload);
}
