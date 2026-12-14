import { describe, expect, it } from 'vitest';
import { RequestService, type RequestRecord, type RequestRepository, type RequestStatus, type StockIssuePort } from '../src/application/request-service.js';

class MemoryRepository implements RequestRepository {
  values: RequestRecord[] = [];
  async byId(id: string) { return this.values.find((x) => x.id === id) ?? null; }
  async byKey(key: string) { return this.values.find((x) => x.idempotencyKey === key) ?? null; }
  async create(value: RequestRecord) { this.values.push(value); return value; }
  async transition(id: string, from: RequestStatus, to: RequestStatus, actorId: string, note?: string) { const v = await this.byId(id); if (!v) throw new Error('Internal request not found'); if (v.status !== from) throw new Error('Request status changed; reload and retry'); v.status = to; v.history.push({ fromStatus: from, toStatus: to, actorId, note, occurredAt: new Date() }); return v; }
}

describe('internal request lifecycle', () => {
  it('records request, approval, storekeeper commitment, and confirmed issue', async () => {
    const repo = new MemoryRepository(); let calls = 0;
    const stock: StockIssuePort = { issue: async () => { calls++; return { movementId: 'stk-movement-1' }; } };
    const service = new RequestService(repo, stock);
    const created = await service.create({ key: 'request-key-0001', requesterId: 'agent-1', departmentId: 'shop-1', items: [{ productId: 'product-1', quantity: 2 }] });
    expect(created.status).toBe('PENDING_APPROVAL');
    await service.decide(created.id, 'manager-1', true);
    await service.commit(created.id, 'storekeeper-1');
    const completed = await service.execute(created.id, 'storekeeper-1', 'issue-key-0001');
    expect(completed.status).toBe('FULFILLED'); expect(calls).toBe(1);
  });
  it('returns the prior record for a matching idempotency key and rejects altered replays', async () => {
    const service = new RequestService(new MemoryRepository(), { issue: async () => ({ movementId: 'x' }) });
    const value = { key: 'request-key-0002', requesterId: 'agent-1', departmentId: 'shop-1', items: [{ productId: 'p1', quantity: 2 }] };
    const first = await service.create(value); expect(await service.create(value)).toBe(first);
    await expect(service.create({ ...value, departmentId: 'shop-2' })).rejects.toThrow('Idempotency key was reused with a different request');
  });
  it('does not mark fulfilled when the Stock Management operation fails', async () => {
    const repo = new MemoryRepository(); const service = new RequestService(repo, { issue: async () => { throw new Error('STK offline'); } });
    const item = await service.create({ key: 'request-key-0003', requesterId: 'a', departmentId: 'd', items: [{ productId: 'p', quantity: 1 }] });
    await service.decide(item.id, 'm', true); await service.commit(item.id, 's');
    await expect(service.execute(item.id, 's', 'operation-key-3')).rejects.toThrow('STK offline');
    expect((await service.get(item.id))?.status).toBe('COMMITTED');
  });
  it('requires a reason when a manager rejects a request', async () => {
    const service = new RequestService(new MemoryRepository(), { issue: async () => ({ movementId: 'x' }) });
    const item = await service.create({ key: 'request-key-0004', requesterId: 'a', departmentId: 'd', items: [{ productId: 'p', quantity: 1 }] });
    await expect(service.decide(item.id, 'm', false)).rejects.toThrow('Rejection reason is required');
    expect((await service.decide(item.id, 'm', false, 'Budget not approved')).status).toBe('REJECTED');
  });
});
