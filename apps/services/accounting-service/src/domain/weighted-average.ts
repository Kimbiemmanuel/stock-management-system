import { add, compare, divide, exactString, multiply, parseDecimal, rational, subtract, type Rational } from './rational.js';

export type ValuationPosition = { quantity: Rational; inventoryValue: Rational };
export type ValuationMovement = 'RECEIPT' | 'ISSUE' | 'TRANSFER_IN' | 'TRANSFER_OUT';
export type ValuationResult =
  | { status: 'complete'; position: ValuationPosition; movementValue: Rational; averageUnitCost: Rational | null }
  | { status: 'incomplete'; reason: 'INSUFFICIENT_SOURCE_QUANTITY'; position: ValuationPosition };

export function emptyPosition(): ValuationPosition {
  return { quantity: rational(0n), inventoryValue: rational(0n) };
}

export function applyWeightedAverageMovement(
  current: ValuationPosition,
  movement: ValuationMovement,
  quantityInput: string,
  unitCostInput?: string,
): ValuationResult {
  const quantity = parseDecimal(quantityInput);
  if (compare(quantity, rational(0n)) <= 0) throw new Error('Movement quantity must be positive');
  if (compare(current.quantity, rational(0n)) < 0 || compare(current.inventoryValue, rational(0n)) < 0) {
    throw new Error('Current valuation position cannot be negative');
  }
  if (current.quantity.numerator === 0n && current.inventoryValue.numerator !== 0n) {
    throw new Error('Zero quantity cannot have a non-zero inventory value');
  }

  const incoming = movement === 'RECEIPT' || movement === 'TRANSFER_IN';
  const outgoing = movement === 'ISSUE' || movement === 'TRANSFER_OUT';
  if (!incoming && !outgoing) throw new Error('Unsupported valuation movement');
  if (incoming) {
    if (unitCostInput === undefined) throw new Error('Incoming movement requires an approved unit cost');
    const unitCost = parseDecimal(unitCostInput);
    if (compare(unitCost, rational(0n)) < 0) throw new Error('Unit cost cannot be negative');
    const movementValue = multiply(quantity, unitCost);
    const newQuantity = add(current.quantity, quantity);
    const newValue = add(current.inventoryValue, movementValue);
    return { status: 'complete', position: { quantity: newQuantity, inventoryValue: newValue }, movementValue, averageUnitCost: divide(newValue, newQuantity) };
  }

  if (compare(quantity, current.quantity) > 0) {
    return { status: 'incomplete', reason: 'INSUFFICIENT_SOURCE_QUANTITY', position: current };
  }
  const movementValue = compare(quantity, current.quantity) === 0
    ? current.inventoryValue
    : multiply(divide(current.inventoryValue, current.quantity), quantity);
  const newQuantity = subtract(current.quantity, quantity);
  const newValue = newQuantity.numerator === 0n ? rational(0n) : subtract(current.inventoryValue, movementValue);
  return {
    status: 'complete',
    position: { quantity: newQuantity, inventoryValue: newValue },
    movementValue,
    averageUnitCost: newQuantity.numerator === 0n ? null : divide(newValue, newQuantity),
  };
}

export function valuationAsExactStrings(result: ValuationResult) {
  if (result.status === 'incomplete') {
    return { status: result.status, reason: result.reason, quantity: exactString(result.position.quantity), inventoryValue: exactString(result.position.inventoryValue) };
  }
  return {
    status: result.status,
    quantity: exactString(result.position.quantity),
    inventoryValue: exactString(result.position.inventoryValue),
    movementValue: exactString(result.movementValue),
    averageUnitCost: result.averageUnitCost === null ? null : exactString(result.averageUnitCost),
  };
}
