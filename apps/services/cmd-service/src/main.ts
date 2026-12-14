import pino from 'pino';
import { PrismaClient } from '@prisma/client';
import { createApp } from './presentation/app.js';
import { RequestService, type StockIssuePort } from './application/request-service.js';
import { PrismaRequestRepository } from './infrastructure/repository.js';

const env = { mode: process.env.NODE_ENV ?? 'development', port: Number(process.env.PORT ?? 3020), level: process.env.LOG_LEVEL ?? 'info', demoAuth: process.env.DEMO_AUTH_ENABLED === 'true', stockAdapter: process.env.STOCK_ADAPTER ?? 'unconfigured' };
if (env.demoAuth && env.mode !== 'development') throw new Error('DEMO_AUTH_ENABLED is development-only');
if (env.stockAdapter === 'mock' && env.mode !== 'development') throw new Error('Mock Stock Management adapter is development-only');
const logger = pino({ level: env.level });
const database = new PrismaClient();
const stock: StockIssuePort = env.stockAdapter === 'mock'
  ? { issue: async () => ({ movementId: `demo-${crypto.randomUUID()}` }) }
  : { issue: async () => { throw new Error('Stock Management integration is not configured'); } };
const service = new RequestService(new PrismaRequestRepository(database), stock);
const app = createApp(logger, service, env.demoAuth, async () => { await database.$queryRaw`SELECT 1`; });
const server = app.listen(env.port, () => logger.info({ port: env.port }, 'CMD service listening'));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => server.close(async () => { await database.$disconnect(); }));
