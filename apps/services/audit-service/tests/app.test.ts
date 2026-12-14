import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { AuditService, type AuditEventRepository, type AppendResult } from '../src/application/audit-service.js';
import { IamAuthorizationAdapter, type AuthorizedCaller, type AuthorizationPort } from '../src/application/authorization.js';
import { createApp } from '../src/presentation/http/app.js';
import { DuplicateAuditEventError, INITIAL_CHAIN_HASH, hashEvent, sameEvent, type AuditEventFilters, type AuditEventInput, type AuditEventRecord, type SiteScope } from '../src/domain/audit-event.js';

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
    const record: AuditEventRecord = { ...event, canonicalizationVersion: 2, sequence, sourceService, previousHash: this.lastHash, entryHash: hashEvent(sequence, sourceService, event, this.lastHash), ingestedAt: new Date('2026-12-14T10:00:00Z') };
    this.records.push(record); this.lastHash = record.entryHash;
    return { record, duplicate: false };
  }
  async list(filters: AuditEventFilters, scope: SiteScope): Promise<AuditEventRecord[]> {
    return this.records.filter((record) => (scope === 'all' || (record.siteId !== undefined && scope.includes(record.siteId)))
      && (!filters.siteId || filters.siteId === record.siteId) && (!filters.actorId || filters.actorId === record.actorId)
      && (!filters.action || filters.action === record.action) && (!filters.recordType || filters.recordType === record.recordType)
      && (!filters.recordId || filters.recordId === record.recordId) && (!filters.sourceService || filters.sourceService === record.sourceService)
      && (!filters.from || record.occurredAt >= filters.from) && (!filters.to || record.occurredAt <= filters.to)
      && (filters.afterSequence === undefined || record.sequence > filters.afterSequence)).slice(0, filters.limit);
  }
  async readIntegritySnapshot(visitor: (record: AuditEventRecord) => boolean) {
    let checkedEntries = 0;
    for (const record of this.records) { checkedEntries++; if (!visitor(record)) break; }
    return { checkedEntries, head: { sequence: BigInt(this.records.length), hash: this.lastHash } };
  }
}

const event = (overrides: Partial<AuditEventInput> = {}): AuditEventInput => ({ schemaVersion: '1.0.0', eventId: 'evt-1', actorId: 'user-7', action: 'STOCK_RECEIVED', recordType: 'stock-movement', recordId: 'movement-4', siteId: 'site-1', occurredAt: new Date('2026-12-14T09:00:00Z'), outcome: 'SUCCESS', ...overrides });
function authorization(caller: AuthorizedCaller | null = { siteScope: 'all' }): AuthorizationPort { return { authorize: vi.fn(async () => caller), check: vi.fn(async () => {}) }; }
function harness(repository = new MemoryRepository(), auth = authorization()) {
  return { http: createApp(pino({ enabled: false }), { check: async () => {} }, new AuditService(repository), auth, { check: async () => {} }), repository };
}

