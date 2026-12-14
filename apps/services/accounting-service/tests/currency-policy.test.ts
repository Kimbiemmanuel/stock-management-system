import { describe, expect, it } from 'vitest';
import { CurrencyPolicy, parseExactRational } from '../src/application/currency-policy.js';

describe('ACC currency policy', () => {
  it('rounds exact rational values only at the configured output boundary', () => {
    const policy = new CurrencyPolicy({ USD: 2 }, 'HALF_UP');
    expect(policy.round(parseExactRational('1.005'), 'USD')).toBe('1.01');
    expect(policy.round(parseExactRational('1/3'), 'USD')).toBe('0.33');
    expect(policy.round(parseExactRational('-1.005'), 'USD')).toBe('-1.01');
    expect(policy.version('USD')).toBe('currency-policy-v1:USD:2:HALF_UP');
  });

  it('supports configured half-even and down modes without floating-point math', () => {
    expect(new CurrencyPolicy({ USD: 2 }, 'HALF_EVEN').round(parseExactRational('1.005'), 'USD')).toBe('1.00');
    expect(new CurrencyPolicy({ USD: 2 }, 'HALF_EVEN').round(parseExactRational('1.015'), 'USD')).toBe('1.02');
    expect(new CurrencyPolicy({ USD: 2 }, 'DOWN').round(parseExactRational('-1.999'), 'USD')).toBe('-1.99');
  });

  it('does not infer unsupported currencies or accept invalid scale maps', () => {
    expect(() => new CurrencyPolicy({ USD: 2 }, 'HALF_UP').round(parseExactRational('1'), 'EUR')).toThrow('No approved currency scale');
    expect(() => CurrencyPolicy.fromEnvironment('{"usd":2}', 'HALF_UP')).toThrow('ISO currency codes');
    expect(CurrencyPolicy.fromEnvironment()).toBeNull();
  });
});
