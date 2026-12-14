import pino from 'pino';
import { loadEnvironment } from './config/env.js';
import { UnconfiguredDashboardAuthorization } from './application/authorization.js';
import { UnconfiguredDashboardSource } from './application/dashboard-source.js';
import { GetDashboardUseCase } from './application/get-dashboard.js';
import { HttpDashboardAuthorization } from './infrastructure/iam/http-dashboard-authorization.js';
import { HttpDashboardSource } from './infrastructure/sources/http-dashboard-source.js';
import { createApp } from './presentation/http/app.js';

const env = loadEnvironment();
const logger = pino({ level: env.LOG_LEVEL });
const authorization = env.IAM_AUTHORIZATION_URL && env.IAM_SERVICE_CREDENTIAL
  ? new HttpDashboardAuthorization({
    decisionUrl: env.IAM_AUTHORIZATION_URL,
    serviceCredential: env.IAM_SERVICE_CREDENTIAL,
    timeoutMs: env.INTEGRATION_TIMEOUT_MS,
  })
  : new UnconfiguredDashboardAuthorization();
const sourceUrls = env.STK_BASE_URL && env.INV_BASE_URL && env.SIT_BASE_URL && env.CMD_BASE_URL
  ? { STK: env.STK_BASE_URL, INV: env.INV_BASE_URL, SIT: env.SIT_BASE_URL, CMD: env.CMD_BASE_URL }
  : undefined;
const sources = sourceUrls && env.SOURCE_SERVICE_CREDENTIAL
  ? new HttpDashboardSource(sourceUrls, env.SOURCE_SERVICE_CREDENTIAL, env.INTEGRATION_TIMEOUT_MS, logger)
  : new UnconfiguredDashboardSource();
const app = createApp(logger, {
  check: async () => { await authorization.check(); await sources.check(); },
}, new GetDashboardUseCase(sources), authorization);
const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'HOD service listening'));

function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down HOD service');
  server.close((error) => {
    if (error) {
      logger.error({ err: error }, 'HTTP server shutdown failed');
      process.exitCode = 1;
    }
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
