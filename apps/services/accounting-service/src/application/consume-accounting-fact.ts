import { z } from 'zod';
import { compare, parseDecimal, rational } from '../domain/rational.js';

const id = z.string().trim().min(1).max(128);
const siteId = z.string().trim().min(1).max(64);
const currency = z.string().regex(/^[A-Z]{3}$/);
const decimal = z.string().regex(/^[0-9]+(\.[0-9]+)?$/);

export const stockMovementSchema = z.object({
  schemaVersion: z.literal('1.0.0'), eventId: id, movementId: id,
  aggregateVersion: z.string().regex(/^[1-9][0-9]*$/), occurredAt: z.string().datetime({ offset: true }),
  movementType: z.enum(['RECEIPT', 'ISSUE', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT']),
  siteId, productId: id, quantity: decimal, unitCost: decimal.optional(), currency,
  businessReference: z.object({ type: z.enum(['INVOICE', 'TRANSFER', 'INTERNAL_ORDER', 'ADJUSTMENT']), id, lineId: id.optional() }).strict().optional(),
}).strict();

export const stockSnapshotSchema = z.object({
  schemaVersion: z.literal('1.0.0'), eventId: id, snapshotId: id,
  aggregateVersion: z.string().regex(/^(0|[1-9][0-9]*)$/), asOf: z.string().datetime({ offset: true }),
  siteId, productId: id, quantity: decimal, inventoryValue: decimal, currency,
}).strict();

export const invoicePostedSchema = z.object({
  schemaVersion: z.literal('1.0.0'), eventId: id, invoiceId: id, siteId, currency,
  postedAt: z.string().datetime({ offset: true }),
  lines: z.array(z.object({ lineId: id, productId: id, quantity: decimal, netRevenueExTax: decimal }).strict()).min(1),
}).strict();

export const creditNoteSchema = z.object({
  schemaVersion: z.literal('1.0.0'), eventId: id, creditNoteId: id, originalInvoiceId: id,
  siteId, currency, issuedAt: z.string().datetime({ offset: true }),
  lines: z.array(z.object({ originalInvoiceLineId: id, productId: id, quantity: decimal, netCreditExTax: decimal }).strict()).min(1),
}).strict();

export type StockMovementFact = z.infer<typeof stockMovementSchema>;
export type StockSnapshotFact = z.infer<typeof stockSnapshotSchema>;
export type InvoicePostedFact = z.infer<typeof invoicePostedSchema>;
export type CreditNoteFact = z.infer<typeof creditNoteSchema>;
export type AccountingFactResult = { duplicate: boolean; status: 'CURRENT' | 'INCOMPLETE'; reason?: string };

export class PermanentAccountingFactError extends Error {
  constructor(message: string) { super(message); this.name = 'PermanentAccountingFactError'; }
}

export interface AccountingFactRepository {
  recordStockMovement(fact: StockMovementFact): Promise<AccountingFactResult>;
  recordStockSnapshot(fact: StockSnapshotFact): Promise<AccountingFactResult>;
  recordInvoicePosted(fact: InvoicePostedFact): Promise<AccountingFactResult>;
  recordCreditNote(fact: CreditNoteFact): Promise<AccountingFactResult>;
}

export interface AccountingValuationReader {
  getValuation(siteId: string, productId: string): Promise<{
    siteId: string; productId: string; currency: string; quantity: string | null;
    inventoryValue: string | null; averageUnitCost: string | null; completeness: 'COMPLETE' | 'INCOMPLETE';
    incompleteReasons: string[]; aggregateVersion: string; asOf: string | null;
  } | null>;
}

export type AccountingEventType = 'stock.movement.recorded.v1' | 'stock.position.snapshot.v1' | 'invoice.posted.v1' | 'invoice.credit-note-issued.v1';

export class ConsumeAccountingFact {
  constructor(private readonly repository: AccountingFactRepository) {}

  async execute(type: AccountingEventType, input: unknown): Promise<AccountingFactResult> {
    switch (type) {
      case 'stock.movement.recorded.v1': {
        const fact = stockMovementSchema.parse(input);
        positive(fact.quantity, 'quantity');
        if (['RECEIPT', 'TRANSFER_IN', 'ADJUSTMENT_IN'].includes(fact.movementType)) {
          if (fact.unitCost === undefined) throw new PermanentAccountingFactError('Incoming stock facts require unitCost');
          nonNegative(fact.unitCost, 'unitCost');
        }
        if (['TRANSFER_IN', 'TRANSFER_OUT'].includes(fact.movementType) && fact.businessReference?.type !== 'TRANSFER') {
          throw new PermanentAccountingFactError('Transfer stock facts require a TRANSFER businessReference');
        }
        return this.repository.recordStockMovement(fact);
      }
      case 'stock.position.snapshot.v1': {
        const fact = stockSnapshotSchema.parse(input);
        nonNegative(fact.quantity, 'quantity');
        nonNegative(fact.inventoryValue, 'inventoryValue');
        if (compare(parseDecimal(fact.quantity), rational(0n)) === 0 && compare(parseDecimal(fact.inventoryValue), rational(0n)) !== 0) {
          throw new PermanentAccountingFactError('Zero quantity cannot have a non-zero inventory value');
        }
        return this.repository.recordStockSnapshot(fact);
      }
      case 'invoice.posted.v1': {
        const fact = invoicePostedSchema.parse(input);
        for (const line of fact.lines) {
          positive(line.quantity, 'invoice line quantity');
          nonNegative(line.netRevenueExTax, 'netRevenueExTax');
        }
        return this.repository.recordInvoicePosted(fact);
      }
      case 'invoice.credit-note-issued.v1': {
        const fact = creditNoteSchema.parse(input);
        for (const line of fact.lines) {
          positive(line.quantity, 'credit-note line quantity');
          nonNegative(line.netCreditExTax, 'netCreditExTax');
        }
        return this.repository.recordCreditNote(fact);
      }
    }
  }
}

function positive(value: string, name: string): void {
  if (compare(parseDecimal(value), rational(0n)) <= 0) throw new PermanentAccountingFactError(`${name} must be greater than zero`);
}

function nonNegative(value: string, name: string): void {
  if (compare(parseDecimal(value), rational(0n)) < 0) throw new PermanentAccountingFactError(`${name} cannot be negative`);
}
