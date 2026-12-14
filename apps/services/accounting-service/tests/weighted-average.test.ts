import { describe, expect, it } from 'vitest';
import { applyWeightedAverageMovement, emptyPosition, valuationAsExactStrings } from '../src/domain/weighted-average.js';
import { parseDecimal } from '../src/domain/rational.js';

describe('weighted-average valuation', () => {
  it('recalculates the site average when stock is received', () => {
    const current = { quantity: parseDecimal('2'), inventoryValue: parseDecimal('20') };
    const result = applyWeightedAverageMovement(current, 'RECEIPT', '2', '30');
    expect(valuationAsExactStrings(result)).toEqual({
      status: 'complete', quantity: '4', inventoryValue: '80', movementValue: '60', averageUnitCost: '20',
    });
  });

  it('values an issue or transfer-out using the current site average', () => {
    const current = { quantity: parseDecimal('3'), inventoryValue: parseDecimal('10') };
    const result = applyWeightedAverageMovement(current, 'TRANSFER_OUT', '1');
    expect(result.status).toBe('complete');
    if (result.status === 'complete') {
      expect(valuationAsExactStrings(result)).toEqual({
        status: 'complete', quantity: '2', inventoryValue: '20/3', movementValue: '10/3', averageUnitCost: '10/3',
      });
    }
  });

  it('flags an issue larger than the known position as incomplete without going negative', () => {
    const current = { quantity: parseDecimal('1'), inventoryValue: parseDecimal('4') };
    const result = applyWeightedAverageMovement(current, 'ISSUE', '2');
    expect(valuationAsExactStrings(result)).toEqual({
      status: 'incomplete', reason: 'INSUFFICIENT_SOURCE_QUANTITY', quantity: '1', inventoryValue: '4',
    });
  });

  it('preserves exact values for transfer receipts and does not round', () => {
    const incoming = applyWeightedAverageMovement(emptyPosition(), 'TRANSFER_IN', '3', '0.1');
    expect(valuationAsExactStrings(incoming)).toEqual({
      status: 'complete', quantity: '3', inventoryValue: '0.3', movementValue: '0.3', averageUnitCost: '0.1',
    });
  });

  it('rejects zero or negative quantities and missing receipt costs', () => {
    expect(() => applyWeightedAverageMovement(emptyPosition(), 'RECEIPT', '0', '1')).toThrow('Movement quantity must be positive');
    expect(() => applyWeightedAverageMovement(emptyPosition(), 'RECEIPT', '1')).toThrow('Incoming movement requires an approved unit cost');
    expect(() => applyWeightedAverageMovement(emptyPosition(), 'RECEIPT', '1', '-1')).toThrow('Unit cost cannot be negative');
  });
});
