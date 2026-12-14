import { Router } from 'express';
import { z } from 'zod';
import { TransferService } from '../../application/transfers/transfer-service.js';
import { requireAuthorization, type AuthorizationPort } from '../../application/auth/authorization.js';

const uuid = z.string().uuid();
const line = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('SERIALIZED_ITEM'), stockItemId: z.string().min(1).max(128) }).strict(),
  z.object({ kind: z.literal('BULK_PRODUCT'), productId: z.string().min(1).max(128), quantity: z.number().positive() }).strict(),
]);
const requestBody = z.object({ sourceLocationId: uuid, destinationLocationId: uuid, items: z.array(line).min(1).max(500) }).strict();
const decisionBody = z.object({ approve: z.boolean(), note: z.string().max(500).optional() }).strict();
const receiptBody = z.object({ items: z.array(z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('SERIALIZED_ITEM'), stockItemId: z.string().min(1).max(128), receivedQuantity: z.literal(1).optional() }).strict(),
  z.object({ kind: z.literal('BULK_PRODUCT'), productId: z.string().min(1).max(128), quantity: z.number().positive(), receivedQuantity: z.number().nonnegative() }).strict(),
])).min(1).max(500) }).strict();
const idempotencyKey = z.string().min(8).max(128);

export function transferRoutes(service: TransferService, auth: AuthorizationPort) {
  const router = Router();
  router.post('/', requireAuthorization(auth, 'transfer.request'), async (req, res, next) => {
    try {
      const body = requestBody.parse(req.body);
      const key = idempotencyKey.parse(req.header('idempotency-key'));
      const transfer = await service.request({ idempotencyKey: key, requesterId: req.principal!.subjectId, sourceLocationId: body.sourceLocationId, destinationLocationId: body.destinationLocationId, lines: body.items });
      res.status(201).json(transfer);
    } catch (error) { next(error); }
  });
  router.get('/:id', requireAuthorization(auth, 'transfer.read'), async (req, res, next) => {
    try { const id = uuid.parse(req.params.id); const transfer = await service.get(id); transfer ? res.json(transfer) : res.status(404).json({ error: { code: 'TRANSFER_NOT_FOUND', message: 'Transfer not found' } }); }
    catch (error) { next(error); }
  });
  router.post('/:id/decision', requireAuthorization(auth, 'transfer.decide'), async (req, res, next) => {
    try { const { approve, note } = decisionBody.parse(req.body); res.json(await service.decide(uuid.parse(req.params.id), req.principal!.subjectId, approve, note)); }
    catch (error) { next(error); }
  });
  router.post('/:id/dispatch', requireAuthorization(auth, 'transfer.dispatch'), async (req, res, next) => {
    try { const key = idempotencyKey.parse(req.header('idempotency-key')); res.json(await service.dispatch(uuid.parse(req.params.id), req.principal!.subjectId, key)); }
    catch (error) { next(error); }
  });
  router.post('/:id/receipt', requireAuthorization(auth, 'transfer.receive'), async (req, res, next) => {
    try {
      const key = idempotencyKey.parse(req.header('idempotency-key'));
      const body = receiptBody.parse(req.body);
      res.json(await service.receive(uuid.parse(req.params.id), req.principal!.subjectId, key, body.items));
    } catch (error) { next(error); }
  });
  router.post('/:id/review-resolution', requireAuthorization(auth, 'transfer.decide'), async (req, res, next) => {
    try { const { note } = z.object({ note: z.string().trim().min(1).max(500) }).strict().parse(req.body); res.json(await service.resolveReview(uuid.parse(req.params.id), req.principal!.subjectId, note)); }
    catch (error) { next(error); }
  });
  return router;
}
