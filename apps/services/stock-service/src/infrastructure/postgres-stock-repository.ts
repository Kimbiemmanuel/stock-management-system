import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Pool } from 'pg';
import type { StockRepository } from '../application/record-movement.js';
import { InsufficientStock, StockConflict, isIncoming, type MovementInput, type RecordedMovement, type StockPosition } from '../domain/stock.js';

export class PostgresStockRepository implements StockRepository {
  constructor(private readonly pool: Pool) {}
  async position(siteId: string, productId: string): Promise<StockPosition | null> {
    const result = await this.pool.query(
      'SELECT site_id, product_id, currency, quantity::text, inventory_value::text, aggregate_version::text FROM stock_positions WHERE site_id=$1 AND product_id=$2',
      [siteId, productId],
    );
    const row = result.rows[0];
    return row ? { siteId: row.site_id, productId: row.product_id, currency: row.currency, quantity: row.quantity, inventoryValue: row.inventory_value, aggregateVersion: row.aggregate_version } : null;
  }
  async record(input: MovementInput): Promise<RecordedMovement> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Serialize requests sharing an operation ID, including concurrent retries.
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['stock:operation:' + input.operationId]);
      const prior = await client.query('SELECT request_body, event_body FROM stock_movements WHERE operation_id=$1', [input.operationId]);
      if (prior.rows[0]) {
        if (!isDeepStrictEqual(prior.rows[0].request_body, input)) throw new StockConflict('Operation ID was used for a different movement');
        await client.query('COMMIT');
        return prior.rows[0].event_body as RecordedMovement;
      }
      const incoming = isIncoming(input.movementType);
      if (incoming) await client.query(
        'INSERT INTO stock_positions(site_id,product_id,currency,quantity,inventory_value,aggregate_version) VALUES($1,$2,$3,0,0,0) ON CONFLICT DO NOTHING',
        [input.siteId, input.productId, input.currency],
      );
      const position = await client.query(
        'SELECT currency, quantity::text, inventory_value::text, quantity >= $3::numeric AS sufficient, quantity = $3::numeric AS entire, CASE WHEN quantity > 0 THEN inventory_value / quantity ELSE 0 END::text AS average_cost FROM stock_positions WHERE site_id=$1 AND product_id=$2 FOR UPDATE',
        [input.siteId, input.productId, input.quantity],
      );
      const row = position.rows[0];
      if (!row || (!incoming && !row.sufficient)) throw new InsufficientStock('Insufficient stock');
      if (row.currency !== input.currency) throw new StockConflict('Currency differs from the stock position');
      const cost = incoming ? input.unitCost! : row.average_cost as string;
      const updated = await client.query(
        incoming
          ? 'UPDATE stock_positions SET quantity=quantity+$3::numeric, inventory_value=inventory_value+($3::numeric*$4::numeric), aggregate_version=aggregate_version+1 WHERE site_id=$1 AND product_id=$2 RETURNING aggregate_version::text'
          : 'UPDATE stock_positions SET quantity=quantity-$3::numeric, inventory_value=CASE WHEN quantity=$3::numeric THEN 0 ELSE inventory_value-(inventory_value*$3::numeric/quantity) END, aggregate_version=aggregate_version+1 WHERE site_id=$1 AND product_id=$2 RETURNING aggregate_version::text',
        incoming ? [input.siteId, input.productId, input.quantity, cost] : [input.siteId, input.productId, input.quantity],
      );
      const event: RecordedMovement = {
        schemaVersion: '1.0.0',
        movementId: randomUUID(), eventId: randomUUID(), aggregateVersion: updated.rows[0].aggregate_version,
        occurredAt: new Date().toISOString(), movementType: input.movementType, siteId: input.siteId,
        productId: input.productId, quantity: input.quantity, currency: input.currency,
        ...(incoming ? { unitCost: cost } : {}),
        ...(input.businessReference ? { businessReference: input.businessReference } : {}),
      };
      await client.query('INSERT INTO stock_movements(movement_id,operation_id,request_body,event_body) VALUES($1,$2,$3::jsonb,$4::jsonb)',
        [event.movementId, input.operationId, JSON.stringify(input), JSON.stringify(event)]);
      await client.query('INSERT INTO stock_outbox(event_id,movement_id,event_type,payload) VALUES($1,$2,$3,$4::jsonb)',
        [event.eventId, event.movementId, 'stock.movement.recorded.v1', JSON.stringify(event)]);
      await client.query('COMMIT');
      return event;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  }
}
