import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PostgresAuditEventRepository } from '../../dist/infrastructure/database/postgres-audit-event-repository.js';
import { AuditService } from '../../dist/application/audit-service.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const databaseName = new URL(url).pathname.replace(/^\//, '').split('?')[0];
if (!databaseName.endsWith('_test')) throw new Error('Refusing integration test: DATABASE_URL database name must end in _test');

const database = new Pool({ connectionString: url, max: 2, application_name: 'audit-integration-test' });
const service = new AuditService(new PostgresAuditEventRepository(database));
try {
  const event = {
    schemaVersion: '1.0.0', eventId: `integration-${randomUUID()}`, actorId: 'integration-test',
    action: 'TEST_EVENT', recordType: 'test-record', recordId: randomUUID(), siteId: 'integration-test-site',
    occurredAt: new Date(), outcome: 'SUCCESS',
  };
  const first = await service.ingest('AUD', event);
  if (first.duplicate) throw new Error('Expected to append a unique test event');
  const replay = await service.ingest('AUD', event);
  if (!replay.duplicate || replay.record.sequence !== first.record.sequence) throw new Error('Duplicate event delivery was not idempotent');
  const integrity = await service.verifyIntegrity();
  if (integrity.status !== 'valid') throw new Error(`Audit integrity failed: ${JSON.stringify(integrity)}`);
  const found = await service.list({ afterSequence: first.record.sequence - 1n, limit: 1 }, ['integration-test-site']);
  if (found[0]?.eventId !== event.eventId) throw new Error('Site-scoped read did not return the inserted event');
  console.log(`PostgreSQL AUD integration passed: append, idempotent replay, site-scoped read, and ${integrity.checkedEntries} chain entries verified.`);
} finally { await database.end(); }
