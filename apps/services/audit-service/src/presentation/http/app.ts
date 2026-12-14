import express, { type ErrorRequestHandler } from 'express';
import pinoHttpImport from 'pino-http';
import type { Logger } from 'pino';
import { ZodError } from 'zod';
import type { HealthReport } from '../../domain/health.js';
import { AuditService } from '../../application/audit-service.js';
import { UnconfiguredAuthorizationAdapter, type AuthorizationPort } from '../../application/authorization.js';
import { auditRoutes } from './audit-routes.js';

export interface DatabaseHealthCheck {
  check(): Promise<void>;
}
export interface IntegrationHealthCheck { check(): Promise<void> }

export function createApp(
  logger: Logger,
  database: DatabaseHealthCheck,
  audit?: AuditService,
  authorization: AuthorizationPort = new UnconfiguredAuthorizationAdapter(),
  eventBroker?: IntegrationHealthCheck,
) {
  const app = express();
  app.disable('x-powered-by');
  const pinoHttp = pinoHttpImport as unknown as (options: { logger: Logger }) => express.RequestHandler;
  app.use(pinoHttp({ logger }));
  app.use(express.json({ limit: '64kb' }));

  app.get('/health/live', (_request, response) => response.status(200).json({ status: 'ok' }));
  app.get('/health/ready', async (_request, response, next) => {
    try {
      await database.check();
      const checks: HealthReport['checks'] = { database: 'ok', iam: 'unavailable', eventBroker: 'unavailable' };
      try { if (!authorization.check) throw new Error('IAM readiness is not configured'); await authorization.check(); checks.iam = 'ok'; } catch { /* readiness stays fail-closed */ }
      try { if (!eventBroker) throw new Error('event broker is not configured'); await eventBroker.check(); checks.eventBroker = 'ok'; } catch { /* readiness stays fail-closed */ }
      const ready = Object.values(checks).every((state) => state === 'ok');
      const report: HealthReport = { status: ready ? 'ok' : 'unavailable', checks };
      response.status(ready ? 200 : 503).json(report);
    } catch (error) {
      next(error);
    }
  });
  if (audit) app.use('/audit-events', auditRoutes(audit, authorization));
  app.get('/', (_request, response) => response.status(200).json({ service: 'AUD', status: 'running' }));
  app.use((_request, response) => response.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } }));

  const errors: ErrorRequestHandler = (error, _request, response, _next) => {
    logger.error({ err: error }, 'Request failed');
    if (error instanceof ZodError) return response.status(400).json({ error: { code: 'INVALID_REQUEST', message: 'Request validation failed' } });
    if (error instanceof Error && error.message === 'IAM integration is not configured') return response.status(503).json({ error: { code: 'IAM_UNAVAILABLE', message: 'Authorization integration is not configured' } });
    if (error instanceof Error && error.message === 'Audit access denied') return response.status(403).json({ error: { code: 'FORBIDDEN', message: 'The caller is not authorized for this audit operation' } });
    if (error instanceof Error && error.message === 'Audit integrity verification requires global site scope') return response.status(403).json({ error: { code: 'GLOBAL_SCOPE_REQUIRED', message: 'Integrity verification requires an IAM-approved global scope' } });
    if (error instanceof Error && error.message === 'Authenticated source service is missing') return response.status(403).json({ error: { code: 'FORBIDDEN', message: 'An authenticated source service is required' } });
    if (error instanceof Error && error.name === 'DuplicateAuditEventError') return response.status(409).json({ error: { code: 'EVENT_ID_CONFLICT', message: 'Event ID was already used for different event data' } });
    response.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Service is unavailable' } });
  };
  app.use(errors);
  return app;
}
