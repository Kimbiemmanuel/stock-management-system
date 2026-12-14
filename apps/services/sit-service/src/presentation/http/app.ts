import express, { type ErrorRequestHandler } from 'express';
import pinoHttpImport from 'pino-http';
import type { Logger } from 'pino';
import type { DatabaseHealthCheck } from '../../infrastructure/database/health-check.js';
import type { HealthReport } from '../../domain/health.js';
import { ZodError } from 'zod';
import { LocationService } from '../../application/locations/location-service.js';
import { locationRoutes } from './location-routes.js';
import { Prisma } from '@prisma/client';
import { UnconfiguredIamAdapter, type AuthorizationPort } from '../../application/auth/authorization.js';
import { TransferService } from '../../application/transfers/transfer-service.js';
import { transferRoutes } from './transfer-routes.js';

export function createApp(logger: Logger, database: DatabaseHealthCheck, locations?: LocationService, authorization: AuthorizationPort = new UnconfiguredIamAdapter(), transfers?: TransferService) {
  const app = express();
  app.disable('x-powered-by');
  const pinoHttp = pinoHttpImport as unknown as (options: { logger: Logger }) => express.RequestHandler;
  app.use(pinoHttp({ logger }));
  app.use(express.json({ limit: '64kb' }));
  app.get('/', (_req, res) => res.status(200).json({
    service: 'SIT — Sites and Transfers',
    status: 'running',
    health: { live: '/health/live', ready: '/health/ready' },
    routes: { locations: '/locations', transfers: '/transfers' },
    apiSpec: 'docs/api/sit-openapi.yaml (repository file)',
  }));
  app.get('/health/live', (_req, res) => res.status(200).json({ status: 'ok' }));
  app.get('/health/ready', async (_req, res, next) => {
    try {
      await database.check();
      const report: HealthReport = { status: 'ok', checks: { database: 'ok' } };
      res.status(200).json(report);
    } catch (error) { next(error); }
  });
  if (locations) app.use('/locations', locationRoutes(locations, authorization));
  if (transfers) app.use('/transfers', transferRoutes(transfers, authorization));
  app.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } }));
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    logger.error({ err: error }, 'Request failed');
    if (error instanceof ZodError) return res.status(400).json({ error: { code: 'INVALID_REQUEST', message: 'Request validation failed' } });
    if (error instanceof Error && error.message === 'IAM adapter is not configured') return res.status(503).json({ error: { code: 'IAM_UNAVAILABLE', message: 'Authorization service is not configured' } });
    if (error instanceof Error && error.message === 'STK safety check is not configured') return res.status(503).json({ error: { code: 'STK_UNAVAILABLE', message: 'Stock safety check is not configured' } });
    if (error instanceof Error && error.message === 'Location has stock or active transfers') return res.status(409).json({ error: { code: 'LOCATION_IN_USE', message: error.message } });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return res.status(409).json({ error: { code: 'LOCATION_DUPLICATE', message: 'A location with this name, type, and parent already exists' } });
    if (error instanceof Error && error.message === 'Parent location not found') return res.status(422).json({ error: { code: 'INVALID_PARENT', message: error.message } });
    if (error instanceof Error && error.message === 'Stock Management integration is not configured') return res.status(503).json({ error: { code: 'STOCK_MANAGEMENT_UNAVAILABLE', message: 'Stock Management integration is not configured' } });
    if (error instanceof Error && error.message === 'Requester cannot approve or reject their own transfer') return res.status(403).json({ error: { code: 'SELF_APPROVAL_FORBIDDEN', message: error.message } });
    if (error instanceof Error && error.message === 'Transfer not found') return res.status(404).json({ error: { code: 'TRANSFER_NOT_FOUND', message: error.message } });
    if (error instanceof Error && ['Transfer locations must be different', 'Transfer requires at least one item', 'Bulk quantity must be positive', 'Only approved transfers can be dispatched', 'Only in-transit transfers can be received', 'Transfer status changed; reload and retry', 'Idempotency key was reused with a different transfer', 'Receipt contains an unknown or duplicate transfer item', 'Received quantity must not exceed requested quantity', 'Only transfers under review can be resolved'].includes(error.message)) return res.status(409).json({ error: { code: 'TRANSFER_CONFLICT', message: error.message } });
    if (error instanceof Error && error.message === 'Source and destination must be active locations') return res.status(422).json({ error: { code: 'INVALID_TRANSFER_LOCATION', message: error.message } });
    if (error instanceof Error && error.message === 'Review resolution note is required') return res.status(400).json({ error: { code: 'INVALID_REVIEW_RESOLUTION', message: error.message } });
    res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Service is unavailable' } });
  };
  app.use(errors);
  return app;
}
