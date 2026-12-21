import { describe, expect, it, vi } from 'vitest';
import { RecordMovement } from '../src/application/record-movement.js';
import { movementInputSchema, type RecordedMovement } from '../src/domain/stock.js';

const receipt = { operationId: 'receipt-001', movementType: 'RECEIPT', siteId: 'shop-1', productId: 'product-1', quantity: '5', unitCost: '12.50', currency: 'NGN' };
describe('stock movement input', () => {
  it('accepts a receipt with exact decimal quantities and cost', () => {
    expect(movementInputSchema.parse(receipt)).toEqual(receipt);
  });
  it('rejects zero and negative quantities', () => {
    for (const quantity of ['0', '0.00', '-1']) expect(movementInputSchema.safeParse({ ...receipt, quantity }).success).toBe(false);
  });
  it('requires a cost for incoming movements', () => {
    const { unitCost: _cost, ...withoutCost } = receipt;
    expect(movementInputSchema.safeParse(withoutCost).success).toBe(false);
  });
  it('rejects caller-supplied outgoing cost', () => {
    expect(movementInputSchema.safeParse({ ...receipt, movementType: 'ISSUE' }).success).toBe(false);
  });
  it('requires a transfer reference for transfer movements', () => {
    expect(movementInputSchema.safeParse({ ...receipt, movementType: 'TRANSFER_IN' }).success).toBe(false);
    expect(movementInputSchema.safeParse({ ...receipt, movementType: 'TRANSFER_IN', businessReference: { type: 'TRANSFER', id: 'transfer-1' } }).success).toBe(true);
  });
  it('validates before calling the repository', () => {
    const record = vi.fn();
    const useCase = new RecordMovement({ record, position: vi.fn() });
    expect(() => useCase.execute({ ...receipt, quantity: '0' })).toThrow();
    expect(record).not.toHaveBeenCalled();
  });
  it('passes valid movements to the repository', async () => {
    const result = { movementId: 'movement-1' } as RecordedMovement;
    const record = vi.fn().mockResolvedValue(result);
    const useCase = new RecordMovement({ record, position: vi.fn() });
    await expect(useCase.execute(receipt)).resolves.toEqual(result);
    expect(record).toHaveBeenCalledWith(receipt);
  });
});
