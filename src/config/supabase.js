import { createClient } from '@supabase/supabase-js';
import { env } from './env.js';
import { ipv4Fetch } from '../utils/ipv4Fetch.js';

let activeClient = null;

function createDefaultClient() {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }

  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    },
    global: {
      fetch: ipv4Fetch
    }
  });
}

activeClient = createDefaultClient();

/**
 * Overrides the active Supabase client (intended for automated testing).
 * @param {object} client
 */
export function setSupabaseClient(client) {
  activeClient = client;
}

/**
 * Restores the default Supabase client created from environment config.
 */
export function resetSupabaseClient() {
  activeClient = createDefaultClient();
}

/**
 * Returns the active Supabase client.
 */
export function getSupabaseClient() {
  if (!activeClient) {
    throw new Error('Supabase client is not initialized. Check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  }
  return activeClient;
}

/**
 * Proxy delegating all Supabase SDK calls to the active client instance.
 */
export const supabase = new Proxy(
  {},
  {
    get(_target, prop) {
      const client = getSupabaseClient();
      const value = client[prop];
      return typeof value === 'function' ? value.bind(client) : value;
    }
  }
);
