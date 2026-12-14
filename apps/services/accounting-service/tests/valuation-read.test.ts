import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import type { AccountingAuthorizationPort } from '../src/application/authorization.js';
import type { AccountingValuationReader } from '../src/application/consume-accounting-fact.js';
import { CurrencyPolicy } from '../src/application/currency-policy.js';
import { GetProductValuation } from '../src/application/get-product-valuation.js';
import { createApp } from '../src/presentation/http/app.js';
import { PreviewValuationUseCase } from '../src/application/preview-valuation.js';

function appFor(authorized: boolean, policy: CurrencyPolicy | null = new CurrencyPolicy({ USD: 2 }, 'HALF_UP')) {
  const authorization: AccountingAuthorizationPort = {
    authorize: vi.fn(async () => authorized ? { siteIds: ['site-1'] } : null),
    check: async () => {},
  };
  const reader: AccountingValuationReader = {
    getValuation: vi.fn(async () => ({
      siteId: 'site-1', productId: 'product-1', currency: 'USD', quantity: '3',
      inventoryValue: '1.005', averageUnitCost: '0.335', completeness: 'COMPLETE',
      incompleteReasons: [], aggregateVersion: '4', asOf: '2026-12-14T10:00:00.000Z',
    })),
  };
  return createApp(pino({ enabled: false }), { check: async () => ({ database: 'ok' }) }, new PreviewValuationUseCase(), new GetProductValuation(authorization, reader, policy));
}

describe('ACC valuation read API', () => {
  it('returns rounded values with the applied currency policy version', async () => {
    const response = await request(appFor(true)).get('/v1/sites/site-1/products/product-1/valuation').set('Authorization', 'Bearer test-token');
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      quantity: '3', inventoryValue: '1.01', averageUnitCost: '0.34',
      completeness: 'COMPLETE', policyVersion: 'currency-policy-v1:USD:2:HALF_UP',
    });
  });

  it('denies a caller outside the IAM site scope and fails closed without currency policy', async () => {
    const forbidden = await request(appFor(false)).get('/v1/sites/site-1/products/product-1/valuation').set('Authorization', 'Bearer test-token');
    expect(forbidden.status).toBe(403);
    const unavailable = await request(appFor(true, null)).get('/v1/sites/site-1/products/product-1/valuation').set('Authorization', 'Bearer test-token');
    expect(unavailable.status).toBe(503);
    expect(unavailable.body.error.code).toBe('CURRENCY_POLICY_UNAVAILABLE');
  });
});
