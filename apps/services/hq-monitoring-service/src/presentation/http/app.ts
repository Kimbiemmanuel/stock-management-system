import express, { type ErrorRequestHandler } from 'express';
import pinoHttpImport from 'pino-http';
import type { Logger } from 'pino';
import { ZodError } from 'zod';
import { GetDashboardUseCase } from '../../application/get-dashboard.js';
import { UnconfiguredDashboardAuthorization, type DashboardAuthorizationPort } from '../../application/authorization.js';
import { dashboardRoutes } from './dashboard-routes.js';

export interface ReadinessCheck { check(): Promise<void> }

export function createApp(
  logger: Logger,
  readiness: ReadinessCheck,
  dashboard?: GetDashboardUseCase,
  authorization: DashboardAuthorizationPort = new UnconfiguredDashboardAuthorization(),
) {
  const app = express();
  app.disable('x-powered-by');
  const pinoHttp = pinoHttpImport as unknown as (options: { logger: Logger }) => express.RequestHandler;
  app.use(pinoHttp({ logger }));
  app.use(express.json({ limit: '64kb' }));
  app.get('/health/live', (_request, response) => response.status(200).json({ status: 'ok' }));
  app.get('/health/ready', async (_request, response, next) => {
    try {
      await readiness.check();
      response.status(200).json({ status: 'ok', checks: { iam: 'ok', sources: 'ok' } });
    } catch (error) { next(error); }
  });
  if (dashboard) app.use('/dashboard', dashboardRoutes(dashboard, authorization));
  app.get('/', (_request, response) => response.status(200).json({ service: 'HOD', status: 'running' }));
  app.use((_request, response) => response.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } }));
  const errors: ErrorRequestHandler = (error, _request, response, _next) => {
    logger.error({ err: error }, 'Request failed');
    if (error instanceof ZodError) return response.status(400).json({ error: { code: 'INVALID_REQUEST', message: 'Request validation failed' } });
    if (error instanceof Error && error.message === 'Dashboard access denied') return response.status(403).json({ error: { code: 'FORBIDDEN', message: 'Caller is not authorized for the dashboard' } });
    if (error instanceof Error && error.message === 'No authorized sites are available for this dashboard request') return response.status(403).json({ error: { code: 'NO_AUTHORIZED_SITES', message: error.message } });
    if (error instanceof Error && error.message === 'IAM integration is not configured') return response.status(503).json({ error: { code: 'IAM_UNAVAILABLE', message: 'Authorization integration is not configured' } });
    if (error instanceof Error && error.message === 'Source service integrations are not configured') return response.status(503).json({ error: { code: 'SOURCES_UNAVAILABLE', message: 'Dashboard source integrations are not configured' } });
    response.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Service is unavailable' } });
  };
  app.use(errors);
  return app;
}
