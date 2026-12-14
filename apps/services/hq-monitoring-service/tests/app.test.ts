import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import type { DashboardAuthorizationPort } from '../src/application/authorization.js';
import type { DashboardSourcePort } from '../src/application/dashboard-source.js';
import { GetDashboardUseCase } from '../src/application/get-dashboard.js';
import type { SourceSnapshot } from '../src/domain/dashboard.js';
import { createApp } from '../src/presentation/http/app.js';

const snapshots: SourceSnapshot[] = [
  { source: 'STK', status: 'CURRENT', metrics: [
    { siteId: 'site-1', code: 'stock_units', definitionVersion: '1', label: 'Stock units', value: '10', unit: 'units', aggregation: 'SUM' },
  ] },
  { source: 'INV', status: 'CURRENT', metrics: [] },
  { source: 'SIT', status: 'CURRENT', metrics: [] },
  { source: 'CMD', status: 'CURRENT', metrics: [] },
];

function harness(caller: { siteIds: readonly string[] } | null = { siteIds: ['site-1'] }, unavailable = false) {
  const source: DashboardSourcePort = {
    load: vi.fn(async (siteIds) => {
      if (unavailable) throw new Error('Source service integrations are not configured');
      expect(siteIds).toEqual(['site-1']);
      return snapshots;
    }),
    check: async () => {},
  };
  const auth: DashboardAuthorizationPort = {
    authorize: vi.fn(async () => caller),
    check: async () => {},
  };
  const app = createApp(pino({ enabled: false }), { check: async () => {} }, new GetDashboardUseCase(source, () => new Date('2026-12-14T11:00:00Z')), auth);
  return { app, source };
}

describe('HOD HTTP API', () => {
  it('reports service status and liveness without live integrations', async () => {
    const { app } = harness();
    expect((await request(app).get('/')).body).toEqual({ service: 'HOD', status: 'running' });
    expect((await request(app).get('/health/live')).status).toBe(200);
  });

  it('returns the dashboard for authorized sites and excludes unapproved requested sites', async () => {
    const { app, source } = harness();
    const response = await request(app).get('/dashboard?from=2026-12-01T00:00:00Z&to=2026-12-14T23:59:00Z&siteIds=site-1,site-secret');
    expect(response.status).toBe(200);
    expect(response.body.siteIds).toEqual(['site-1']);
    expect(source.load).toHaveBeenCalledTimes(1);
  });

  it('validates date ranges and denies empty authorized scope', async () => {
    const { app } = harness();
    const invalidDate = await request(app).get('/dashboard?from=2026-12-15T00:00:00Z&to=2026-12-14T00:00:00Z');
    expect(invalidDate.status).toBe(400);
    const noSites = await request(harness({ siteIds: [] }).app).get('/dashboard?from=2026-12-01T00:00:00Z&to=2026-12-14T00:00:00Z');
    expect(noSites.status).toBe(403);
  });

  it('fails closed when IAM or source integrations are unavailable', async () => {
    const iam = await request(harness(null).app).get('/dashboard?from=2026-12-01T00:00:00Z&to=2026-12-14T00:00:00Z');
    expect(iam.status).toBe(403);
    const source = await request(harness(undefined, true).app).get('/dashboard?from=2026-12-01T00:00:00Z&to=2026-12-14T00:00:00Z');
    expect(source.status).toBe(503);
    expect(source.body.error.code).toBe('SOURCES_UNAVAILABLE');
  });

  it('keeps readiness unavailable until IAM and source checks pass', async () => {
    const response = await request(createApp(pino({ enabled: false }), { check: async () => { throw new Error('IAM integration is not configured'); } })).get('/health/ready');
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('IAM_UNAVAILABLE');
  });
});