describe('AUD service', () => {
  it('reports liveness without a database check', async () => {
    const check = vi.fn(async () => { throw new Error('database unavailable'); });
    expect((await request(createApp(pino({ enabled: false }), { check })).get('/health/live')).status).toBe(200);
    expect(check).not.toHaveBeenCalled();
  });
  it('reports ready only when database, IAM and event broker are ready', async () => {
    const response = await request(createApp(pino({ enabled: false }), { check: async () => {} }, undefined, authorization(), { check: async () => {} })).get('/health/ready');
    expect(response.status).toBe(200);
    expect(response.body.checks).toEqual({ database: 'ok', iam: 'ok', eventBroker: 'ok' });
    const unavailable = await request(createApp(pino({ enabled: false }), { check: async () => {} })).get('/health/ready');
    expect(unavailable.status).toBe(503);
  });
  it('reports service identity at the root URL', async () => {
    expect((await request(createApp(pino({ enabled: false }), { check: async () => {} })).get('/')).body).toEqual({ service: 'AUD', status: 'running' });
  });
  it('returns a safe unavailable response when database readiness fails', async () => {
    const response = await request(createApp(pino({ enabled: false }), { check: async () => { throw new Error('secret'); } })).get('/health/ready');
    expect(response.status).toBe(503); expect(response.text).not.toContain('secret');
  });
  it('lists ingested events and verifies the hash chain', async () => {
    const { http, repository } = harness(); await repository.append('STK', event());
    const list = await request(http).get('/audit-events');
    expect(list.status).toBe(200); expect(list.body.items[0].sourceService).toBe('STK'); expect(list.body.items[0].sequence).toBe('1');
    expect((await request(http).get('/audit-events/integrity')).body.status).toBe('valid');
  });
  it('requires global scope to expose integrity status for the complete ledger', async () => {
    const response = await request(harness(new MemoryRepository(), authorization({ siteScope: ['site-1'] })).http).get('/audit-events/integrity');
    expect(response.status).toBe(403); expect(response.body.error.code).toBe('GLOBAL_SCOPE_REQUIRED');
  });
  it('is idempotent for identical event delivery and rejects changed duplicate IDs', async () => {
    const repository = new MemoryRepository(); const service = new AuditService(repository); const input = event();
    expect((await service.ingest('STK', input)).duplicate).toBe(false);
    expect((await service.ingest('STK', input)).duplicate).toBe(true);
    await expect(service.ingest('STK', { ...input, outcome: 'FAILURE' })).rejects.toBeInstanceOf(DuplicateAuditEventError);
    expect(repository.records).toHaveLength(1);
  });
  it('validates filters and denies unauthorized callers', async () => {
    expect((await request(harness().http).get('/audit-events?limit=not-a-number')).status).toBe(400);
    expect((await request(harness().http).get('/audit-events?from=2026-12-15T00:00:00Z&to=2026-12-14T00:00:00Z')).status).toBe(400);
    expect((await request(harness(new MemoryRepository(), authorization(null)).http).get('/audit-events')).status).toBe(403);
  });
  it('exports an authorized JSON audit set and records the export action', async () => {
    const repository = new MemoryRepository(); await repository.append('STK', event());
    const caller = authorization({ principalId: 'auditor-1', siteScope: ['site-1'] });
    const response = await request(harness(repository, caller).http).get('/audit-events/export?format=json');
    expect(response.status, response.text).toBe(200); expect(response.body.items).toHaveLength(1);
    expect(repository.records.some((record) => record.action === 'AUDIT_EXPORT' && record.actorId === 'auditor-1')).toBe(true);
  });
  it('neutralizes spreadsheet formula cells in CSV exports', async () => {
    const repository = new MemoryRepository(); await repository.append('STK', event({ actorId: '=HYPERLINK("https://bad")' }));
    const response = await request(harness(repository, authorization({ principalId: 'auditor-1', siteScope: ['site-1'] })).http).get('/audit-events/export?format=csv');
    expect(response.status, response.text).toBe(200); expect(response.text).toContain("'=HYPERLINK");
  });
  it('restricts reads to the caller site scope and hides site-less events', async () => {
    const repository = new MemoryRepository();
    await repository.append('STK', event({ eventId: 'site-1-event', siteId: 'site-1' }));
    await repository.append('INV', event({ eventId: 'site-2-event', siteId: 'site-2' }));
    await repository.append('AUD', event({ eventId: 'unscoped-event', siteId: undefined }));
    const response = await request(harness(repository, authorization({ siteScope: ['site-1'] })).http).get('/audit-events');
    expect(response.status).toBe(200); expect(response.body.items.map((item: { eventId: string }) => item.eventId)).toEqual(['site-1-event']);
  });
  it('detects event tampering and fails closed without IAM', async () => {
    const repository = new MemoryRepository(); await repository.append('STK', event()); repository.records[0]!.outcome = 'FAILURE';
    expect((await new AuditService(repository).verifyIntegrity()).status).toBe('invalid');
    const response = await request(createApp(pino({ enabled: false }), { check: async () => {} }, new AuditService(repository))).get('/audit-events');
    expect(response.status).toBe(503); expect(response.body.error.code).toBe('IAM_UNAVAILABLE');
  });
  it('forwards the caller bearer and workload credential to IAM and accepts only live permits', async () => {
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer user-token');
      expect(new Headers(init?.headers).get('x-service-credential')).toBe('aud-secret');
      return new Response(JSON.stringify({ decision: 'PERMIT', principalId: 'user-1', siteIds: ['site-1'], policyVersion: 'v1', expiresAt: '2099-01-01T00:00:00.000Z' }), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const adapter = new IamAuthorizationAdapter({ baseUrl: 'https://iam.example', serviceCredential: 'aud-secret', timeoutMs: 1000 });
      const result = await adapter.authorize({ header: () => 'Bearer user-token' } as never, 'audit:read');
      expect(result).toEqual({ principalId: 'user-1', siteScope: ['site-1'] });
    } finally { vi.unstubAllGlobals(); }
  });
});
