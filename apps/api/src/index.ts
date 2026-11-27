import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import pino from 'pino';
import { createApp } from './app.js';
import { readConfig } from './config.js';
import { createDatabase, initializeDatabase } from './database.js';

const config = readConfig();
const logger = pino({ level: config.LOG_LEVEL });
const client = new MongoClient(config.MONGODB_URI, {
  serverSelectionTimeoutMS: 10_000,
  ignoreUndefined: true,
});

try {
  await client.connect();
  const database = createDatabase(client, config.MONGODB_DATABASE);
  await initializeDatabase(database);
  const webDirectory = fileURLToPath(new URL('../../web/dist/', import.meta.url));
  const app = createApp({
    database,
    logger,
    corsOrigin: config.CORS_ORIGIN,
    staticDirectory: existsSync(webDirectory) ? webDirectory : undefined,
  });
  const server = app.listen(config.PORT, config.HOST, () => {
    logger.info({ host: config.HOST, port: config.PORT }, 'Contact Workspace API is ready');
  });
  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Shutting down');
    const timeout = setTimeout(() => process.exit(1), 10_000).unref();
    server.close(() => {
      void client.close().finally(() => {
        clearTimeout(timeout);
        process.exit(0);
      });
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  server.on('error', (error) => {
    logger.fatal({ err: error }, 'HTTP server failed');
    shutdown();
  });
} catch (error) {
  logger.fatal({ err: error }, 'Application startup failed');
  await client.close();
  process.exitCode = 1;
}
