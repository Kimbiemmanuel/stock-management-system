import { PrismaClient } from '@prisma/client';
import type { RequestRecord, RequestRepository, RequestStatus } from '../application/request-service.js';

const include = { items: true, history: { orderBy: { occurredAt: 'asc' as const } } };
function map(row: any): RequestRecord { return { id: row.id, idempotencyKey: row.idempotencyKey, requesterId: row.requesterId, departmentId: row.departmentId, status: row.status, items: row.items.map((item: any) => ({ productId: item.productId, quantity: Number(item.requestedQty) })), history: row.history.map((h: any) => ({ fromStatus: h.fromStatus, toStatus: h.toStatus, actorId: h.actorId, note: h.note ?? undefined, occurredAt: h.occurredAt })) }; }

export class PrismaRequestRepository implements RequestRepository {
  constructor(private readonly prisma: PrismaClient) {}
  async byId(id: string) { const row = await this.prisma.internalRequest.findUnique({ where: { id }, include }); return row ? map(row) : null; }
  async byKey(key: string) { const row = await this.prisma.internalRequest.findUnique({ where: { idempotencyKey: key }, include }); return row ? map(row) : null; }
  async create(value: RequestRecord) {
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.internalRequest.create({ data: { id: value.id, idempotencyKey: value.idempotencyKey, requesterId: value.requesterId, departmentId: value.departmentId, items: { create: value.items.map((i) => ({ productId: i.productId, requestedQty: i.quantity })) }, history: { create: { toStatus: value.status, actorId: value.requesterId } } }, include });
      await tx.outboxEvent.create({ data: { eventType: 'cmd.internal-request.pending_approval.v1', aggregateId: created.id, payload: { requestId: created.id, status: 'PENDING_APPROVAL', actorId: value.requesterId, occurredAt: new Date().toISOString() } } });
      return created;
    });
    return map(row);
  }
  async transition(id: string, from: RequestStatus, to: RequestStatus, actorId: string, note?: string) {
    return this.prisma.$transaction(async (tx) => {
      const update = await tx.internalRequest.updateMany({ where: { id, status: from }, data: { status: to, ...(to === 'APPROVED' || to === 'REJECTED' ? { decisionActorId: actorId, decisionNote: note } : {}), ...(to === 'FULFILLED' ? { stockOperationId: note?.match(/operation ([\w-]+)/)?.[1] } : {}) } });
      if (update.count !== 1) throw new Error('Request status changed; reload and retry');
      await tx.requestHistory.create({ data: { requestId: id, fromStatus: from, toStatus: to, actorId, note } });
      await tx.outboxEvent.create({ data: { eventType: `cmd.internal-request.${to.toLowerCase()}.v1`, aggregateId: id, payload: { requestId: id, status: to, actorId, occurredAt: new Date().toISOString() } } });
      return map(await tx.internalRequest.findUniqueOrThrow({ where: { id }, include }));
    });
  }
}
