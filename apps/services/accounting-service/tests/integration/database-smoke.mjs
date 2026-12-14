import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PostgresAccountingRepository } from '../../dist/infrastructure/database/postgres-accounting-repository.js';
import { ConsumeAccountingFact } from '../../dist/application/consume-accounting-fact.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const databaseName = new URL(url).pathname.replace(/^\//, '').split('?')[0];
if (!databaseName.endsWith('_test')) throw new Error('Refusing integration test: DATABASE_URL database name must end in _test');
const marker = `acc-it-${randomUUID()}`;
const siteId = marker;
const productId = `${marker}-product`;
const pool = new Pool({ connectionString: url, application_name: 'acc-integration-test' });
const repository = new PostgresAccountingRepository(pool);
const service = new ConsumeAccountingFact(repository);

function movement(eventId, version, movementType, quantity, unitCost) {
  return {
    schemaVersion: '1.0.0', eventId, movementId: `${marker}-movement-${version}`, aggregateVersion: String(version),
    occurredAt: new Date().toISOString(), movementType, siteId, productId, quantity,
    ...(unitCost === undefined ? {} : { unitCost }), currency: 'USD',
  };
}

try {
  await repository.check();
  const snapshot = {
    schemaVersion: '1.0.0', eventId: `${marker}-snapshot-event`, snapshotId: `${marker}-snapshot`, aggregateVersion: '0',
    asOf: new Date().toISOString(), siteId, productId, quantity: '2', inventoryValue: '20', currency: 'USD',
  };
  assert.deepEqual(await service.execute('stock.position.snapshot.v1', snapshot), { duplicate: false, status: 'CURRENT' });
  const receipt = movement(`${marker}-v1`, 1, 'RECEIPT', '2', '30');
  assert.deepEqual(await service.execute('stock.movement.recorded.v1', receipt), { duplicate: false, status: 'CURRENT' });
  assert.deepEqual(await service.execute('stock.movement.recorded.v1', receipt), { duplicate: true, status: 'CURRENT' });

  const version3 = movement(`${marker}-v3`, 3, 'ISSUE', '1');
  assert.deepEqual(await service.execute('stock.movement.recorded.v1', version3), { duplicate: false, status: 'INCOMPLETE', reason: 'VERSION_GAP' });
  const version2 = movement(`${marker}-v2`, 2, 'RECEIPT', '1', '40');
  assert.deepEqual(await service.execute('stock.movement.recorded.v1', version2), { duplicate: false, status: 'CURRENT' });

  const position = await repository.getValuation(siteId, productId);
  assert.equal(position?.completeness, 'COMPLETE');
  assert.equal(position?.quantity, '4');
  assert.equal(position?.inventoryValue, '96');
  assert.equal(position?.averageUnitCost, '24');
  assert.equal(position?.aggregateVersion, '3');
  console.log('ACC PostgreSQL integration passed: opening snapshot, weighted average, idempotent retry, version-gap buffering and replay.');
} finally {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM acc_stock_movements WHERE site_id=$1 AND product_id=$2', [siteId, productId]);
    await client.query('DELETE FROM acc_invoice_lines WHERE site_id=$1', [siteId]);
    await client.query('DELETE FROM acc_credit_note_lines WHERE site_id=$1', [siteId]);
    await client.query('DELETE FROM acc_positions WHERE site_id=$1 AND product_id=$2', [siteId, productId]);
    await client.query('DELETE FROM acc_events WHERE event_id LIKE $1', [`${marker}%`]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}
