import { app } from './app.js';
import { env } from './config/env.js';

const server = app.listen(env.PORT, () => {
  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      event: 'server_started',
      port: env.PORT,
      environment: env.NODE_ENV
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
