import { Router, type Request } from 'express';
import { z } from 'zod';
import { AuditService } from '../../application/audit-service.js';
import type { AuditOperation, AuthorizationPort } from '../../application/authorization.js';

const eventSchema = z.object({
  eventId: z.string().trim().min(1).max(128),
  actorId: z.string().trim().min(1).max(128),
  action: z.string().trim().min(1).max(128),
  recordType: z.string().trim().min(1).max(128),
  recordId: z.string().trim().min(1).max(128),
  siteId: z.string().trim().min(1).max(64).optional(),
  occurredAt: z.string().datetime({ offset: true }).transform((value) => new Date(value)),
  outcome: z.string().trim().min(1).max(32),
}).strict();

const searchSchema = z.object({
  afterSequence: z.string().regex(/^[0-9]+$/).transform(BigInt).optional(),
  from: z.string().datetime({ offset: true }).transform((value) => new Date(value)).optional(),
  to: z.string().datetime({ offset: true }).transform((value) => new Date(value)).optional(),
  actorId: z.string().trim().min(1).max(128).optional(),
  action: z.string().trim().min(1).max(128).optional(),
  recordType: z.string().trim().min(1).max(128).optional(),
  recordId: z.string().trim().min(1).max(128).optional(),
  siteId: z.string().trim().min(1).max(64).optional(),
  sourceService: z.string().trim().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
}).strict().refine((value) => !value.from || !value.to || value.from <= value.to, {
  message: 'from must be earlier than or equal to to',
  path: ['from'],
});

function serialize(record: Awaited<ReturnType<AuditService['list']>>[number]) {
  return { ...record, sequence: record.sequence.toString() };
}

async function authorize(request: Request, authorization: AuthorizationPort, operation: AuditOperation) {
  const caller = await authorization.authorize(request, operation);
  if (!caller) throw new Error('Audit access denied');
  return caller;
}

export function auditRoutes(service: AuditService, authorization: AuthorizationPort): Router {
  const router = Router();

  router.post('/', async (request, response, next) => {
    try {
      const caller = await authorize(request, authorization, 'ingest');
      if (!caller.sourceService) throw new Error('Authenticated source service is missing');
      const event = eventSchema.parse(request.body);
      const result = await service.ingest(caller.sourceService, event);
      response.status(result.duplicate ? 200 : 201).json({
        event: serialize(result.record),
        duplicate: result.duplicate,
      });
    } catch (error) { next(error); }
  });

  router.get('/', async (request, response, next) => {
    try {
      const caller = await authorize(request, authorization, 'read');
      const filters = searchSchema.parse(request.query);
      const items = await service.list(filters, caller.siteScope);
      response.status(200).json({ items: items.map(serialize), nextAfterSequence: items.at(-1)?.sequence.toString() ?? null });
    } catch (error) { next(error); }
  });

  router.get('/integrity', async (request, response, next) => {
    try {
      await authorize(request, authorization, 'verify');
      response.status(200).json(await service.verifyIntegrity());
    } catch (error) { next(error); }
  });

  return router;
}
