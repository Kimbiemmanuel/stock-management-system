import type { Pool, PoolClient } from 'pg';
import { compare, divide, exactString, parseDecimal, rational, type Rational } from '../../domain/rational.js';
import { applyWeightedAverageMovement, type ValuationMovement } from '../../domain/weighted-average.js';
import {
  PermanentAccountingFactError,
  type AccountingFactRepository,
  type AccountingFactResult,
  type CreditNoteFact,
  type InvoicePostedFact,
  type StockMovementFact,
  type StockSnapshotFact,
} from '../../application/consume-accounting-fact.js';

type PositionRow = {
  site_id: string; product_id: string; currency: string;
  quantity_numerator: string | null; quantity_denominator: string | null;
  inventory_value_numerator: string | null; inventory_value_denominator: string | null;
  aggregate_version: string; completeness: 'CURRENT' | 'INCOMPLETE'; incomplete_reason: string | null;
  as_of: Date | null;
};

type StoredEvent = { event_type: string; payload: unknown; processing_status: 'PENDING' | 'PROCESSED' | 'INCOMPLETE'; reason: string | null };

export class PostgresAccountingRepository implements AccountingFactRepository {
  constructor(private readonly pool: Pool) {}

  async check(): Promise<void> { await this.pool.query('SELECT 1'); }

  async recordStockMovement(fact: StockMovementFact): Promise<AccountingFactResult> {
    return this.transaction(async (client) => {
      const inserted = await this.insertEvent(client, fact.eventId, 'stock.movement.recorded.v1', fact);
      if (!inserted) return this.duplicateResult(client, fact.eventId, 'stock.movement.recorded.v1', fact);
      await this.lockAggregate(client, fact.siteId, fact.productId);
      const position = await this.getPosition(client, fact.siteId, fact.productId);
      if (position && position.currency !== fact.currency) {
        await this.markPositionIncomplete(client, fact.siteId, fact.productId, 'CURRENCY_MISMATCH');
        await this.markEvent(client, fact.eventId, 'INCOMPLETE', 'CURRENCY_MISMATCH');
        return { duplicate: false, status: 'INCOMPLETE', reason: 'CURRENCY_MISMATCH' };
      }
      if (!position || position.quantity_numerator === null) {
        await this.ensureIncompletePosition(client, fact.siteId, fact.productId, fact.currency, 'MISSING_OPENING_SNAPSHOT');
        await this.markEvent(client, fact.eventId, 'PENDING', 'MISSING_OPENING_SNAPSHOT');
        return { duplicate: false, status: 'INCOMPLETE', reason: 'MISSING_OPENING_SNAPSHOT' };
      }
      const expected = BigInt(position.aggregate_version) + 1n;
      const actual = BigInt(fact.aggregateVersion);
      if (actual > expected) {
        await this.markPositionIncomplete(client, fact.siteId, fact.productId, 'VERSION_GAP');
        await this.markEvent(client, fact.eventId, 'PENDING', 'VERSION_GAP');
        return { duplicate: false, status: 'INCOMPLETE', reason: 'VERSION_GAP' };
      }
      if (actual < expected) throw new PermanentAccountingFactError('Stock aggregate version is older than the current projection');
      const result = await this.applyMovement(client, position, fact);
      await this.replayContiguousPending(client, fact.siteId, fact.productId);
      return result;
    });
  }

