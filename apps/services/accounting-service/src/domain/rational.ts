export type Rational = { numerator: bigint; denominator: bigint };

function gcd(left: bigint, right: bigint): bigint {
  let a = left < 0n ? -left : left;
  let b = right < 0n ? -right : right;
  while (b !== 0n) [a, b] = [b, a % b];
  return a === 0n ? 1n : a;
}

export function rational(numerator: bigint, denominator = 1n): Rational {
  if (denominator === 0n) throw new Error('Denominator cannot be zero');
  const sign = denominator < 0n ? -1n : 1n;
  const divisor = gcd(numerator, denominator);
  return { numerator: (numerator / divisor) * sign, denominator: (denominator / divisor) * sign };
}

export function parseDecimal(value: string): Rational {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) throw new Error('Value must be a plain decimal string');
  const fractional = match[3] ?? '';
  const scale = 10n ** BigInt(fractional.length);
  const digits = BigInt(`${match[2]}${fractional}`);
  return rational(match[1] === '-' ? -digits : digits, scale);
}

export function add(a: Rational, b: Rational): Rational {
  return rational(a.numerator * b.denominator + b.numerator * a.denominator, a.denominator * b.denominator);
}

export function subtract(a: Rational, b: Rational): Rational {
  return rational(a.numerator * b.denominator - b.numerator * a.denominator, a.denominator * b.denominator);
}

export function multiply(a: Rational, b: Rational): Rational {
  return rational(a.numerator * b.numerator, a.denominator * b.denominator);
}

export function divide(a: Rational, b: Rational): Rational {
  if (b.numerator === 0n) throw new Error('Cannot divide by zero');
  return rational(a.numerator * b.denominator, a.denominator * b.numerator);
}

export function compare(a: Rational, b: Rational): number {
  const difference = a.numerator * b.denominator - b.numerator * a.denominator;
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

export function exactString(value: Rational): string {
  let remaining = value.denominator;
  let twos = 0;
  let fives = 0;
  while (remaining % 2n === 0n) { remaining /= 2n; twos += 1; }
  while (remaining % 5n === 0n) { remaining /= 5n; fives += 1; }
  if (remaining !== 1n) return `${value.numerator}/${value.denominator}`;
  const scale = Math.max(twos, fives);
  const multiplier = 10n ** BigInt(scale);
  const sign = value.numerator < 0n ? '-' : '';
  const digits = ((value.numerator < 0n ? -value.numerator : value.numerator) * multiplier / value.denominator)
    .toString().padStart(scale + 1, '0');
  if (scale === 0) return `${sign}${digits}`;
  const whole = digits.slice(0, -scale) || '0';
  const fraction = digits.slice(-scale).replace(/0+$/, '');
  return `${sign}${whole}${fraction ? `.${fraction}` : ''}`;
}
