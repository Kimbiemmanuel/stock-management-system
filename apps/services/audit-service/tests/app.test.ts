import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { AuditService, type AuditEventRepository, type AppendResult } from '../src/application/audit-service.js';
import type { AuthorizedCaller, AuthorizationPort } from '../src/application/authorization.js';
import { createApp } from '../src/presentation/http/app.js';
import {
  DuplicateAuditEventError,
  INITIAL_CHAIN_HASH,
  hashEvent,
  sameEvent,
  type AuditEventFilters,
  type AuditEventInput,
  type AuditEventRecord,
  type SiteScope,
} from '../src/domain/audit-event.js';

class MemoryRepository implements AuditEventRepository {
  records: AuditEventRecord[] = [];
  private lastHash = INITIAL_CHAIN_HASH;

  async append(sourceService: string, event: AuditEventInput): Promise<AppendResult> {
    const existing = this.records.find((record) => record.eventId === event.eventId);
    if (existing) {
      if (!sameEvent(existing, sourceService, event)) throw new DuplicateAuditEventError();
      return { record: existing, duplicate: true };
    }
    const sequence = BigInt(this.records.length + 1);
    const record: AuditEventRecord = {
      ...event,
      sequence,
      sourceService,
      previousHash: this.lastHash,
      entryHash: hashEvent(sequence, sourceService, event, this.lastHash),
      ingestedAt: new Date('2026-12-14T10:00:00.000Z'),
    };
    this.records.push(record);
    this.lastHash = record.entryHash;
    return { record, duplicate: false };
  }

  async list(filters: AuditEventFilters, scope: SiteScope): Promise<AuditEventRecord[]> {
    return this.records.filter((record) =>
      (scope === 'all' || (record.siteId !== undefined && scope.includes(record.siteId)))
      && (!filters.siteId || filters.siteId === record.siteId)
      && (!filters.actorId || filters.actorId === record.actorId)
      && (!filters.action || filters.action === record.action)
      && (!filters.recordType || filters.recordType === record.recordType)
      && (!filters.recordId || filters.recordId === record.recordId)
      && (!filters.sourceService || filters.sourceService === record.sourceService)
      && (!filters.from || record.occurredAt >= filters.from)
      && (!filters.to || record.occurredAt <= filters.to)
      && (filters.afterSequence === undefined || record.sequence > filters.afterSequence),
    ).slice(0, filters.limit);
  }

  async forEachForIntegrity(visitor: (record: AuditEventRecord) => boolean): Promise<number> {
    let count = 0;
    for (const record of this.records) { count += 1; if (!visitor(record)) break; }
    return count;
  }

  async chainHead() { return { sequence: BigInt(this.records.length), hash: this.lastHash }; }
}

const event = (overrides: Partial<AuditEventInput> = {}): AuditEventInput => ({
  eventId: 'evt-1', actorId: 'user-7', action: 'STOCK_RECEIVED', recordType: 'stock-movement',
  recordId: 'movement-4', siteId: 'site-1', occurredAt: new Date('2026-12-14T09:00:00.000Z'),
  outcome: 'SUCCESS', ...overrides,
});

function authorization(caller: AuthorizedCaller | null = { sourceService: 'STK', siteScope: 'all' }): AuthorizationPort {
  return { authorize: vi.fn(async () => caller) };
}

function harness(repository = new MemoryRepository(), auth = authorization()) {
  return { http: createApp(pino({ enabled: false }), { check: async () => {} }, new AuditService(repository), auth), repository };
}

describe('AUD service', () => {
  it('reports liveness without checking the database', async () => {
    const check = vi.fn(async () => { throw new Error('database unavailable'); });
    const response = await request(createApp(pino({ enabled: false }), { check })).get('/health/live');
    expect(response.status).toBe(200);
    expect(check).not.toHaveBeenCalled();
  });

  it('reports service status at the root URL', async () => {
    const response = await request(createApp(pino({ enabled: false }), { check: async () => {} })).get('/');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ service: 'AUD', status: 'running' });
  });

  it('reports readiness when the database check succeeds', async () => {
    const response = await request(createApp(pino({ enabled: false }), { check: async () => {} })).get('/health/ready');
    expect(response.status).toBe(200);
    expect(response.body.checks.database).toBe('ok');
  });

  it('returns a safe unavailable response when readiness fails', async () => {
    const response = await request(createApp(pino({ enabled: false }), { check: async () => { throw new Error('secret'); } })).get('/health/ready');
    expect(response.status).toBe(503);
    expect(response.text).not.toContain('secret');
  });

  it('appends an authenticated source event and verifies its hash chain', async () => {
    const { http, repository } = harness();
    const result = await request(http).post('/audit-events').send({ ...event(), occurredAt: '2026-12-14T09:00:00.000Z' });
    expect(result.status).toBe(201);
    expect(result.body.event.sourceService).toBe('STK');
    expect(result.body.event.sequence).toBe('1');
    expect((await request(http).get('/audit-events/integrity')).body.status).toBe('valid');
    expect(repository.records).toHaveLength(1);
  });

  it('is idempotent for identical delivery and conflicts on changed data with the same ID', async () => {
    const { http, repository } = harness();
    const payload = { ...event(), occurredAt: '2026-12-14T09:00:00.000Z' };
    expect((await request(http).post('/audit-events').send(payload)).status).toBe(201);
    const replay = await request(http).post('/audit-events').send(payload);
    expect(replay.status).toBe(200);
    expect(replay.body.duplicate).toBe(true);
    const conflict = await request(http).post('/audit-events').send({ ...payload, outcome: 'FAILED' });
    expect(conflict.status).toBe(409);
    expect(repository.records).toHaveLength(1);
  });

  it('validates event metadata, rejects source spoofing, and denies unauthorized callers', async () => {
    const { http } = harness();
    expect((await request(http).post('/audit-events').send({ eventId: 'evt-1' })).status).toBe(400);
    expect((await request(http).post('/audit-events').send({ ...event(), sourceService: 'IAM' })).status).toBe(400);
    expect((await request(harness(new MemoryRepository(), authorization(null)).http).get('/audit-events')).status).toBe(403);
  });

  it('restricts reads to the caller site scope', async () => {
    const repository = new MemoryRepository();
    await repository.append('STK', event({ eventId: 'event-site-1', siteId: 'site-1' }));
    await repository.append('INV', event({ eventId: 'event-site-2', siteId: 'site-2' }));
    const response = await request(harness(repository, authorization({ siteScope: ['site-1'] })).http).get('/audit-events');
    expect(response.status).toBe(200);
    expect(response.body.items.map((item: { siteId: string }) => item.siteId)).toEqual(['site-1']);
  });

  it('detects event tampering and fails closed when IAM is unavailable', async () => {
    const repository = new MemoryRepository();
    await repository.append('STK', event());
    repository.records[0]!.outcome = 'ALTERED';
    expect((await new AuditService(repository).verifyIntegrity()).status).toBe('invalid');
    const app = createApp(pino({ enabled: false }), { check: async () => {} }, new AuditService(repository));
    const response = await request(app).get('/audit-events');
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('IAM_UNAVAILABLE');
  });
});
