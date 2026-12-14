import express, { type ErrorRequestHandler } from 'express';
import pinoHttpImport from 'pino-http';
import type { Logger } from 'pino';
import { ZodError } from 'zod';
import type { HealthReport } from '../../domain/health.js';
import { PreviewValuationUseCase } from '../../application/preview-valuation.js';
import { valuationRoutes } from './valuation-routes.js';

export interface DatabaseHealthCheck { check(): Promise<void> }

export function createApp(logger: Logger, database: DatabaseHealthCheck, preview?: PreviewValuationUseCase) {
  const app = express();
  app.disable('x-powered-by');
  const pinoHttp = pinoHttpImport as unknown as (options: { logger: Logger }) => express.RequestHandler;
  app.use(pinoHttp({ logger }));
  app.use(express.json({ limit: '64kb' }));
  app.get('/health/live', (_request, response) => response.status(200).json({ status: 'ok' }));
  app.get('/health/ready', async (_request, response, next) => {
    try {
      await database.check();
      const report: HealthReport = { status: 'ok', checks: { database: 'ok' } };
      response.status(200).json(report);
    } catch (error) { next(error); }
  });
  if (preview) app.use('/valuation', valuationRoutes(preview));
  app.get('/', (_request, response) => response.status(200).json({ service: 'ACC', status: 'running' }));
  app.use((_request, response) => response.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } }));
  const errors: ErrorRequestHandler = (error, _request, response, _next) => {
    logger.error({ err: error }, 'Request failed');
    if (error instanceof ZodError) return response.status(400).json({ error: { code: 'INVALID_REQUEST', message: 'Request validation failed' } });
    if (error instanceof Error && /cannot be negative|must be positive|requires an approved unit cost|zero quantity cannot/i.test(error.message)) {
      return response.status(422).json({ error: { code: 'INVALID_VALUATION_INPUT', message: error.message } });
    }
    response.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Service is unavailable' } });
  };
  app.use(errors);
  return app;
}
