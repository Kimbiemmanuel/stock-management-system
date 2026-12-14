import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { PrismaLocationRepository } from '../../src/infrastructure/database/location-repository.js';
import { LocationService } from '../../src/application/locations/location-service.js';

const prisma = new PrismaClient();
const repository = new PrismaLocationRepository(prisma);
const service = new LocationService(repository);
const ids: string[] = [];
const unique = `sit-test-${Date.now()}`;

beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => {
  await prisma.location.deleteMany({ where: { id: { in: ids }, type: 'STORAGE_ZONE' } });
  await prisma.location.deleteMany({ where: { id: { in: ids }, type: { not: 'STORAGE_ZONE' } } });
  await prisma.$disconnect();
});

describe('PostgreSQL location integration', () => {
  it('persists stable identifiers and enforces normalized sibling uniqueness', async () => {
    const first = await service.register({ name: `${unique}  Store`, type: 'SHOP' });
    ids.push(first.id);
    expect(first.id).toMatch(/^[0-9a-f-]{36}$/i);
    await expect(service.register({ name: `${unique.toUpperCase()} store`, type: 'SHOP' })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('allows a storage zone under a shop and returns it when queried', async () => {
    const shop = await service.register({ name: `${unique}-parent`, type: 'SHOP' });
    ids.push(shop.id);
    const zone = await service.register({ name: `${unique}-zone`, type: 'STORAGE_ZONE', parentId: shop.id });
    ids.push(zone.id);
    expect((await service.get(zone.id))?.parentId).toBe(shop.id);
  });
});
