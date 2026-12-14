import { describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { RequestService, type RequestRepository, type RequestRecord, type RequestStatus } from '../src/application/request-service.js';
import { createApp } from '../src/presentation/app.js';

class Repository implements RequestRepository {
  rows: RequestRecord[] = [];
  async byId(id: string) { return this.rows.find((r) => r.id === id) ?? null; }
  async byKey(key: string) { return this.rows.find((r) => r.idempotencyKey === key) ?? null; }
  async create(row: RequestRecord) { this.rows.push(row); return row; }
  async transition(id: string, from: RequestStatus, to: RequestStatus, actorId: string, note?: string) { const row = await this.byId(id); if (!row || row.status !== from) throw new Error('Request status changed; reload and retry'); row.status = to; row.history.push({ fromStatus: from, toStatus: to, actorId, note, occurredAt: new Date() }); return row; }
}

describe('CMD HTTP boundary', () => {
  it('identifies the service at the browser root URL', async () => {
    const app = createApp(pino({ enabled: false }), new RequestService(new Repository(), { issue: async () => ({ movementId: 'm' }) }), true);
    const response = await request(app).get('/');
    expect(response.status).toBe(200);
    expect(response.body.service).toBe('CMD — Internal Orders');
    expect(response.body.health.ready).toBe('/health/ready');
  });
  it('rejects unauthenticated requisition requests', async () => {
    const app = createApp(pino({ enabled: false }), new RequestService(new Repository(), { issue: async () => ({ movementId: 'm' }) }), true);
    expect((await request(app).post('/internal-requests').send({})).status).toBe(401);
  });
  it('lets a requester create and retrieve a requisition', async () => {
    const app = createApp(pino({ enabled: false }), new RequestService(new Repository(), { issue: async () => ({ movementId: 'm' }) }), true);
    const created = await request(app).post('/internal-requests').set('Authorization', 'Bearer demo-requester').set('Idempotency-Key', 'demo-request-0001').send({ departmentId: 'shop-1', items: [{ productId: 'sku-1', quantity: 3 }] });
    expect(created.status).toBe(201); expect(created.body.status).toBe('PENDING_APPROVAL');
    const read = await request(app).get(`/internal-requests/${created.body.id}`).set('Authorization', 'Bearer demo-requester');
    expect(read.status).toBe(200); expect(read.body.items[0].quantity).toBe(3);
  });
  it('enforces manager-only approval permission', async () => {
    const app = createApp(pino({ enabled: false }), new RequestService(new Repository(), { issue: async () => ({ movementId: 'm' }) }), true);
    const result = await request(app).post('/internal-requests/00000000-0000-4000-8000-000000000000/decision').set('Authorization', 'Bearer demo-requester').send({ approve: true });
    expect(result.status).toBe(403);
  });
});
