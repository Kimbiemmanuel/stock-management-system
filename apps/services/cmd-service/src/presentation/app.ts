import express, { type ErrorRequestHandler } from 'express';
import type { Logger } from 'pino';
import pinoHttpImport from 'pino-http';
import { z, ZodError } from 'zod';
import { RequestService } from '../application/request-service.js';

const id = z.string().uuid();
const items = z.array(z.object({ productId: z.string().min(1).max(128), quantity: z.number().positive() }).strict()).min(1).max(500);
const roles: Record<string, { id: string; permissions: string[] }> = { 'demo-requester': { id: 'local-requester', permissions: ['request.create', 'request.read'] }, 'demo-manager': { id: 'local-manager', permissions: ['request.read', 'request.decide'] }, 'demo-storekeeper': { id: 'local-storekeeper', permissions: ['request.read', 'request.commit', 'request.execute'] } };

export function createApp(logger: Logger, service?: RequestService, allowDemoAuth = false, databaseCheck: () => Promise<void> = async () => { throw new Error('database unavailable'); }) {
  const app = express(); app.disable('x-powered-by');
  const pinoHttp = pinoHttpImport as unknown as (options: { logger: Logger }) => express.RequestHandler;
  app.use(pinoHttp({ logger })); app.use(express.json({ limit: '64kb' }));
  app.get('/', (_req, res) => res.status(200).json({
    service: 'CMD — Internal Orders',
    status: 'running',
    health: { live: '/health/live', ready: '/health/ready' },
    routes: { requests: '/internal-requests' },
    apiSpec: 'docs/api/cmd-openapi.yaml (repository file)',
  }));
  app.get('/health/live', (_req, res) => res.json({ status: 'ok' }));
  app.get('/health/ready', async (_req, res, next) => { try { await databaseCheck(); res.json({ status: 'ok' }); } catch (e) { next(e); } });
  if (service) {
    const protectedBy = (permission: string, handler: express.RequestHandler): express.RequestHandler => (req, res, next) => {
      if (!allowDemoAuth) { res.status(503).json({ error: { code: 'IAM_UNAVAILABLE', message: 'IAM integration is not configured' } }); return; }
      const identity = roles[(req.header('authorization') ?? '').replace(/^Bearer\s+/i, '')];
      if (!identity) { res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Authentication required' } }); return; }
      if (!identity.permissions.includes(permission)) { res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Permission denied' } }); return; }
      res.locals.principal = identity; handler(req, res, next);
    };
    app.post('/internal-requests', protectedBy('request.create', async (req, res, next) => { try { const body = z.object({ departmentId: z.string().min(1).max(128), items }).strict().parse(req.body); const key = z.string().min(8).max(128).parse(req.header('idempotency-key')); res.status(201).json(await service.create({ key, requesterId: res.locals.principal.id, ...body })); } catch (e) { next(e); } }));
    app.get('/internal-requests/:id', protectedBy('request.read', async (req, res, next) => { try { const record = await service.get(id.parse(req.params.id)); record ? res.json(record) : res.status(404).json({ error: { code: 'REQUEST_NOT_FOUND', message: 'Internal request not found' } }); } catch (e) { next(e); } }));
    app.post('/internal-requests/:id/decision', protectedBy('request.decide', async (req, res, next) => { try { const b = z.object({ approve: z.boolean(), note: z.string().max(500).optional() }).strict().parse(req.body); res.json(await service.decide(id.parse(req.params.id), res.locals.principal.id, b.approve, b.note)); } catch (e) { next(e); } }));
    app.post('/internal-requests/:id/commitment', protectedBy('request.commit', async (req, res, next) => { try { const b = z.object({ note: z.string().max(500).optional() }).strict().parse(req.body); res.json(await service.commit(id.parse(req.params.id), res.locals.principal.id, b.note)); } catch (e) { next(e); } }));
    app.post('/internal-requests/:id/execute', protectedBy('request.execute', async (req, res, next) => { try { const operationId = z.string().min(8).max(128).parse(req.header('idempotency-key')); res.json(await service.execute(id.parse(req.params.id), res.locals.principal.id, operationId)); } catch (e) { next(e); } }));
  }
  app.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } }));
  const errors: ErrorRequestHandler = (error, _req, res, _next) => { logger.error({ err: error }, 'Request failed'); if (error instanceof ZodError) return res.status(400).json({ error: { code: 'INVALID_REQUEST', message: 'Request validation failed' } }); if (error instanceof Error && ['Internal request not found'].includes(error.message)) return res.status(404).json({ error: { code: 'REQUEST_NOT_FOUND', message: error.message } }); if (error instanceof Error && error.message === 'Rejection reason is required') return res.status(400).json({ error: { code: 'REJECTION_REASON_REQUIRED', message: error.message } }); if (error instanceof Error && ['Department and at least one item are required', 'Requested quantities must be positive', 'Idempotency key was reused with a different request', 'Request status changed; reload and retry', 'Only committed requests may be executed'].includes(error.message)) return res.status(409).json({ error: { code: 'REQUEST_CONFLICT', message: error.message } }); res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Service is unavailable' } }); };
  app.use(errors); return app;
}
