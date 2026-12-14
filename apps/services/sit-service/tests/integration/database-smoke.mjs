import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { PrismaLocationSafetyAdapter } from '../../dist/infrastructure/database/location-safety.js';
import { PrismaTransferLocationAdapter } from '../../dist/infrastructure/database/transfer-location-adapter.js';
import { PrismaTransferRepository } from '../../dist/infrastructure/database/transfer-repository.js';
import { TransferService } from '../../dist/application/transfers/transfer-service.js';

const prisma = new PrismaClient();
const base = `sit-db-check-${randomUUID()}`;
const ids = [];
let transferId;
try {
  await prisma.$connect();
  const shop = await prisma.location.create({ data: { name: `${base} shop`, normalizedName: `${base} shop`, type: 'SHOP', scopeId: 'root' } });
  ids.push(shop.id);
  const zone = await prisma.location.create({ data: { name: `${base} zone`, normalizedName: `${base} zone`, type: 'STORAGE_ZONE', scopeId: shop.id, parentId: shop.id } });
  ids.push(zone.id);
  assert.equal(zone.parentId, shop.id, 'storage zone should reference its parent shop');
  await assert.rejects(
    prisma.location.create({ data: { name: `${base} SHOP`, normalizedName: `${base} shop`, type: 'SHOP', scopeId: 'root' } }),
    (error) => error?.code === 'P2002',
    'normalized duplicate sibling should be rejected by PostgreSQL unique index',
  );
  const destination = await prisma.location.create({ data: { name: `${base} destination`, normalizedName: `${base} destination`, type: 'SHOP', scopeId: 'root' } });
  ids.push(destination.id);
  const transferService = new TransferService(new PrismaTransferRepository(prisma), {
    dispatch: async () => ({ movementId: `${base}-dispatch` }),
    receive: async () => ({ movementId: `${base}-receipt`, discrepancy: true }),
  }, new PrismaTransferLocationAdapter(prisma));
  const transfer = await transferService.request({ idempotencyKey: `${base}-transfer`, requesterId: 'db-test-requester', sourceLocationId: shop.id, destinationLocationId: destination.id, lines: [
    { kind: 'SERIALIZED_ITEM', stockItemId: `${base}-qr-item` },
    { kind: 'BULK_PRODUCT', productId: `${base}-product`, quantity: 4 },
  ] });
  transferId = transfer.id;
  await transferService.decide(transfer.id, 'db-test-manager', true);
  await transferService.dispatch(transfer.id, 'db-test-storekeeper', `${base}-dispatch-op`);
  await transferService.receive(transfer.id, 'db-test-storekeeper', `${base}-receipt-op`, [{ kind: 'BULK_PRODUCT', productId: `${base}-product`, quantity: 4, receivedQuantity: 3 }]);
  const review = await prisma.transfer.findUnique({ where: { id: transfer.id }, include: { items: true, history: true } });
  assert.equal(review.items.length, 2);
  assert.equal(Number(review.items.find((item) => item.productId === `${base}-product`).receivedQty), 3);
  assert.equal(Number(review.items.find((item) => item.stockItemId === `${base}-qr-item`).receivedQty), 0);
  assert.equal(review.status, 'REVIEW');
  assert.equal(await prisma.outboxEvent.count({ where: { aggregateId: transfer.id } }), 4);
  const safety = new PrismaLocationSafetyAdapter(prisma, { hasStock: async () => false });
  assert.equal(await safety.canDeactivate(shop.id), false, 'an active transfer should block location deactivation');
  await transferService.resolveReview(transfer.id, 'db-test-manager', 'Partial receipt checked in integration test');
  assert.equal(await safety.canDeactivate(shop.id), true, 'an empty location without active transfers may be deactivated');
  const hasStockSafety = new PrismaLocationSafetyAdapter(prisma, { hasStock: async () => true });
  assert.equal(await hasStockSafety.canDeactivate(shop.id), false, 'STK-reported stock should block deactivation');
  console.log('PostgreSQL integration smoke passed: persistence, hierarchy FK, normalized unique index, transfer line types and outbox.');
} finally {
  if (transferId) { await prisma.outboxEvent.deleteMany({ where: { aggregateId: transferId } }); await prisma.transfer.delete({ where: { id: transferId } }); }
  await prisma.location.deleteMany({ where: { id: { in: ids }, type: 'STORAGE_ZONE' } });
  await prisma.location.deleteMany({ where: { id: { in: ids }, type: { not: 'STORAGE_ZONE' } } });
  await prisma.$disconnect();
}
