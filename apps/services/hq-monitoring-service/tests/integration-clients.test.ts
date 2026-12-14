import { describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import pino from 'pino';
import { HttpDashboardAuthorization } from '../src/infrastructure/iam/http-dashboard-authorization.js';
import { HttpDashboardSource } from '../src/infrastructure/sources/http-dashboard-source.js';

function response(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('HOD integration clients', () => {
  it('asks IAM for dashboard permission and carries its effective site scope', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response(200, {
      decision: 'PERMIT', principalId: 'user-1', siteIds: ['site-1'],
      policyVersion: 'policy-7', expiresAt: '2027-01-01T00:00:00Z',
    }));
    const authorization = new HttpDashboardAuthorization({
      decisionUrl: 'http://iam.test/v1/authorization/decisions',
      serviceCredential: 'test-service-credential', timeoutMs: 500, fetchImpl,
    });
    const req = {
      header: () => 'Bearer caller-token',
      query: { siteIds: 'site-1,site-2' },
    } as unknown as Request;
    const caller = await authorization.authorize(req);
    expect(caller).toEqual({ siteIds: ['site-1'], sourceToken: 'Bearer caller-token' });
    const [, init] = fetchImpl.mock.calls[0]!;
    expect(init?.headers).toMatchObject({ authorization: 'Bearer caller-token', 'x-service-credential': 'test-service-credential' });
    expect(JSON.parse(String(init?.body))).toEqual({ operation: 'dashboard:read', requestedSiteIds: ['site-1', 'site-2'] });
  });

  it('fails closed for IAM deny, missing bearer, expiry, and invalid responses', async () => {
    const denied = new HttpDashboardAuthorization({
      decisionUrl: 'http://iam.test/v1/authorization/decisions', serviceCredential: 'secret', timeoutMs: 500,
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(response(200, {
        decision: 'DENY', principalId: 'user-1', siteIds: [], policyVersion: '1', expiresAt: '2027-01-01T00:00:00Z',
      })),
    });
    expect(await denied.authorize({ header: () => 'Bearer valid' } as unknown as Request)).toBeNull();
    expect(await denied.authorize({ header: () => undefined } as unknown as Request)).toBeNull();
    const expired = new HttpDashboardAuthorization({
      decisionUrl: 'http://iam.test/v1/authorization/decisions', serviceCredential: 'secret', timeoutMs: 500,
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(response(200, {
        decision: 'PERMIT', principalId: 'user-1', siteIds: ['site-1'], policyVersion: '1', expiresAt: '2000-01-01T00:00:00Z',
      })),
    });
    expect(await expired.authorize({ header: () => 'Bearer expired' } as unknown as Request)).toBeNull();
    const malformed = new HttpDashboardAuthorization({
      decisionUrl: 'http://iam.test/v1/authorization/decisions', serviceCredential: 'secret', timeoutMs: 500,
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(response(200, { decision: 'PERMIT', siteIds: ['site-1'] })),
    });
    await expect(malformed.authorize({ header: () => 'Bearer token' } as unknown as Request)).rejects.toThrow('did not match the contract');
  });

  it('loads and validates each source snapshot without trusting source site scope', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => response(200, {
      asOf: '2026-12-14T10:00:00Z', status: 'CURRENT', metrics: [
        { siteId: 'site-1', code: 'stock_units', definitionVersion: '1', label: 'Units', value: '12.5', unit: 'each', aggregation: 'SUM' },
        { siteId: 'site-secret', code: 'stock_units', definitionVersion: '1', label: 'Units', value: '99', unit: 'each', aggregation: 'SUM' },
      ],
    }));
    const source = new HttpDashboardSource(
      { STK: 'http://stk.test', INV: 'http://inv.test', SIT: 'http://sit.test', CMD: 'http://cmd.test' },
      'source-credential', 500, pino({ enabled: false }), fetchImpl,
    );
    const result = await source.load(['site-1'], { from: new Date('2026-12-01Z'), to: new Date('2026-12-14Z') }, 'Bearer user');
    expect(result).toHaveLength(4);
    expect(result[0]?.metrics).toHaveLength(2);
    const [, init] = fetchImpl.mock.calls[0]!;
    expect(init?.headers).toMatchObject({ authorization: 'Bearer user', 'x-service-credential': 'source-credential' });
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain('siteIds=site-1');
  });

  it('labels a failing source unavailable while retaining other source results', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockImplementationOnce(async () => response(503, {}))
      .mockImplementation(async () => response(200, { asOf: '2026-12-14T10:00:00Z', status: 'PARTIAL', metrics: [] }));
    const source = new HttpDashboardSource(
      { STK: 'http://stk.test', INV: 'http://inv.test', SIT: 'http://sit.test', CMD: 'http://cmd.test' },
      'source-credential', 500, pino({ enabled: false }), fetchImpl,
    );
    const result = await source.load(['site-1'], { from: new Date('2026-12-01Z'), to: new Date('2026-12-14Z') });
    expect(result[0]).toMatchObject({ source: 'STK', status: 'UNAVAILABLE', metrics: [] });
    expect(result.slice(1).every((snapshot) => snapshot.status === 'PARTIAL')).toBe(true);
  });
});
