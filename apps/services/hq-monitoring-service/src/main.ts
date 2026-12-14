import pino from 'pino';
import { loadEnvironment } from './config/env.js';
import { UnconfiguredDashboardAuthorization } from './application/authorization.js';
import { UnconfiguredDashboardSource } from './application/dashboard-source.js';
import { GetDashboardUseCase } from './application/get-dashboard.js';
import { createApp } from './presentation/http/app.js';

const env = loadEnvironment();
const logger = pino({ level: env.LOG_LEVEL });
const authorization = new UnconfiguredDashboardAuthorization();
const sources = new UnconfiguredDashboardSource();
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
