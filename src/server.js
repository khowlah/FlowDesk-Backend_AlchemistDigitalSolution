import dns from 'node:dns';
import net from 'node:net';
import { app } from './app.js';
import { env } from './config/env.js';

// Prefer IPv4 DNS resolution and disable Happy Eyeballs autoSelectFamily to prevent
// intermittent outbound fetch timeouts in Linux container environments such as Render.
if (typeof dns.setDefaultResultOrder === 'function') {
  dns.setDefaultResultOrder('ipv4first');
}
if (typeof net.setDefaultAutoSelectFamily === 'function') {
  net.setDefaultAutoSelectFamily(false);
}

const server = app.listen(env.PORT, '0.0.0.0', () => {
  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      event: 'server_started',
      host: '0.0.0.0',
      port: env.PORT,
      environment: env.NODE_ENV,
      supabaseHost: env.SUPABASE_URL ? new URL(env.SUPABASE_URL).hostname : null
    })
  );
});

function shutdown(signal) {
  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      event: 'server_shutting_down',
      signal
    })
  );
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
