import { z } from 'zod';

const id = z.string().trim().min(1).max(128);
const decimal = z.string().regex(/^(0|[1-9]\d*)(\.\d+)?$/).max(60);
const positive = decimal.refine(value => /[1-9]/.test(value), 'Must be positive');
export const saleInput = z.object({
  operationId: id, customerId: id, siteId: z.string().min(1).max(64),
  currency: z.string().regex(/^[A-Z]{3}$/),
  lines: z.array(z.object({ lineId: id, productId: id, quantity: positive, netRevenueExTax: decimal }).strict()).min(1),
}).strict().refine(value => new Set(value.lines.map(line => line.lineId)).size === value.lines.length, 'Line IDs must be unique');
export type SaleInput = z.infer<typeof saleInput>;
export interface Sale { id: string; input: SaleInput; stockMovementId?: string }
export interface Invoice { id: string; number: string; saleId: string; postedAt: string; fact: unknown }
export interface SalesRepository {
  // Must return the same sale for identical retries and reject changed input for an existing operation ID.
  recordPending(input: SaleInput): Promise<Sale>;
  confirmStock(saleId: string, movementId: string): Promise<Sale>;
  // Must atomically assign a unique approved invoice number and persist the immutable invoice and outbox fact.
  issueInvoice(saleId: string): Promise<Invoice>;
}
export interface SaleStockPort {
  issue(input: { operationId: string; saleId: string; siteId: string; lines: SaleInput['lines'] }): Promise<{ movementId: string }>;
}
export class SalesService {
  constructor(private readonly sales: SalesRepository, private readonly stock: SaleStockPort) {}
  async record(input: unknown): Promise<Sale> {
    const parsed = saleInput.parse(input);
    const sale = await this.sales.recordPending(parsed);
    if (sale.stockMovementId) return sale;
    const movement = await this.stock.issue({ operationId: parsed.operationId, saleId: sale.id, siteId: parsed.siteId, lines: parsed.lines });
    if (!movement.movementId) throw new Error('Stock movement was not confirmed');
    return this.sales.confirmStock(sale.id, movement.movementId);
  }
  issue(sale: Sale): Promise<Invoice> {
    if (!sale.stockMovementId) throw new Error('A confirmed stock movement is required');
    return this.sales.issueInvoice(sale.id);
  }
}
