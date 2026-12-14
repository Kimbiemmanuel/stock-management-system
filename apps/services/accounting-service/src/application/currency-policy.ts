import { rational, type Rational } from '../domain/rational.js';

export type RoundingMode = 'HALF_UP' | 'HALF_EVEN' | 'DOWN';

export class CurrencyPolicy {
  constructor(readonly scales: Readonly<Record<string, number>>, readonly mode: RoundingMode) {}

  static fromEnvironment(scalesJson?: string, mode?: string): CurrencyPolicy | null {
    if (!scalesJson || !mode) return null;
    const parsed: unknown = JSON.parse(scalesJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('CURRENCY_SCALES_JSON must be a JSON object');
    const entries = Object.entries(parsed as Record<string, unknown>);
    if (entries.length === 0 || entries.some(([code, scale]) => !/^[A-Z]{3}$/.test(code) || !Number.isInteger(scale) || Number(scale) < 0 || Number(scale) > 6)) {
      throw new Error('CURRENCY_SCALES_JSON must map ISO currency codes to integer scales from 0 to 6');
    }
    if (!['HALF_UP', 'HALF_EVEN', 'DOWN'].includes(mode)) throw new Error('Unsupported CURRENCY_ROUNDING_MODE');
    return new CurrencyPolicy(Object.fromEntries(entries) as Record<string, number>, mode as RoundingMode);
  }

  round(value: Rational, currency: string): string {
    const scale = this.scales[currency];
    if (scale === undefined) throw new Error(`No approved currency scale is configured for ${currency}`);
    const factor = 10n ** BigInt(scale);
    const numerator = value.numerator * factor;
    let quotient = numerator / value.denominator;
    const remainder = numerator % value.denominator;
    const absoluteRemainder = remainder < 0n ? -remainder : remainder;
    const sign = numerator < 0n ? -1n : 1n;
    const twiceRemainder = absoluteRemainder * 2n;
    const roundUp = this.mode === 'HALF_UP'
      ? twiceRemainder >= value.denominator
      : this.mode === 'HALF_EVEN'
        ? twiceRemainder > value.denominator || (twiceRemainder === value.denominator && (quotient < 0n ? -quotient : quotient) % 2n === 1n)
        : false;
    if (roundUp) quotient += sign;
    const negative = quotient < 0n;
    const digits = (negative ? -quotient : quotient).toString().padStart(scale + 1, '0');
    if (scale === 0) return `${negative ? '-' : ''}${digits}`;
    return `${negative ? '-' : ''}${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
  }

  version(currency: string): string {
    const scale = this.scales[currency];
    if (scale === undefined) throw new Error(`No approved currency scale is configured for ${currency}`);
    return `currency-policy-v1:${currency}:${scale}:${this.mode}`;
  }
}

export function parseExactRational(value: string): Rational {
  const fraction = /^(-?\d+)\/([1-9]\d*)$/.exec(value);
  if (fraction) return rational(BigInt(fraction[1]!), BigInt(fraction[2]!));
  const decimal = /^-?\d+(?:\.\d+)?$/.test(value);
  if (!decimal) throw new Error('Stored accounting value is not an exact rational');
  const [whole, fractionDigits = ''] = value.split('.');
  const sign = whole!.startsWith('-') ? -1n : 1n;
  const digits = `${whole!.replace('-', '')}${fractionDigits}`;
  return rational(sign * BigInt(digits), 10n ** BigInt(fractionDigits.length));
}
