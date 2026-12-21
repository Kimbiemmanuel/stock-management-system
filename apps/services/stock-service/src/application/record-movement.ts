import { movementInputSchema, type MovementInput, type RecordedMovement, type StockPosition } from '../domain/stock.js';

export interface StockRepository {
  record(input: MovementInput): Promise<RecordedMovement>;
  position(siteId: string, productId: string): Promise<StockPosition | null>;
}
export class RecordMovement {
  constructor(private readonly repository: StockRepository) {}
  execute(input: unknown): Promise<RecordedMovement> {
    return this.repository.record(movementInputSchema.parse(input));
  }
}