  async recordStockSnapshot(fact: StockSnapshotFact): Promise<AccountingFactResult> {
    return this.transaction(async (client) => {
      const inserted = await this.insertEvent(client, fact.eventId, 'stock.position.snapshot.v1', fact);
      if (!inserted) return this.duplicateResult(client, fact.eventId, 'stock.position.snapshot.v1', fact);
      await this.lockAggregate(client, fact.siteId, fact.productId);
      const current = await this.getPosition(client, fact.siteId, fact.productId);
      const version = BigInt(fact.aggregateVersion);
      if (current && current.currency !== fact.currency) {
        throw new PermanentAccountingFactError('Stock snapshot currency differs from the current site/product position');
      }
      if (current && version < BigInt(current.aggregate_version)) {
        throw new PermanentAccountingFactError('Stock snapshot is older than the current projection');
      }
      const quantity = parseDecimal(fact.quantity);
      const inventoryValue = parseDecimal(fact.inventoryValue);
      if (current && version === BigInt(current.aggregate_version) && current.quantity_numerator !== null) {
        const samePosition = current.currency === fact.currency
          && sameRational(readRational(current.quantity_numerator, current.quantity_denominator), quantity)
          && sameRational(readRational(current.inventory_value_numerator, current.inventory_value_denominator), inventoryValue);
        if (!samePosition) throw new PermanentAccountingFactError('Conflicting stock snapshot at the current aggregate version');
      }
      await client.query(`
        INSERT INTO acc_positions(site_id, product_id, currency, quantity_numerator, quantity_denominator,
          inventory_value_numerator, inventory_value_denominator, aggregate_version, as_of, completeness, incomplete_reason)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'CURRENT',NULL)
        ON CONFLICT (site_id, product_id) DO UPDATE SET currency=EXCLUDED.currency,
          quantity_numerator=EXCLUDED.quantity_numerator, quantity_denominator=EXCLUDED.quantity_denominator,
          inventory_value_numerator=EXCLUDED.inventory_value_numerator, inventory_value_denominator=EXCLUDED.inventory_value_denominator,
          aggregate_version=EXCLUDED.aggregate_version, as_of=EXCLUDED.as_of, completeness='CURRENT', incomplete_reason=NULL, updated_at=now()`,
      [fact.siteId, fact.productId, fact.currency, quantity.numerator.toString(), quantity.denominator.toString(), inventoryValue.numerator.toString(), inventoryValue.denominator.toString(), version.toString(), fact.asOf]);
      await client.query(`UPDATE acc_events SET processing_status='PROCESSED',reason='SUPERSEDED_BY_SNAPSHOT',processed_at=now()
        WHERE event_type='stock.movement.recorded.v1' AND processing_status IN ('PENDING','INCOMPLETE')
          AND payload->>'siteId'=$1 AND payload->>'productId'=$2
          AND (payload->>'aggregateVersion')::numeric <= $3::numeric`, [fact.siteId, fact.productId, fact.aggregateVersion]);
      await this.markEvent(client, fact.eventId, 'PROCESSED', null);
      await this.replayContiguousPending(client, fact.siteId, fact.productId);
      const afterReplay = await this.getPosition(client, fact.siteId, fact.productId);
      return afterReplay?.completeness === 'CURRENT'
        ? { duplicate: false, status: 'CURRENT' }
        : { duplicate: false, status: 'INCOMPLETE', reason: afterReplay?.incomplete_reason ?? 'VERSION_GAP' };
    });
  }

