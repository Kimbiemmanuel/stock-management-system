import { randomUUID } from 'node:crypto';

export type RequestStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'COMMITTED' | 'FULFILLED';
export interface RequestItemInput { productId: string; quantity: number }
export interface RequestRecord { id: string; idempotencyKey: string; requesterId: string; departmentId: string; status: RequestStatus; items: RequestItemInput[]; history: Array<{ fromStatus: RequestStatus | null; toStatus: RequestStatus; actorId: string; note?: string; occurredAt: Date }> }
export interface RequestRepository {
  byId(id: string): Promise<RequestRecord | null>;
  byKey(key: string): Promise<RequestRecord | null>;
  create(value: RequestRecord): Promise<RequestRecord>;
  transition(id: string, from: RequestStatus, to: RequestStatus, actorId: string, note?: string): Promise<RequestRecord>;
}
export interface StockIssuePort { issue(input: { requestId: string; operationId: string; departmentId: string; items: RequestItemInput[] }): Promise<{ movementId: string }> }

export class RequestService {
  constructor(private readonly repository: RequestRepository, private readonly stock: StockIssuePort) {}
  get(id: string) { return this.repository.byId(id); }
  async create(input: { key: string; requesterId: string; departmentId: string; items: RequestItemInput[] }) {
    const prior = await this.repository.byKey(input.key);
    if (prior) {
      if (prior.requesterId !== input.requesterId || prior.departmentId !== input.departmentId || JSON.stringify(prior.items) !== JSON.stringify(input.items)) throw new Error('Idempotency key was reused with a different request');
      return prior;
    }
    if (!input.departmentId.trim() || !input.items.length) throw new Error('Department and at least one item are required');
    if (input.items.some((item) => !Number.isFinite(item.quantity) || item.quantity <= 0)) throw new Error('Requested quantities must be positive');
    return this.repository.create({ id: randomUUID(), idempotencyKey: input.key, requesterId: input.requesterId, departmentId: input.departmentId, status: 'PENDING_APPROVAL', items: input.items, history: [{ fromStatus: null, toStatus: 'PENDING_APPROVAL', actorId: input.requesterId, occurredAt: new Date() }] });
  }
  async decide(id: string, actorId: string, approve: boolean, note?: string) {
    const current = await this.repository.byId(id);
    if (!current) throw new Error('Internal request not found');
    if (!approve && !note?.trim()) throw new Error('Rejection reason is required');
    return this.repository.transition(id, 'PENDING_APPROVAL', approve ? 'APPROVED' : 'REJECTED', actorId, note);
  }
  async commit(id: string, actorId: string, note?: string) {
    const current = await this.repository.byId(id);
    if (!current) throw new Error('Internal request not found');
    return this.repository.transition(id, 'APPROVED', 'COMMITTED', actorId, note ?? 'Storekeeper commitment recorded');
  }
  async execute(id: string, actorId: string, operationId: string) {
    const current = await this.repository.byId(id);
    if (!current) throw new Error('Internal request not found');
    if (current.status === 'FULFILLED' && current.history.some((entry) => entry.note?.includes(`operation ${operationId}`))) return current;
    if (current.status !== 'COMMITTED') throw new Error('Only committed requests may be executed');
    const result = await this.stock.issue({ requestId: id, operationId, departmentId: current.departmentId, items: current.items });
    return this.repository.transition(id, 'COMMITTED', 'FULFILLED', actorId, `operation ${operationId}; stock movement ${result.movementId} confirmed`);
  }
}
