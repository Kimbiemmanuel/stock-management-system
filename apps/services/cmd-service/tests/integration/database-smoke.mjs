import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { RequestService } from '../../dist/application/request-service.js';
import { PrismaRequestRepository } from '../../dist/infrastructure/repository.js';

const prisma = new PrismaClient();
const marker = randomUUID();
let requestId;
try {
  await prisma.$connect();
  const service = new RequestService(new PrismaRequestRepository(prisma), { issue: async () => ({ movementId: `db-test-${marker}` }) });
  const request = await service.create({ key: `cmd-db-${marker}`, requesterId: 'db-test-agent', departmentId: 'db-test-department', items: [{ productId: 'db-test-product', quantity: 2 }] });
  requestId = request.id;
  await service.decide(request.id, 'db-test-manager', true);
  await service.commit(request.id, 'db-test-storekeeper');
  await service.execute(request.id, 'db-test-storekeeper', `cmd-op-${marker}`);
  const [stored, histories, outbox] = await Promise.all([
    prisma.internalRequest.findUnique({ where: { id: request.id } }),
    prisma.requestHistory.count({ where: { requestId: request.id } }),
    prisma.outboxEvent.count({ where: { aggregateId: request.id } }),
  ]);
  assert.equal(stored?.status, 'FULFILLED');
  assert.equal(histories, 4, 'request and three state transitions should be retained');
  assert.equal(outbox, 4, 'request creation and each state transition should have durable outbox events');
  console.log('CMD PostgreSQL integration passed: persisted request lifecycle, history and transactional outbox.');
} finally {
  if (requestId) {
    await prisma.outboxEvent.deleteMany({ where: { aggregateId: requestId } });
    await prisma.internalRequest.deleteMany({ where: { id: requestId } });
  }
  await prisma.$disconnect();
}
