import pino from 'pino';
import { loadEnvironment } from './config/env.js';
import { createDatabaseClient } from './infrastructure/database/prisma.js';
import { createApp } from './presentation/http/app.js';
import { PrismaLocationRepository } from './infrastructure/database/location-repository.js';
import { LocationService } from './application/locations/location-service.js';
import { PrismaTransferRepository } from './infrastructure/database/transfer-repository.js';
import { TransferService } from './application/transfers/transfer-service.js';
import { DevelopmentStockLocationSafetyAdapter, DevelopmentStockMovementAdapter, RestStockLocationSafetyAdapter, RestStockMovementAdapter, UnconfiguredStockLocationSafetyAdapter, UnconfiguredStockMovementAdapter } from './infrastructure/stock/stock-movement-adapter.js';
import { PrismaLocationSafetyAdapter } from './infrastructure/database/location-safety.js';
import { PrismaTransferLocationAdapter } from './infrastructure/database/transfer-location-adapter.js';
import { DevelopmentIamAdapter, UnconfiguredIamAdapter } from './application/auth/authorization.js';

const env = loadEnvironment();
if (env.DEMO_AUTH_ENABLED === 'true' && env.NODE_ENV !== 'development') throw new Error('Demo IAM adapter is development-only');
if (env.STOCK_ADAPTER === 'mock' && env.NODE_ENV !== 'development') throw new Error('Mock Stock Management adapter is development-only');
const logger = pino({ level: env.LOG_LEVEL });
const database = createDatabaseClient();
const stock = env.STOCK_MANAGEMENT_BASE_URL && env.STOCK_MANAGEMENT_SERVICE_TOKEN
  ? new RestStockMovementAdapter(env.STOCK_MANAGEMENT_BASE_URL, env.STOCK_MANAGEMENT_SERVICE_TOKEN)
  : env.STOCK_ADAPTER === 'mock' ? new DevelopmentStockMovementAdapter() : new UnconfiguredStockMovementAdapter();
const transfers = new TransferService(new PrismaTransferRepository(database), stock, new PrismaTransferLocationAdapter(database));
const stockSafety = env.STOCK_MANAGEMENT_BASE_URL && env.STOCK_MANAGEMENT_SERVICE_TOKEN
  ? new RestStockLocationSafetyAdapter(env.STOCK_MANAGEMENT_BASE_URL, env.STOCK_MANAGEMENT_SERVICE_TOKEN)
  : env.STOCK_ADAPTER === 'mock' ? new DevelopmentStockLocationSafetyAdapter() : new UnconfiguredStockLocationSafetyAdapter();
const locationSafety = new PrismaLocationSafetyAdapter(database, stockSafety);
const authorization = env.DEMO_AUTH_ENABLED === 'true' ? new DevelopmentIamAdapter() : new UnconfiguredIamAdapter();
const app = createApp(logger, { check: () => database.$connect().then(() => database.$disconnect()) }, new LocationService(new PrismaLocationRepository(database), locationSafety), authorization, transfers);
const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'SIT service listening'));

async function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down SIT service');
  server.close(async (error) => {
    await database.$disconnect();
    if (error) { logger.error({ err: error }, 'HTTP server shutdown failed'); process.exitCode = 1; }
  });
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
