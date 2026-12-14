import pino from 'pino';
import { loadEnvironment } from './config/env.js';
import { createDatabaseClient } from './infrastructure/database/prisma.js';
import { PrismaAuditEventRepository } from './infrastructure/database/audit-event-repository.js';
import { AuditService } from './application/audit-service.js';
import { UnconfiguredAuthorizationAdapter } from './application/authorization.js';
import { createApp } from './presentation/http/app.js';

const env = loadEnvironment();
const logger = pino({ level: env.LOG_LEVEL });
const database = createDatabaseClient();
const audit = new AuditService(new PrismaAuditEventRepository(database));
const app = createApp(logger, {
  check: async () => { await database.$queryRaw`SELECT 1`; },
}, audit, new UnconfiguredAuthorizationAdapter());
const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'AUD service listening'));

function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down AUD service');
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
