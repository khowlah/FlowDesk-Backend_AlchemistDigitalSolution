import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';

import { env } from './config/env.js';
import { supabase } from './config/supabase.js';
import { requestLogger } from './middleware/requestLogger.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';
import authRoutes from './routes/auth.routes.js';
import projectsRoutes from './routes/projects.routes.js';
import tasksRoutes from './routes/tasks.routes.js';
import invoicesRoutes from './routes/invoices.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import { ApiResponse } from './utils/ApiResponse.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OPENAPI_PATH = path.resolve(__dirname, '../docs/openapi.yaml');

function loadOpenApiSpec() {
  if (!fs.existsSync(OPENAPI_PATH)) {
    return null;
  }
  const rawYaml = fs.readFileSync(OPENAPI_PATH, 'utf8');
  return YAML.parse(rawYaml);
}

/**
 * Express application factory.
 * @param {{ forceRateLimit?: boolean, rateLimitMax?: number }} [options]
 */
export function createApp(options = {}) {
  const app = express();

  app.set('trust proxy', 1);

  // Security headers (Swagger UI needs inline scripts/styles relaxed only on /docs)
  app.use(
    helmet({
      contentSecurityPolicy: false
    })
  );

  // CORS configuration driven by CORS_ORIGIN environment variable
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          return callback(null, true);
        }
        if (env.corsOrigins.includes('*') || env.corsOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Not allowed by CORS'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization']
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(requestLogger);

  const apiLimiter = rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: options.rateLimitMax ?? env.RATE_LIMIT_MAX_REQUESTS,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => env.isTest && !options.forceRateLimit,
    message: {
      success: false,
      message: 'Too many requests from this IP, please try again later.',
      error: {
        code: 'RATE_LIMIT_EXCEEDED'
      }
    }
  });

  app.get('/', (_req, res) => {
    return ApiResponse.ok(res, 'FlowDesk Backend API is running', {
      service: 'flowdesk-backend',
      status: 'ok',
      health: '/health',
      docs: '/docs'
    });
  });

  app.get('/health', async (_req, res) => {
    const dbStatus = { status: 'connected' };
    let isHealthy = true;

    const controller = new AbortController();
    let timeoutId;

    try {
      let dbCheck = supabase
        .from('users')
        .select('id', { count: 'exact', head: true });
      if (typeof dbCheck?.abortSignal === 'function') {
        dbCheck = dbCheck.abortSignal(controller.signal);
      }
      const timeoutPromise = new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
          controller.abort();
          reject(new Error('Database health check timed out'));
        }, 8000);
      });
      const { error } = await Promise.race([dbCheck, timeoutPromise]);
      if (error) {
        isHealthy = false;
        dbStatus.status = 'disconnected';
        dbStatus.message = error.message || 'Database query failed';
      }
    } catch (err) {
      isHealthy = false;
      dbStatus.status = 'disconnected';
      dbStatus.message = err.cause?.code ? `${err.message} (${err.cause.code})` : (err.message || 'Database connection unavailable');
    } finally {
      clearTimeout(timeoutId);
    }

    if (!isHealthy && !env.isTest) {
      console.error(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          event: 'health_check_failed',
          supabaseHost: env.SUPABASE_URL ? new URL(env.SUPABASE_URL).hostname : null,
          message: dbStatus.message
        })
      );
    }

    const payload = {
      status: isHealthy ? 'ok' : 'degraded',
      service: 'flowdesk-backend',
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      database: dbStatus
    };

    if (!isHealthy) {
      return res.status(503).json({
        success: false,
        message: 'FlowDesk API database connectivity check failed',
        data: payload
      });
    }

    return ApiResponse.ok(res, 'FlowDesk API is healthy', payload);
  });

  app.get('/docs/openapi.json', (_req, res) => {
    const spec = loadOpenApiSpec();
    if (!spec) {
      return res.status(404).json({
        success: false,
        message: 'OpenAPI specification not found',
        error: { code: 'NOT_FOUND' }
      });
    }
    return res.json(spec);
  });

  app.use('/docs', swaggerUi.serve, (req, res, next) => {
    const spec = loadOpenApiSpec();
    if (!spec) {
      return res.status(404).json({
        success: false,
        message: 'OpenAPI specification not found',
        error: { code: 'NOT_FOUND' }
      });
    }
    return swaggerUi.setup(spec, {
      explorer: true,
      customSiteTitle: 'FlowDesk API Documentation'
    })(req, res, next);
  });

  app.use('/api', apiLimiter);
  app.use('/api/auth', authRoutes);
  app.use('/api/projects', projectsRoutes);
  app.use('/api/tasks', tasksRoutes);
  app.use('/api/invoices', invoicesRoutes);
  app.use('/api/dashboard', dashboardRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
export default app;