  recordInvoicePosted(fact: InvoicePostedFact): Promise<AccountingFactResult> {
    return this.transaction(async (client) => {
      const inserted = await this.insertEvent(client, fact.eventId, 'invoice.posted.v1', fact);
      if (!inserted) return this.duplicateResult(client, fact.eventId, 'invoice.posted.v1', fact);
      for (const line of fact.lines) {
        const quantity = parseDecimal(line.quantity);
        const revenue = parseDecimal(line.netRevenueExTax);
        await client.query(`INSERT INTO acc_invoice_lines(invoice_id,line_id,event_id,site_id,product_id,currency,
          quantity_numerator,quantity_denominator,revenue_numerator,revenue_denominator,posted_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [fact.invoiceId, line.lineId, fact.eventId, fact.siteId, line.productId, fact.currency,
          quantity.numerator.toString(), quantity.denominator.toString(), revenue.numerator.toString(), revenue.denominator.toString(), fact.postedAt]);
      }
      await this.markEvent(client, fact.eventId, 'PROCESSED', null);
      return { duplicate: false, status: 'CURRENT' };
    });
  }

  recordCreditNote(fact: CreditNoteFact): Promise<AccountingFactResult> {
    return this.transaction(async (client) => {
      const inserted = await this.insertEvent(client, fact.eventId, 'invoice.credit-note-issued.v1', fact);
      if (!inserted) return this.duplicateResult(client, fact.eventId, 'invoice.credit-note-issued.v1', fact);
      for (const line of fact.lines) {
        const quantity = parseDecimal(line.quantity);
        const credit = parseDecimal(line.netCreditExTax);
        await client.query(`INSERT INTO acc_credit_note_lines(credit_note_id,original_invoice_id,original_invoice_line_id,event_id,
          site_id,product_id,currency,quantity_numerator,quantity_denominator,credit_numerator,credit_denominator,issued_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [fact.creditNoteId, fact.originalInvoiceId, line.originalInvoiceLineId, fact.eventId, fact.siteId, line.productId,
          fact.currency, quantity.numerator.toString(), quantity.denominator.toString(), credit.numerator.toString(), credit.denominator.toString(), fact.issuedAt]);
      }
      await this.markEvent(client, fact.eventId, 'PROCESSED', null);
      return { duplicate: false, status: 'CURRENT' };
    });
  }

  async getValuation(siteId: string, productId: string) {
    const result = await this.pool.query<PositionRow>('SELECT * FROM acc_positions WHERE site_id=$1 AND product_id=$2', [siteId, productId]);
    const row = result.rows[0];
    if (!row) return null;
    const complete = row.completeness === 'CURRENT' && row.quantity_numerator !== null;
    const quantity = complete ? readRational(row.quantity_numerator!, row.quantity_denominator!) : null;
    const value = complete ? readRational(row.inventory_value_numerator!, row.inventory_value_denominator!) : null;
    const average = quantity && value && compare(quantity, rational(0n)) > 0 ? divide(value, quantity) : null;
    const completeness: 'COMPLETE' | 'INCOMPLETE' = complete ? 'COMPLETE' : 'INCOMPLETE';
    return {
      siteId, productId, currency: row.currency,
      quantity: quantity ? exactString(quantity) : null,
      inventoryValue: value ? exactString(value) : null,
      averageUnitCost: average ? exactString(average) : null,
      completeness,
      incompleteReasons: complete ? [] : [row.incomplete_reason ?? 'MISSING_OPENING_SNAPSHOT'],
      aggregateVersion: row.aggregate_version,
      asOf: row.as_of?.toISOString() ?? null,
    };
  }

  private async applyMovement(client: PoolClient, position: PositionRow, fact: StockMovementFact): Promise<AccountingFactResult> {
    const current = {
      quantity: readRational(position.quantity_numerator!, position.quantity_denominator!),
      inventoryValue: readRational(position.inventory_value_numerator!, position.inventory_value_denominator!),
    };
    const movement: ValuationMovement = ['RECEIPT', 'TRANSFER_IN', 'ADJUSTMENT_IN'].includes(fact.movementType)
      ? 'RECEIPT' : 'ISSUE';
    const valuation = applyWeightedAverageMovement(current, movement, fact.quantity, fact.unitCost);
    if (valuation.status === 'incomplete') {
      await this.markEvent(client, fact.eventId, 'INCOMPLETE', valuation.reason);
      await this.markPositionIncomplete(client, fact.siteId, fact.productId, valuation.reason);
      return { duplicate: false, status: 'INCOMPLETE', reason: valuation.reason };
    }
    await client.query(`INSERT INTO acc_stock_movements(event_id,movement_id,site_id,product_id,currency,aggregate_version,movement_type,
      quantity_numerator,quantity_denominator,value_numerator,value_denominator,occurred_at,reference_type,reference_id,reference_line_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [fact.eventId, fact.movementId, fact.siteId, fact.productId, fact.currency, fact.aggregateVersion, fact.movementType,
      parseDecimal(fact.quantity).numerator.toString(), parseDecimal(fact.quantity).denominator.toString(), valuation.movementValue.numerator.toString(),
      valuation.movementValue.denominator.toString(), fact.occurredAt, fact.businessReference?.type ?? null,
      fact.businessReference?.id ?? null, fact.businessReference?.lineId ?? null]);
    const nextVersion = BigInt(fact.aggregateVersion);
    await client.query(`UPDATE acc_positions SET quantity_numerator=$3, quantity_denominator=$4,
      inventory_value_numerator=$5, inventory_value_denominator=$6, aggregate_version=$7, as_of=$8,
      completeness='CURRENT', incomplete_reason=NULL, updated_at=now() WHERE site_id=$1 AND product_id=$2`,
    [fact.siteId, fact.productId, valuation.position.quantity.numerator.toString(), valuation.position.quantity.denominator.toString(),
      valuation.position.inventoryValue.numerator.toString(), valuation.position.inventoryValue.denominator.toString(), nextVersion.toString(), fact.occurredAt]);
    await this.markEvent(client, fact.eventId, 'PROCESSED', null);
    return { duplicate: false, status: 'CURRENT' };
  }

  private async replayContiguousPending(client: PoolClient, siteId: string, productId: string): Promise<void> {
    while (true) {
      const position = await this.getPosition(client, siteId, productId);
      if (!position || position.quantity_numerator === null) return;
      const expected = (BigInt(position.aggregate_version) + 1n).toString();
      const pending = await client.query<{ event_id: string; payload: StockMovementFact }>(`SELECT event_id,payload FROM acc_events
        WHERE event_type='stock.movement.recorded.v1' AND processing_status='PENDING'
          AND payload->>'siteId'=$1 AND payload->>'productId'=$2 AND payload->>'aggregateVersion'=$3
        LIMIT 1 FOR UPDATE`, [siteId, productId, expected]);
      const row = pending.rows[0];
      if (!row) {
        const remaining = await client.query('SELECT 1 FROM acc_events WHERE event_type=$1 AND processing_status=$2 AND payload->>\'siteId\'=$3 AND payload->>\'productId\'=$4 LIMIT 1', ['stock.movement.recorded.v1', 'PENDING', siteId, productId]);
        if (remaining.rowCount) await this.markPositionIncomplete(client, siteId, productId, 'VERSION_GAP');
        return;
      }
      if (position.currency !== row.payload.currency) {
        await this.markEvent(client, row.event_id, 'INCOMPLETE', 'CURRENCY_MISMATCH');
        await this.markPositionIncomplete(client, siteId, productId, 'CURRENCY_MISMATCH');
        return;
      }
      const applied = await this.applyMovement(client, position, row.payload);
      if (applied.status !== 'CURRENT') return;
    }
  }

  private async ensureIncompletePosition(client: PoolClient, siteId: string, productId: string, currency: string, reason: string) {
    await client.query(`INSERT INTO acc_positions(site_id,product_id,currency,aggregate_version,completeness,incomplete_reason)
      VALUES($1,$2,$3,0,'INCOMPLETE',$4) ON CONFLICT(site_id,product_id) DO NOTHING`, [siteId, productId, currency, reason]);
  }

  private async markPositionIncomplete(client: PoolClient, siteId: string, productId: string, reason: string) {
    await client.query(`UPDATE acc_positions SET completeness='INCOMPLETE',incomplete_reason=$3,updated_at=now() WHERE site_id=$1 AND product_id=$2`, [siteId, productId, reason]);
  }

  private async getPosition(client: PoolClient, siteId: string, productId: string): Promise<PositionRow | undefined> {
    return (await client.query<PositionRow>('SELECT * FROM acc_positions WHERE site_id=$1 AND product_id=$2 FOR UPDATE', [siteId, productId])).rows[0];
  }

  private async lockAggregate(client: PoolClient, siteId: string, productId: string) {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [JSON.stringify([siteId, productId])]);
  }

  private async insertEvent(client: PoolClient, eventId: string, eventType: string, payload: unknown): Promise<boolean> {
    const result = await client.query('INSERT INTO acc_events(event_id,event_type,payload,processing_status) VALUES($1,$2,$3,\'PENDING\') ON CONFLICT(event_id) DO NOTHING RETURNING event_id', [eventId, eventType, payload]);
    return (result.rowCount ?? 0) === 1;
  }

  private async duplicateResult(client: PoolClient, eventId: string, eventType: string, payload: unknown): Promise<AccountingFactResult> {
    const result = await client.query<StoredEvent>('SELECT event_type,payload,processing_status,reason FROM acc_events WHERE event_id=$1', [eventId]);
    const existing = result.rows[0];
    if (!existing || existing.event_type !== eventType || canonical(existing.payload) !== canonical(payload)) {
      throw new PermanentAccountingFactError('An event ID was reused with different event data');
    }
    return { duplicate: true, status: existing.processing_status === 'PROCESSED' ? 'CURRENT' : 'INCOMPLETE', ...(existing.reason ? { reason: existing.reason } : {}) };
  }

  private async markEvent(client: PoolClient, eventId: string, status: StoredEvent['processing_status'], reason: string | null) {
    await client.query('UPDATE acc_events SET processing_status=$2::text,reason=$3,processed_at=CASE WHEN $2::text=\'PROCESSED\' THEN now() ELSE NULL END WHERE event_id=$1', [eventId, status, reason]);
  }

  private async transaction<T>(action: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await action(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  }
}

function readRational(numerator: string | null, denominator: string | null): Rational {
  if (numerator === null || denominator === null) throw new Error('Accounting position is missing its opening snapshot');
  return rational(BigInt(numerator), BigInt(denominator));
}

function sameRational(left: Rational, right: Rational): boolean {
  return left.numerator === right.numerator && left.denominator === right.denominator;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
