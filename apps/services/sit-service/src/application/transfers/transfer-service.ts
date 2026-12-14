import { randomUUID } from 'node:crypto';

export type TransferStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'IN_TRANSIT' | 'REVIEW' | 'RECEIVED';
export type TransferLineInput =
  | { kind: 'SERIALIZED_ITEM'; stockItemId: string }
  | { kind: 'BULK_PRODUCT'; productId: string; quantity: number };
export interface TransferRecord {
  id: string; idempotencyKey: string; requesterId: string; sourceLocationId: string; destinationLocationId: string;
  status: TransferStatus; lines: TransferLineInput[]; history: Array<{ fromStatus: TransferStatus | null; toStatus: TransferStatus; actorId: string; at: Date; note?: string }>;
  dispatchOperationId?: string | null; receiptOperationId?: string | null;
}
export interface TransferRepository {
  findByIdempotencyKey(key: string): Promise<TransferRecord | null>;
  findById(id: string): Promise<TransferRecord | null>;
  create(record: TransferRecord): Promise<TransferRecord>;
  transition(id: string, from: TransferStatus, to: TransferStatus, actorId: string, note?: string, receivedLines?: Array<TransferLineInput & { receivedQuantity?: number }>): Promise<TransferRecord>;
}
export interface StockMovementPort {
  dispatch(input: { transferId: string; operationId: string; sourceLocationId: string; destinationLocationId: string; lines: TransferLineInput[] }): Promise<{ movementId: string }>;
  receive(input: { transferId: string; operationId: string; sourceLocationId: string; destinationLocationId: string; lines: Array<TransferLineInput & { receivedQuantity?: number }> }): Promise<{ movementId: string; discrepancy: boolean }>;
}
export interface TransferLocationPort { isActiveLocation(locationId: string): Promise<boolean> }

export class TransferService {
  constructor(private readonly repository: TransferRepository, private readonly stock: StockMovementPort, private readonly locations: TransferLocationPort) {}
  get(id: string) { return this.repository.findById(id); }
  async request(input: { idempotencyKey: string; requesterId: string; sourceLocationId: string; destinationLocationId: string; lines: TransferLineInput[] }) {
    const prior = await this.repository.findByIdempotencyKey(input.idempotencyKey);
    if (prior) {
      const sameLines = JSON.stringify(prior.lines) === JSON.stringify(input.lines);
      if (!sameLines || prior.requesterId !== input.requesterId || prior.sourceLocationId !== input.sourceLocationId || prior.destinationLocationId !== input.destinationLocationId) throw new Error('Idempotency key was reused with a different transfer');
      return prior;
    }
    if (input.sourceLocationId === input.destinationLocationId) throw new Error('Transfer locations must be different');
    if (!(await this.locations.isActiveLocation(input.sourceLocationId)) || !(await this.locations.isActiveLocation(input.destinationLocationId))) throw new Error('Source and destination must be active locations');
    if (!input.lines.length) throw new Error('Transfer requires at least one item');
    for (const line of input.lines) if (line.kind === 'BULK_PRODUCT' && (!Number.isFinite(line.quantity) || line.quantity <= 0)) throw new Error('Bulk quantity must be positive');
    const record: TransferRecord = { id: randomUUID(), idempotencyKey: input.idempotencyKey, requesterId: input.requesterId, sourceLocationId: input.sourceLocationId, destinationLocationId: input.destinationLocationId, status: 'PENDING_APPROVAL', lines: input.lines, history: [{ fromStatus: null, toStatus: 'PENDING_APPROVAL', actorId: input.requesterId, at: new Date() }] };
    return this.repository.create(record);
  }
  async decide(id: string, actorId: string, approve: boolean, note?: string) {
    const transfer = await this.repository.findById(id);
    if (!transfer) throw new Error('Transfer not found');
    if (transfer.requesterId === actorId) throw new Error('Requester cannot approve or reject their own transfer');
    return this.repository.transition(id, 'PENDING_APPROVAL', approve ? 'APPROVED' : 'REJECTED', actorId, note);
  }
  async dispatch(id: string, actorId: string, operationId: string) {
    const transfer = await this.repository.findById(id);
    if (!transfer) throw new Error('Transfer not found');
    if (transfer.status === 'IN_TRANSIT' && transfer.dispatchOperationId === operationId) return transfer;
    if (transfer.status !== 'APPROVED') throw new Error('Only approved transfers can be dispatched');
    await this.stock.dispatch({ transferId: id, operationId, sourceLocationId: transfer.sourceLocationId, destinationLocationId: transfer.destinationLocationId, lines: transfer.lines });
    return this.repository.transition(id, 'APPROVED', 'IN_TRANSIT', actorId, `operation ${operationId} - stock movement confirmed`);
  }
  async receive(id: string, actorId: string, operationId: string, lines: Array<TransferLineInput & { receivedQuantity?: number }>) {
    const transfer = await this.repository.findById(id);
    if (!transfer) throw new Error('Transfer not found');
    if (['RECEIVED', 'REVIEW'].includes(transfer.status) && transfer.receiptOperationId === operationId) return transfer;
    if (transfer.status !== 'IN_TRANSIT') throw new Error('Only in-transit transfers can be received');
    const lineKey = (line: TransferLineInput) => line.kind === 'SERIALIZED_ITEM' ? `serial:${line.stockItemId}` : `bulk:${line.productId}`;
    const requested = new Map(transfer.lines.map((line) => [lineKey(line), line]));
    const seen = new Set<string>();
    for (const line of lines) {
      const key = lineKey(line); const original = requested.get(key);
      if (!original || seen.has(key)) throw new Error('Receipt contains an unknown or duplicate transfer item');
      seen.add(key);
      if (line.kind === 'BULK_PRODUCT' && original.kind === 'BULK_PRODUCT' && (line.receivedQuantity === undefined || line.receivedQuantity > original.quantity)) throw new Error('Received quantity must not exceed requested quantity');
    }
    const result = await this.stock.receive({ transferId: id, operationId, sourceLocationId: transfer.sourceLocationId, destinationLocationId: transfer.destinationLocationId, lines });
    return this.repository.transition(id, 'IN_TRANSIT', result.discrepancy ? 'REVIEW' : 'RECEIVED', actorId, `operation ${operationId} - stock receipt confirmed; movement ${result.movementId}`, lines);
  }

  async resolveReview(id: string, actorId: string, note: string) {
    const transfer = await this.repository.findById(id);
    if (!transfer) throw new Error('Transfer not found');
    if (transfer.status !== 'REVIEW') throw new Error('Only transfers under review can be resolved');
    if (!note.trim()) throw new Error('Review resolution note is required');
    return this.repository.transition(id, 'REVIEW', 'RECEIVED', actorId, `review resolved: ${note.trim()}`);
  }
}
