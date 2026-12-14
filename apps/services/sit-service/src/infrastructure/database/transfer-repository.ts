import { Prisma, PrismaClient } from '@prisma/client';
import type { TransferRecord, TransferRepository, TransferStatus } from '../../application/transfers/transfer-service.js';

const include = { items: true, history: { orderBy: { occurredAt: 'asc' as const } } };
function mapTransfer(row: any): TransferRecord {
  return {
    id: row.id, idempotencyKey: row.idempotencyKey, requesterId: row.requesterId,
    sourceLocationId: row.sourceLocationId, destinationLocationId: row.destinationLocationId,
    status: row.status,
    dispatchOperationId: row.dispatchOperationId, receiptOperationId: row.receiptOperationId,
    lines: row.items.map((item: any) => item.kind === 'SERIALIZED_ITEM'
      ? { kind: item.kind, stockItemId: item.stockItemId }
      : { kind: item.kind, productId: item.productId, quantity: Number(item.requestedQty) }),
    history: row.history.map((entry: any) => ({ fromStatus: entry.fromStatus, toStatus: entry.toStatus, actorId: entry.actorId, at: entry.occurredAt, note: entry.note ?? undefined })),
  };
}

export class PrismaTransferRepository implements TransferRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByIdempotencyKey(key: string) {
    const row = await this.prisma.transfer.findUnique({ where: { idempotencyKey: key }, include });
    return row ? mapTransfer(row) : null;
  }
  async findById(id: string) {
    const row = await this.prisma.transfer.findUnique({ where: { id }, include });
    return row ? mapTransfer(row) : null;
  }
  async create(record: TransferRecord) {
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.transfer.create({
        data: {
          id: record.id, idempotencyKey: record.idempotencyKey, requesterId: record.requesterId,
          sourceLocationId: record.sourceLocationId, destinationLocationId: record.destinationLocationId, status: 'PENDING_APPROVAL',
          items: { create: record.lines.map((line) => line.kind === 'SERIALIZED_ITEM'
            ? { kind: line.kind, stockItemId: line.stockItemId }
            : { kind: line.kind, productId: line.productId, requestedQty: new Prisma.Decimal(line.quantity) }) },
          history: { create: { toStatus: 'PENDING_APPROVAL', actorId: record.requesterId } },
        }, include,
      });
      await tx.outboxEvent.create({ data: { aggregateType: 'Transfer', aggregateId: created.id, eventType: 'sit.transfer.pending_approval.v1', payload: { transferId: created.id, status: 'PENDING_APPROVAL', actorId: record.requesterId, occurredAt: new Date().toISOString() } } });
      return created;
    });
    return mapTransfer(row);
  }
  async transition(id: string, from: TransferStatus, to: TransferStatus, actorId: string, note?: string, receivedLines?: Array<TransferRecord['lines'][number] & { receivedQuantity?: number }>) {
    return this.prisma.$transaction(async (tx) => {
      const update = await tx.transfer.updateMany({
        where: { id, status: from },
        data: {
          status: to,
          ...(to === 'APPROVED' || to === 'REJECTED' ? { decisionActorId: actorId, decisionNote: note } : {}),
          ...(to === 'IN_TRANSIT' && note ? { dispatchOperationId: note.match(/operation ([\w-]+)/)?.[1] } : {}),
          ...((to === 'RECEIVED' || to === 'REVIEW') && note ? { receiptOperationId: note.match(/operation ([\w-]+)/)?.[1] } : {}),
          ...(to === 'RECEIVED' || to === 'REVIEW' ? { receivedAt: new Date() } : {}),
          ...(to === 'IN_TRANSIT' ? { dispatchedAt: new Date() } : {}),
        },
      });
      if (update.count !== 1) throw new Error('Transfer status changed; reload and retry');
      if (receivedLines) {
        const current = await tx.transferItem.findMany({ where: { transferId: id } });
        for (const item of current) {
          const receipt = receivedLines.find((line) => line.kind === item.kind && (line.kind === 'SERIALIZED_ITEM' ? line.stockItemId === item.stockItemId : line.productId === item.productId));
          const quantity = item.kind === 'SERIALIZED_ITEM' ? (receipt ? 1 : 0) : (receipt?.kind === 'BULK_PRODUCT' ? receipt.receivedQuantity ?? 0 : 0);
          await tx.transferItem.update({ where: { id: item.id }, data: { receivedQty: new Prisma.Decimal(quantity) } });
        }
      }
      await tx.transferHistory.create({ data: { transferId: id, fromStatus: from, toStatus: to, actorId, note } });
      await tx.outboxEvent.create({ data: { aggregateType: 'Transfer', aggregateId: id, eventType: `sit.transfer.${to.toLowerCase()}.v1`, payload: { transferId: id, status: to, actorId, occurredAt: new Date().toISOString() } } });
      const row = await tx.transfer.findUniqueOrThrow({ where: { id }, include });
      return mapTransfer(row);
    });
  }
}
