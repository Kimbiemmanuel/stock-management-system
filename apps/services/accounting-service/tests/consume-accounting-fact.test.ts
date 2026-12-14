import { describe, expect, it, vi } from 'vitest';
import { ConsumeAccountingFact, type AccountingFactRepository } from '../src/application/consume-accounting-fact.js';

function repository(): AccountingFactRepository {
  return {
    recordStockMovement: vi.fn(async () => ({ duplicate: false, status: 'CURRENT' as const })),
    recordStockSnapshot: vi.fn(async () => ({ duplicate: false, status: 'CURRENT' as const })),
    recordInvoicePosted: vi.fn(async () => ({ duplicate: false, status: 'CURRENT' as const })),
    recordCreditNote: vi.fn(async () => ({ duplicate: false, status: 'CURRENT' as const })),
  };
}

describe('ACC source fact ingestion', () => {
  it('validates and stores an authoritative stock movement', async () => {
    const repo = repository();
    const result = await new ConsumeAccountingFact(repo).execute('stock.movement.recorded.v1', {
      schemaVersion: '1.0.0', eventId: 'evt-1', movementId: 'mov-1', aggregateVersion: '1',
      occurredAt: '2026-12-14T10:00:00Z', movementType: 'RECEIPT', siteId: 'site-1',
      productId: 'product-1', quantity: '2', unitCost: '12.50', currency: 'USD',
    });
    expect(result).toEqual({ duplicate: false, status: 'CURRENT' });
    expect(repo.recordStockMovement).toHaveBeenCalledOnce();
  });

  it('requires a known opening position and unit cost for receipts', async () => {
    const repo = repository();
    const consumer = new ConsumeAccountingFact(repo);
    await expect(consumer.execute('stock.movement.recorded.v1', {
      schemaVersion: '1.0.0', eventId: 'evt-1', movementId: 'mov-1', aggregateVersion: '1',
      occurredAt: '2026-12-14T10:00:00Z', movementType: 'RECEIPT', siteId: 'site-1',
      productId: 'product-1', quantity: '2', currency: 'USD',
    })).rejects.toThrow('require unitCost');
    expect(repo.recordStockMovement).not.toHaveBeenCalled();
  });

  it('requires transfer references and positive movement quantities', async () => {
    const consumer = new ConsumeAccountingFact(repository());
    const transfer = {
      schemaVersion: '1.0.0', eventId: 'evt-1', movementId: 'mov-1', aggregateVersion: '1',
      occurredAt: '2026-12-14T10:00:00Z', movementType: 'TRANSFER_IN', siteId: 'site-1',
      productId: 'product-1', quantity: '2', unitCost: '8', currency: 'USD',
    };
    await expect(consumer.execute('stock.movement.recorded.v1', transfer)).rejects.toThrow('TRANSFER businessReference');
    await expect(consumer.execute('stock.movement.recorded.v1', { ...transfer, quantity: '0', businessReference: { type: 'TRANSFER', id: 't-1' } })).rejects.toThrow('greater than zero');
  });

  it('accepts a versioned authoritative position snapshot', async () => {
    const repo = repository();
    await new ConsumeAccountingFact(repo).execute('stock.position.snapshot.v1', {
      schemaVersion: '1.0.0', eventId: 'snapshot-event-1', snapshotId: 'snapshot-1', aggregateVersion: '0',
      asOf: '2026-12-14T10:00:00Z', siteId: 'site-1', productId: 'product-1', quantity: '10', inventoryValue: '105.75', currency: 'USD',
    });
    expect(repo.recordStockSnapshot).toHaveBeenCalledOnce();
  });

  it('stores posted sales net of tax and accepts a credit-note reversal reference', async () => {
    const repo = repository();
    const consumer = new ConsumeAccountingFact(repo);
    await consumer.execute('invoice.posted.v1', {
      schemaVersion: '1.0.0', eventId: 'invoice-event', invoiceId: 'invoice-1', siteId: 'site-1', currency: 'USD',
      postedAt: '2026-12-14T10:00:00Z', lines: [{ lineId: 'line-1', productId: 'product-1', quantity: '2', netRevenueExTax: '25.25' }],
    });
    await consumer.execute('invoice.credit-note-issued.v1', {
      schemaVersion: '1.0.0', eventId: 'credit-event', creditNoteId: 'credit-1', originalInvoiceId: 'invoice-1',
      siteId: 'site-1', currency: 'USD', issuedAt: '2026-12-15T10:00:00Z',
      lines: [{ originalInvoiceLineId: 'line-1', productId: 'product-1', quantity: '1', netCreditExTax: '12.625' }],
    });
    expect(repo.recordInvoicePosted).toHaveBeenCalledOnce();
    expect(repo.recordCreditNote).toHaveBeenCalledOnce();
  });
});
