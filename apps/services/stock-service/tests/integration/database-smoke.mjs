import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PostgresStockRepository } from '../../dist/infrastructure/postgres-stock-repository.js';
import { RecordMovement } from '../../dist/application/record-movement.js';
import { InsufficientStock, StockConflict } from '../../dist/domain/stock.js';

if (!process.env.DATABASE_URL || !new URL(process.env.DATABASE_URL).pathname.endsWith('_test')) {
  throw new Error('Use a dedicated PostgreSQL database ending in _test');
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const repo = new PostgresStockRepository(pool);
const record = new RecordMovement(repo);
const suffix = randomUUID();
const base = { siteId: 'test-site-' + suffix, productId: 'test-product-' + suffix, currency: 'NGN' };
try {
  const receipt = { ...base, operationId: 'receipt-' + suffix, movementType: 'RECEIPT', quantity: '10', unitCost: '12.50' };
  const first = await record.execute(receipt);
  assert.deepEqual(await record.execute(receipt), first);
  await assert.rejects(record.execute({ ...receipt, quantity: '11' }), StockConflict);
  const issue = { ...base, operationId: 'issue-' + suffix, movementType: 'ISSUE', quantity: '4' };
  await record.execute(issue);
  const position = await repo.position(base.siteId, base.productId);
  assert.equal(Number(position.quantity), 6);
  assert.equal(Number(position.inventoryValue), 75);
  assert.equal(position.aggregateVersion, '2');
  await assert.rejects(record.execute({ ...issue, operationId: 'excess-' + suffix, quantity: '7' }), InsufficientStock);
  const outbox = await pool.query('SELECT count(*)::int AS count FROM stock_outbox WHERE movement_id IN (SELECT movement_id FROM stock_movements WHERE operation_id = ANY($1))', [[receipt.operationId, issue.operationId]]);
  assert.equal(outbox.rows[0].count, 2);
  console.log('Stock PostgreSQL smoke passed: balances, duplicate operations, insufficient stock and outbox.');
} finally { await pool.end(); }
