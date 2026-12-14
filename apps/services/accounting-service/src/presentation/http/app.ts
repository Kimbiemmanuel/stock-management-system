import express, { type ErrorRequestHandler } from 'express';
import pinoHttpImport from 'pino-http';
import type { Logger } from 'pino';
import { ZodError } from 'zod';
import type { HealthReport } from '../../domain/health.js';
import { PreviewValuationUseCase } from '../../application/preview-valuation.js';
import { GetProductValuation } from '../../application/get-product-valuation.js';
import { valuationRoutes } from './valuation-routes.js';
import { valuationReadRoutes } from './valuation-read-routes.js';

export interface ReadinessCheck { check(): Promise<Record<string, string>> }

export function createApp(logger: Logger, readiness: ReadinessCheck, preview?: PreviewValuationUseCase, valuationRead?: GetProductValuation) {
  const app = express();
  app.disable('x-powered-by');
  const pinoHttp = pinoHttpImport as unknown as (options: { logger: Logger }) => express.RequestHandler;
  app.use(pinoHttp({ logger }));
  app.use(express.json({ limit: '64kb' }));
  app.get('/health/live', (_request, response) => response.status(200).json({ status: 'ok' }));
  app.get('/health/ready', async (_request, response, next) => {
    try {
      const checks = await readiness.check();
      const report: HealthReport = { status: 'ok', checks };
      response.status(200).json(report);
    } catch (error) { next(error); }
  });
  if (preview) app.use('/valuation', valuationRoutes(preview));
  if (valuationRead) app.use('/v1', valuationReadRoutes(valuationRead));
  app.get('/', (_request, response) => response.status(200).json({ service: 'ACC', status: 'running' }));
  app.use((_request, response) => response.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } }));
  const errors: ErrorRequestHandler = (error, _request, response, _next) => {
    logger.error({ err: error }, 'Request failed');
    if (error instanceof ZodError) return response.status(400).json({ error: { code: 'INVALID_REQUEST', message: 'Request validation failed' } });
    if (error instanceof Error && /cannot be negative|must be positive|requires an approved unit cost|zero quantity cannot/i.test(error.message)) {
      return response.status(422).json({ error: { code: 'INVALID_VALUATION_INPUT', message: error.message } });
    }
    if (error instanceof Error && error.message === 'Accounting access denied') return response.status(403).json({ error: { code: 'FORBIDDEN', message: 'Caller is not authorized for this accounting site' } });
    if (error instanceof Error && (error.message === 'Currency policy is not configured' || error.message.startsWith('No approved currency scale is configured'))) return response.status(503).json({ error: { code: 'CURRENCY_POLICY_UNAVAILABLE', message: 'The approved currency formatting policy is unavailable' } });
    if (error instanceof Error && error.message.startsWith('IAM ')) return response.status(503).json({ error: { code: 'IAM_UNAVAILABLE', message: 'Authorization service is unavailable' } });
    if (error instanceof Error && error.message === 'IAM integration is not configured') return response.status(503).json({ error: { code: 'IAM_UNAVAILABLE', message: 'Authorization integration is not configured' } });
    response.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Service is unavailable' } });
  };
  app.use(errors);
  return app;
}
