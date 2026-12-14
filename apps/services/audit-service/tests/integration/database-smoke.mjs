import { randomUUID } from 'node:crypto';
import { PrismaClient } from '../../generated/client/index.js';
import { PrismaAuditEventRepository } from '../../dist/infrastructure/database/audit-event-repository.js';
import { AuditService } from '../../dist/application/audit-service.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const databaseName = new URL(url).pathname.replace(/^\//, '').split('?')[0];
if (!databaseName.endsWith('_test')) throw new Error('Refusing integration test: DATABASE_URL database name must end in _test');

const database = new PrismaClient();
const repository = new PrismaAuditEventRepository(database);
const service = new AuditService(repository);

try {
  const eventId = `integration-${randomUUID()}`;
  const event = {
    eventId,
    actorId: 'integration-test',
    action: 'TEST_EVENT',
    recordType: 'test-record',
    recordId: randomUUID(),
    siteId: 'integration-test-site',
    occurredAt: new Date(),
    outcome: 'SUCCESS',
  };
  const appended = await service.ingest('AUD_TEST', event);
  if (appended.duplicate) throw new Error('Expected a new audit event');
  const replay = await service.ingest('AUD_TEST', event);
  if (!replay.duplicate || replay.record.sequence !== appended.record.sequence) throw new Error('Duplicate delivery was not idempotent');
  const integrity = await service.verifyIntegrity();
  if (integrity.status !== 'valid') throw new Error(`Audit chain failed: ${JSON.stringify(integrity)}`);
  console.log(`PostgreSQL audit integration passed; appended sequence ${appended.record.sequence.toString()}; verified ${integrity.checkedEntries} records.`);
} finally {
  await database.$disconnect();
}
