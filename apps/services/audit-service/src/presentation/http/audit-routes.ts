import { randomUUID } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { AuditService } from '../../application/audit-service.js';
import type { AuthorizationPort, AuditOperation } from '../../application/authorization.js';

const queryFields = z.object({
  afterSequence: z.string().regex(/^\d+$/).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  actorId: z.string().min(1).max(128).optional(),
  action: z.string().min(1).max(128).optional(),
  recordType: z.string().min(1).max(128).optional(),
  recordId: z.string().min(1).max(128).optional(),
  siteId: z.string().min(1).max(64).optional(),
  sourceService: z.string().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});
const querySchema = queryFields.refine((query) => !query.from || !query.to || query.from <= query.to, { message: 'from must be before or equal to to', path: ['from'] });

async function authorize(request: Request, auth: AuthorizationPort, operation: AuditOperation) {
  const caller = await auth.authorize(request, operation);
  if (!caller) throw new Error('Audit access denied');
  return caller;
}

function csvValue(value: unknown): string {
  let text = value instanceof Date ? value.toISOString() : String(value ?? '');
  if (/^[\s\u0000-\u001f]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function serialize(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, typeof value === 'bigint' ? value.toString() : value]));
}

export function auditRoutes(service: AuditService, authorization: AuthorizationPort): Router {
  const router = Router();

  router.get('/', async (request, response, next) => {
    try {
      const caller = await authorize(request, authorization, 'audit:read');
      const parsed = querySchema.parse(request.query);
      const filters = {
        ...(parsed.afterSequence ? { afterSequence: BigInt(parsed.afterSequence) } : {}),
        ...(parsed.from ? { from: new Date(parsed.from) } : {}), ...(parsed.to ? { to: new Date(parsed.to) } : {}),
        ...(parsed.actorId ? { actorId: parsed.actorId } : {}), ...(parsed.action ? { action: parsed.action } : {}),
        ...(parsed.recordType ? { recordType: parsed.recordType } : {}), ...(parsed.recordId ? { recordId: parsed.recordId } : {}),
        ...(parsed.siteId ? { siteId: parsed.siteId } : {}), ...(parsed.sourceService ? { sourceService: parsed.sourceService } : {}),
        limit: parsed.limit,
      };
      const items = await service.list(filters, caller.siteScope);
      response.status(200).json({ items: items.map((item) => serialize(item as unknown as Record<string, unknown>)) });
    } catch (error) { next(error); }
  });

  router.get('/integrity', async (request, response, next) => {
    try {
      const caller = await authorize(request, authorization, 'audit:verify');
      if (caller.siteScope !== 'all') throw new Error('Audit integrity verification requires global site scope');
      response.status(200).json(await service.verifyIntegrity());
    } catch (error) { next(error); }
  });

  router.get('/export', async (request, response, next) => {
    try {
      const caller = await authorize(request, authorization, 'audit:export');
      const parsed = queryFields.omit({ limit: true }).extend({ format: z.enum(['json', 'csv']).default('json') })
        .refine((query) => !query.from || !query.to || query.from <= query.to, { message: 'from must be before or equal to to', path: ['from'] })
        .parse(request.query);
      const result = await service.export({
        ...(parsed.afterSequence ? { afterSequence: BigInt(parsed.afterSequence) } : {}),
        ...(parsed.from ? { from: new Date(parsed.from) } : {}),
        ...(parsed.to ? { to: new Date(parsed.to) } : {}),
        ...(parsed.actorId ? { actorId: parsed.actorId } : {}), ...(parsed.action ? { action: parsed.action } : {}),
        ...(parsed.recordType ? { recordType: parsed.recordType } : {}), ...(parsed.recordId ? { recordId: parsed.recordId } : {}),
        ...(parsed.siteId ? { siteId: parsed.siteId } : {}), ...(parsed.sourceService ? { sourceService: parsed.sourceService } : {}),
        limit: 200,
      }, caller.siteScope);
      const exportId = randomUUID();
      response.setHeader('x-audit-export-id', exportId);
      if (caller.principalId) await service.ingest('AUD', {
        schemaVersion: '1.0.0', eventId: `audit-export-${exportId}`, actorId: caller.principalId,
        action: 'AUDIT_EXPORT', recordType: 'audit-export', recordId: exportId,
        ...(parsed.siteId ? { siteId: parsed.siteId } : {}), occurredAt: new Date(), outcome: 'SUCCESS',
      });
      const data = result.items.map((item) => serialize(item as unknown as Record<string, unknown>));
      response.setHeader('x-export-truncated', String(result.truncated));
      if (parsed.format === 'csv') {
        const columns = ['sequence','eventId','sourceService','actorId','action','recordType','recordId','siteId','occurredAt','outcome','previousHash','entryHash','ingestedAt'];
        response.type('text/csv').status(200).send([columns.map(csvValue).join(','), ...data.map((row) => columns.map((key) => csvValue(row[key])).join(','))].join('\r\n'));
      } else response.status(200).json({ exportId, truncated: result.truncated, items: data });
    } catch (error) { next(error); }
  });
  return router;
}
