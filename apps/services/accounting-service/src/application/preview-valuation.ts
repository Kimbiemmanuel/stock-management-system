import { parseDecimal } from '../domain/rational.js';
import { applyWeightedAverageMovement, valuationAsExactStrings, type ValuationMovement } from '../domain/weighted-average.js';

export type PreviewValuationInput = {
  currentPosition: { quantity: string; inventoryValue: string };
  movement: { kind: ValuationMovement; quantity: string; unitCost?: string };
};

export class PreviewValuationUseCase {
  execute(input: PreviewValuationInput) {
    const result = applyWeightedAverageMovement(
      { quantity: parseDecimal(input.currentPosition.quantity), inventoryValue: parseDecimal(input.currentPosition.inventoryValue) },
      input.movement.kind,
      input.movement.quantity,
      input.movement.unitCost,
    );
    return { previewOnly: true, authoritative: false, valuation: valuationAsExactStrings(result) };
  }
}
