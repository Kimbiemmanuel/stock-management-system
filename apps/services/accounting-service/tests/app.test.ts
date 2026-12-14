import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { createApp } from '../src/presentation/http/app.js';
import { PreviewValuationUseCase } from '../src/application/preview-valuation.js';

describe('ACC service foundation', () => {
  it('reports liveness without checking readiness dependencies', async () => {
    const check = vi.fn(async () => { throw new Error('dependency unavailable'); });
    const response = await request(createApp(pino({ enabled: false }), { check })).get('/health/live');
    expect(response.status).toBe(200);
    expect(check).not.toHaveBeenCalled();
  });

  it('reports readiness when the calculation engine is available', async () => {
    const response = await request(createApp(pino({ enabled: false }), { check: async () => ({ valuation: 'ok' }) })).get('/health/ready');
    expect(response.status).toBe(200);
    expect(response.body.checks.valuation).toBe('ok');
  });

  it('exposes service status at the root URL', async () => {
    const response = await request(createApp(pino({ enabled: false }), { check: async () => ({ valuation: 'ok' }) })).get('/');
    expect(response.body).toEqual({ service: 'ACC', status: 'running' });
  });

  it('provides a clearly non-authoritative weighted-average preview', async () => {
    const app = createApp(pino({ enabled: false }), { check: async () => ({ valuation: 'ok' }) }, new PreviewValuationUseCase());
    const response = await request(app).post('/valuation/preview').send({
      currentPosition: { quantity: '2', inventoryValue: '20' },
      movement: { kind: 'RECEIPT', quantity: '2', unitCost: '30' },
    });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      previewOnly: true,
      authoritative: false,
      valuation: { quantity: '4', inventoryValue: '80', averageUnitCost: '20' },
    });
  });

  it('rejects invalid preview input', async () => {
    const app = createApp(pino({ enabled: false }), { check: async () => ({ valuation: 'ok' }) }, new PreviewValuationUseCase());
    const response = await request(app).post('/valuation/preview').send({
      currentPosition: { quantity: '2', inventoryValue: '20' },
      movement: { kind: 'RECEIPT', quantity: '1' },
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REQUEST');
  });
});
