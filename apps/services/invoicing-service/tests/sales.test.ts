import { describe, expect, it, vi } from 'vitest';
import { SalesService, saleInput } from '../src/application/sales.js';
const input = { operationId: 'sale-op', customerId: 'customer', siteId: 'shop', currency: 'NGN', lines: [{ lineId: '1', productId: 'p', quantity: '2', netRevenueExTax: '25' }] };
describe('sales workflow', () => {
  it('rejects duplicate lines', () => {
    expect(saleInput.safeParse({ ...input, lines: [...input.lines, ...input.lines] }).success).toBe(false);
  });
  it('confirms stock before completing a sale', async () => {
    const sale = { id: 'sale', input };
    const repository = { recordPending: vi.fn().mockResolvedValue(sale), confirmStock: vi.fn().mockResolvedValue({ ...sale, stockMovementId: 'movement' }), issueInvoice: vi.fn() };
    const stock = { issue: vi.fn().mockResolvedValue({ movementId: 'movement' }) };
    const result = await new SalesService(repository, stock).record(input);
    expect(result.stockMovementId).toBe('movement');
    expect(repository.confirmStock).toHaveBeenCalledWith('sale', 'movement');
  });
  it('leaves the sale pending when stock fails', async () => {
    const repository = { recordPending: vi.fn().mockResolvedValue({ id: 'sale', input }), confirmStock: vi.fn(), issueInvoice: vi.fn() };
    const stock = { issue: vi.fn().mockRejectedValue(new Error('unavailable')) };
    await expect(new SalesService(repository, stock).record(input)).rejects.toThrow('unavailable');
    expect(repository.confirmStock).not.toHaveBeenCalled();
  });
  it('blocks invoice issue before stock confirmation', () => {
    const service = new SalesService({ recordPending: vi.fn(), confirmStock: vi.fn(), issueInvoice: vi.fn() }, { issue: vi.fn() });
    expect(() => service.issue({ id: 'sale', input })).toThrow();
  });
});
