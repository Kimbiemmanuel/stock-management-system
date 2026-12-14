import pino from 'pino';
import { loadEnvironment } from './config/env.js';
import { createDatabaseClient } from './infrastructure/database/prisma.js';
import { createApp } from './presentation/http/app.js';
import { PreviewValuationUseCase } from './application/preview-valuation.js';

const env = loadEnvironment();
const logger = pino({ level: env.LOG_LEVEL });
const database = createDatabaseClient();
const app = createApp(logger, { check: async () => { await database.$queryRaw`SELECT 1`; } }, new PreviewValuationUseCase());
const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'ACC service listening'));

function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down ACC service');
  server.close(async (error) => {
    await database.$disconnect();
    if (error) {
      logger.error({ err: error }, 'HTTP server shutdown failed');
      process.exitCode = 1;
    }
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
