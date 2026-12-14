import type { StockMovementPort, TransferLineInput } from '../../application/transfers/transfer-service.js';

export interface StockLocationSafetyPort { hasStock(locationId: string): Promise<boolean> }

export class UnconfiguredStockLocationSafetyAdapter implements StockLocationSafetyPort {
  async hasStock(): Promise<boolean> { throw new Error('STK safety check is not configured'); }
}

export class RestStockLocationSafetyAdapter implements StockLocationSafetyPort {
  constructor(private readonly baseUrl: string, private readonly serviceToken: string) {}
  async hasStock(locationId: string): Promise<boolean> {
    const response = await fetch(`${this.baseUrl}/internal/v1/locations/${encodeURIComponent(locationId)}/stock-safety`, { headers: { authorization: `Bearer ${this.serviceToken}` }, signal: AbortSignal.timeout(8_000) });
    const body = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok || typeof body.hasStock !== 'boolean') throw new Error('STK safety check is unavailable or returned an invalid response');
    return body.hasStock;
  }
}

export class UnconfiguredStockMovementAdapter implements StockMovementPort {
  async dispatch(): Promise<{ movementId: string }> { throw new Error('Stock Management integration is not configured'); }
  async receive(): Promise<{ movementId: string; discrepancy: boolean }> { throw new Error('Stock Management integration is not configured'); }
}

export class DevelopmentStockMovementAdapter implements StockMovementPort {
  async dispatch(input: Parameters<StockMovementPort['dispatch']>[0]) { return { movementId: `demo-dispatch-${input.operationId}` }; }
  async receive(input: Parameters<StockMovementPort['receive']>[0]) { return { movementId: `demo-receipt-${input.operationId}`, discrepancy: false }; }
}

export class DevelopmentStockLocationSafetyAdapter implements StockLocationSafetyPort {
  async hasStock(): Promise<boolean> { return false; }
}

export class RestStockMovementAdapter implements StockMovementPort {
  constructor(private readonly baseUrl: string, private readonly serviceToken: string) {}
  async dispatch(input: Parameters<StockMovementPort['dispatch']>[0]) {
    const response = await fetch(`${this.baseUrl}/internal/v1/stock-movements/dispatch`, {
      method: 'POST', headers: { authorization: `Bearer ${this.serviceToken}`, 'content-type': 'application/json', 'idempotency-key': input.operationId },
      body: JSON.stringify({ transferId: input.transferId, sourceLocationId: input.sourceLocationId, destinationLocationId: input.destinationLocationId, items: mapItems(input.lines) }),
      signal: AbortSignal.timeout(8_000),
    });
    return readMovementResponse(response);
  }
  async receive(input: Parameters<StockMovementPort['receive']>[0]) {
    const response = await fetch(`${this.baseUrl}/internal/v1/stock-movements/receipt`, {
      method: 'POST', headers: { authorization: `Bearer ${this.serviceToken}`, 'content-type': 'application/json', 'idempotency-key': input.operationId },
      body: JSON.stringify({ transferId: input.transferId, sourceLocationId: input.sourceLocationId, destinationLocationId: input.destinationLocationId, items: mapItems(input.lines) }),
      signal: AbortSignal.timeout(8_000),
    });
    const result = await readMovementResponse(response) as { movementId: string; discrepancy?: boolean };
    return { movementId: result.movementId, discrepancy: result.discrepancy ?? false };
  }
}

function mapItems(lines: Array<TransferLineInput & { receivedQuantity?: number }>) {
  return lines.map((line) => line.kind === 'SERIALIZED_ITEM'
    ? { kind: line.kind, stockItemId: line.stockItemId }
    : { kind: line.kind, productId: line.productId, quantity: line.receivedQuantity ?? line.quantity });
}
async function readMovementResponse(response: Response): Promise<any> {
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new Error(`Stock Management rejected movement (${response.status})`);
  if (typeof body.movementId !== 'string' || !body.movementId) throw new Error('Stock Management response omitted movementId');
  return body;
}
