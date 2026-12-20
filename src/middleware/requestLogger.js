import { env } from '../config/env.js';

/**
 * Lightweight structured HTTP request logger.
 */
export function requestLogger(req, res, next) {
  if (env.isTest) {
    return next();
  }

  const start = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - start;
    const logEntry = {
      timestamp: new Date().toISOString(),
      method: req.method,
      path: req.originalUrl,
      statusCode: res.statusCode,
      durationMs,
      ip: req.ip
    };
    console.log(JSON.stringify(logEntry));
  });

  return next();
}
