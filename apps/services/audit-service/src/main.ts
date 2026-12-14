import pino from 'pino';
import { Pool } from 'pg';
import { loadEnvironment } from './config/env.js';
import { PostgresAuditEventRepository } from './infrastructure/database/postgres-audit-event-repository.js';
import { AuditService } from './application/audit-service.js';
import { IamAuthorizationAdapter, UnconfiguredAuthorizationAdapter } from './application/authorization.js';
import { AuditEventConsumer } from './infrastructure/messaging/audit-event-consumer.js';
import { createApp } from './presentation/http/app.js';

const env = loadEnvironment();
const logger = pino({ level: env.LOG_LEVEL });
const database = new Pool({ connectionString: env.DATABASE_URL, max: 10, application_name: 'audit-service' });
const repository = new PostgresAuditEventRepository(database);
const audit = new AuditService(repository);
const authorization = env.IAM_BASE_URL && env.IAM_SERVICE_CREDENTIAL
  ? new IamAuthorizationAdapter({ baseUrl: env.IAM_BASE_URL, serviceCredential: env.IAM_SERVICE_CREDENTIAL, timeoutMs: env.IAM_TIMEOUT_MS })
  : new UnconfiguredAuthorizationAdapter();
const consumer = env.RABBITMQ_URL ? new AuditEventConsumer({
  url: env.RABBITMQ_URL, queue: env.AUDIT_QUEUE, exchange: env.AUDIT_EXCHANGE,
  retryExchange: env.AUDIT_RETRY_EXCHANGE, deadLetterExchange: env.AUDIT_DEAD_LETTER_EXCHANGE,
  maxRetries: env.AUDIT_MAX_RETRIES, retryDelayMs: env.AUDIT_RETRY_DELAY_MS,
}, audit, logger) : undefined;
if (consumer) await consumer.start();
const app = createApp(logger, {
  check: async () => { await repository.check(); },
}, audit, authorization, consumer);
const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'AUD service listening'));

function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down AUD service');
  server.close(async (error) => {
    await consumer?.stop();
    await database.end();
    if (error) {
      logger.error({ err: error }, 'HTTP server shutdown failed');
      process.exitCode = 1;
    }
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
