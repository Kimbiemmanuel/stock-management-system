import pino from 'pino';
import { Pool } from 'pg';
import { loadEnvironment } from './config/env.js';
import { createApp } from './presentation/http/app.js';
import { PreviewValuationUseCase } from './application/preview-valuation.js';
import { ConsumeAccountingFact } from './application/consume-accounting-fact.js';
import { PostgresAccountingRepository } from './infrastructure/database/postgres-accounting-repository.js';
import { RabbitAccountingConsumer } from './infrastructure/broker/rabbit-accounting-consumer.js';
import { HttpAccountingAuthorization } from './infrastructure/iam/http-accounting-authorization.js';
import { UnconfiguredAccountingAuthorization } from './application/authorization.js';
import { CurrencyPolicy } from './application/currency-policy.js';
import { GetProductValuation } from './application/get-product-valuation.js';

const env = loadEnvironment();
const logger = pino({ level: env.LOG_LEVEL });
const pool = env.DATABASE_URL ? new Pool({
  connectionString: env.DATABASE_URL,
  application_name: 'acc-service',
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 3_000,
}) : undefined;
const repository = pool ? new PostgresAccountingRepository(pool) : undefined;
const authorization = env.IAM_AUTHORIZATION_URL && env.IAM_SERVICE_CREDENTIAL
  ? new HttpAccountingAuthorization({ decisionUrl: env.IAM_AUTHORIZATION_URL, serviceCredential: env.IAM_SERVICE_CREDENTIAL, timeoutMs: 3_000 })
  : new UnconfiguredAccountingAuthorization();
const currencyPolicy = CurrencyPolicy.fromEnvironment(env.CURRENCY_SCALES_JSON, env.CURRENCY_ROUNDING_MODE);
const eventConsumer = repository && env.RABBITMQ_URL
  ? new RabbitAccountingConsumer({
    url: env.RABBITMQ_URL,
    exchange: env.ACCOUNTING_EVENTS_EXCHANGE,
    queue: env.ACCOUNTING_EVENTS_QUEUE,
    retryExchange: env.ACCOUNTING_RETRY_EXCHANGE,
    deadLetterExchange: env.ACCOUNTING_DEAD_LETTER_EXCHANGE,
    maxRetries: env.ACCOUNTING_MAX_RETRIES,
    retryDelayMs: env.ACCOUNTING_RETRY_DELAY_MS,
  }, new ConsumeAccountingFact(repository), logger)
  : undefined;

if (eventConsumer) await eventConsumer.start();
const app = createApp(logger, {
  check: async () => {
    if (!repository) throw new Error('Accounting database is not configured');
    if (!eventConsumer) throw new Error('Accounting event broker is not configured');
    if (!currencyPolicy) throw new Error('Currency policy is not configured');
    await authorization.check();
    await repository.check();
    await eventConsumer.check();
    return { database: 'ok', broker: 'ok', iam: 'ok', valuation: 'ok' };
  },
}, new PreviewValuationUseCase(), repository ? new GetProductValuation(authorization, repository, currencyPolicy) : undefined);
const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'ACC service listening'));

function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down ACC service');
  server.close(async (error) => {
    await eventConsumer?.close();
    await pool?.end();
    if (error) {
      logger.error({ err: error }, 'HTTP server shutdown failed');
      process.exitCode = 1;
    }
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
