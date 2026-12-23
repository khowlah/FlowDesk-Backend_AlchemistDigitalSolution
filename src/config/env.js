import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  SUPABASE_URL: z.string().url('SUPABASE_URL must be a valid URL').optional(),
  SUPABASE_ANON_KEY: z.string().min(1).optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters').optional(),
  JWT_EXPIRES_IN: z.string().min(1).default('7d'),
  BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  CORS_ORIGIN: z.string().default('http://localhost:3000,http://localhost:5173'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(1).default(100),
  AUTH_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(1).default(20),
  TAX_RATE: z.coerce.number().min(0).max(1).default(0.10)
});

/**
 * Validates environment variables at startup.
 * In non-test environments, enforces required Supabase and JWT configuration.
 * @param {NodeJS.ProcessEnv} rawEnv
 */
export function loadEnv(rawEnv = process.env) {
  const parsed = envSchema.safeParse(rawEnv);

  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }

  const data = { ...parsed.data };

  if (data.NODE_ENV === 'test') {
    data.JWT_SECRET = data.JWT_SECRET || 'flowdesk-test-jwt-secret-key-minimum-32-chars';
    data.BCRYPT_SALT_ROUNDS = rawEnv.BCRYPT_SALT_ROUNDS ? data.BCRYPT_SALT_ROUNDS : 4;
    data.SUPABASE_URL = data.SUPABASE_URL || 'https://test-project.supabase.co';
    data.SUPABASE_ANON_KEY = data.SUPABASE_ANON_KEY || 'test-anon-key';
    data.SUPABASE_SERVICE_ROLE_KEY = data.SUPABASE_SERVICE_ROLE_KEY || 'test-service-role-key';
  } else {
    const missing = [];
    if (!data.SUPABASE_URL) missing.push('SUPABASE_URL');
    if (!data.SUPABASE_SERVICE_ROLE_KEY) missing.push('SUPABASE_SERVICE_ROLE_KEY');
    if (!data.JWT_SECRET) missing.push('JWT_SECRET');

    if (missing.length > 0) {
      throw new Error(
        `Missing required environment variables: ${missing.join(', ')}. Check .env against .env.example.`
      );
    }

    const parsedSupabaseUrl = new URL(data.SUPABASE_URL);
    if (parsedSupabaseUrl.hostname.startsWith('db.') && parsedSupabaseUrl.hostname.endsWith('.supabase.co')) {
      throw new Error(
        `SUPABASE_URL (${parsedSupabaseUrl.hostname}) points to the PostgreSQL database host instead of the Supabase REST API URL. Use https://<project-ref>.supabase.co.`
      );
    }
    data.SUPABASE_URL = data.SUPABASE_URL.replace(/\/+$/, '');

    for (const keyName of ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY']) {
      const val = data[keyName];
      if (val && /[^\x20-\x7E]/.test(val)) {
        throw new Error(
          `${keyName} contains non-ASCII or masked characters (such as '•'). Click Reveal in Supabase Dashboard before copying the API key.`
        );
      }
    }
  }

  const corsOrigins = data.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return Object.freeze({
    ...data,
    corsOrigins,
    isProduction: data.NODE_ENV === 'production',
    isTest: data.NODE_ENV === 'test'
  });
}

export const env = loadEnv();
