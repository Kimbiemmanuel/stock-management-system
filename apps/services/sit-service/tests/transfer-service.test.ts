import { describe, expect, it, vi } from 'vitest';
import { TransferService, type TransferRecord, type TransferRepository, type TransferStatus, type StockMovementPort } from '../src/application/transfers/transfer-service.js';

class MemoryTransfers implements TransferRepository {
  records = new Map<string, TransferRecord>();
  async findByIdempotencyKey(key: string) { return [...this.records.values()].find((record) => record.idempotencyKey === key) ?? null; }
  async findById(id: string) { return this.records.get(id) ?? null; }
  async create(record: TransferRecord) { this.records.set(record.id, record); return record; }
  async transition(id: string, from: TransferStatus, to: TransferStatus, actorId: string, note?: string, _receivedLines?: Array<TransferRecord['lines'][number] & { receivedQuantity?: number }>) {
    const record = this.records.get(id); if (!record || record.status !== from) throw new Error('Transfer status changed; reload and retry');
    record.status = to; record.history.push({ fromStatus: from, toStatus: to, actorId, at: new Date(), note });
    if (to === 'IN_TRANSIT') record.dispatchOperationId = note?.match(/operation ([\w-]+)/)?.[1];
    if (to === 'RECEIVED' || to === 'REVIEW') record.receiptOperationId = note?.match(/operation ([\w-]+)/)?.[1];
    return record;
  }
}

const bulk = { kind: 'BULK_PRODUCT' as const, productId: 'product-001', quantity: 4 };
const setup = (discrepancy = false) => {
  const repo = new MemoryTransfers();
  const stock: StockMovementPort = {
    dispatch: vi.fn(async () => ({ movementId: 'movement-out-1' })),
    receive: vi.fn(async () => ({ movementId: 'movement-in-1', discrepancy })),
  };
  return { repo, stock, service: new TransferService(repo, stock, { isActiveLocation: async () => true }) };
};

describe('TransferService', () => {
  it('supports both individual scanned items and bulk product quantities', async () => {
    const { service } = setup();
    const transfer = await service.request({ idempotencyKey: 'request-key-001', requesterId: 'user-a', sourceLocationId: 'source', destinationLocationId: 'destination', lines: [{ kind: 'SERIALIZED_ITEM', stockItemId: 'qr-item-001' }, bulk] });
    expect(transfer.status).toBe('PENDING_APPROVAL');
    expect(transfer.lines).toHaveLength(2);
  });
  it('returns the original transfer for a repeated request key', async () => {
    const { service } = setup();
    const input = { idempotencyKey: 'request-key-002', requesterId: 'user-a', sourceLocationId: 'source', destinationLocationId: 'destination', lines: [bulk] };
    const first = await service.request(input);
    const retry = await service.request(input);
    expect(retry.id).toBe(first.id);
    await expect(service.request({ ...input, destinationLocationId: 'other' })).rejects.toThrow('Idempotency key was reused with a different transfer');
  });
  it('blocks self-approval and advances only after stock movement confirmation', async () => {
    const { service, stock } = setup();
    const transfer = await service.request({ idempotencyKey: 'request-key-003', requesterId: 'user-a', sourceLocationId: 'source', destinationLocationId: 'destination', lines: [bulk] });
    await expect(service.decide(transfer.id, 'user-a', true)).rejects.toThrow('Requester cannot approve or reject their own transfer');
    await service.decide(transfer.id, 'manager-b', true);
    await service.dispatch(transfer.id, 'storekeeper-c', 'dispatch-key-003');
    expect(stock.dispatch).toHaveBeenCalledOnce();
    expect((await service.get(transfer.id))?.status).toBe('IN_TRANSIT');
  });
  it('does not mark transfer received before stock confirms receipt and routes discrepancy to review', async () => {
    const { service, stock } = setup(true);
    const transfer = await service.request({ idempotencyKey: 'request-key-004', requesterId: 'user-a', sourceLocationId: 'source', destinationLocationId: 'destination', lines: [bulk] });
    await service.decide(transfer.id, 'manager-b', true);
    await service.dispatch(transfer.id, 'storekeeper-c', 'dispatch-key-004');
    await service.receive(transfer.id, 'storekeeper-d', 'receipt-key-004', [{ ...bulk, receivedQuantity: 3 }]);
    expect(stock.receive).toHaveBeenCalledOnce();
    expect((await service.get(transfer.id))?.status).toBe('REVIEW');
  });
  it('rejects a transfer from a site to itself', async () => {
    const { service } = setup();
    await expect(service.request({ idempotencyKey: 'request-key-005', requesterId: 'user-a', sourceLocationId: 'same', destinationLocationId: 'same', lines: [bulk] })).rejects.toThrow('Transfer locations must be different');
  });
  it('requires both endpoints to be active SIT locations', async () => {
    const service = new TransferService(new MemoryTransfers(), setup().stock, { isActiveLocation: async (id) => id !== 'inactive' });
    await expect(service.request({ idempotencyKey: 'request-key-006', requesterId: 'user-a', sourceLocationId: 'inactive', destinationLocationId: 'destination', lines: [bulk] })).rejects.toThrow('Source and destination must be active locations');
  });
  it('requires a review note to resolve a discrepancy', async () => {
    const { service } = setup(true);
    const transfer = await service.request({ idempotencyKey: 'request-key-007', requesterId: 'user-a', sourceLocationId: 'source', destinationLocationId: 'destination', lines: [bulk] });
    await service.decide(transfer.id, 'manager-b', true); await service.dispatch(transfer.id, 'storekeeper-c', 'dispatch-key-007');
    await service.receive(transfer.id, 'storekeeper-d', 'receipt-key-007', [{ ...bulk, receivedQuantity: 3 }]);
    await expect(service.resolveReview(transfer.id, 'manager-b', '  ')).rejects.toThrow('Review resolution note is required');
    expect((await service.resolveReview(transfer.id, 'manager-b', 'Shortage reviewed')).status).toBe('RECEIVED');
  });
});
