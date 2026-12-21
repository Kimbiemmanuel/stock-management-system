import { describe, expect, it, vi } from 'vitest';
import { paymentInput, RecordPayment } from '../src/application/payments.js';
const input = { operationId: 'op', invoiceId: 'inv', customerId: 'c', amount: '12.50', currency: 'NGN', method: 'cash', reference: 'ref', receivedAt: '2026-12-18T10:00:00Z' };
describe('payment recording', () => {
  it('accepts a positive decimal payment without floating point conversion', () => {
    expect(paymentInput.parse(input).amount).toBe('12.50');
  });
  it('rejects invalid amounts and missing references', () => {
    for (const amount of ['0', '-1', 'NaN']) expect(paymentInput.safeParse({ ...input, amount }).success).toBe(false);
    expect(paymentInput.safeParse({ ...input, reference: '' }).success).toBe(false);
  });
  it('validates before allocating a payment', async () => {
    const apply = vi.fn().mockResolvedValue({ paymentId: 'p', status: 'PARTIALLY_PAID' });
    await new RecordPayment({ apply }).execute(input);
    expect(apply).toHaveBeenCalledWith(input);
  });
});
