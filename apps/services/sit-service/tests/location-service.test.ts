import { describe, expect, it } from 'vitest';
import { LocationService, type Location, type LocationRepository } from '../src/application/locations/location-service.js';

class MemoryLocations implements LocationRepository {
  values: Location[] = [];
  async create(input: { id: string; name: string; type: Location['type']; parentId: string | null; scopeId: string; normalizedName: string }) {
    const duplicate = this.values.some((v) => (v.parentId ?? 'root') === input.scopeId && v.type === input.type && v.name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US') === input.normalizedName);
    if (duplicate) throw new Error('duplicate location');
    const now = new Date(); const row = { ...input, active: true, createdAt: now, updatedAt: now }; this.values.push(row); return row;
  }
  async findById(id: string) { return this.values.find((v) => v.id === id) ?? null; }
  async list() { return this.values; }
  async update(id: string, patch: { name?: string; type?: Location['type']; parentId?: string | null; scopeId?: string; normalizedName?: string }) {
    const found = await this.findById(id); if (!found) return null; Object.assign(found, patch); return found;
  }
}

describe('LocationService', () => {
  it('registers a location with a stable UUID and trimmed name', async () => {
    const result = await new LocationService(new MemoryLocations()).register({ name: '  Central Shop ', type: 'SHOP' });
    expect(result.name).toBe('Central Shop');
    expect(result.id).toMatch(/^[0-9a-f-]{36}$/i);
  });
  it('rejects a missing parent', async () => {
    await expect(new LocationService(new MemoryLocations()).register({ name: 'Zone A', type: 'STORAGE_ZONE', parentId: '3c221b25-bfc1-4be9-8d92-30bc247704de' })).rejects.toThrow('Parent location not found');
  });
  it('rejects a blank name', async () => {
    await expect(new LocationService(new MemoryLocations()).register({ name: '   ', type: 'SHOP' })).rejects.toThrow('Location name is required');
  });
  it('requires zones to belong to a shop or warehouse', async () => {
    await expect(new LocationService(new MemoryLocations()).register({ name: 'Zone A', type: 'STORAGE_ZONE' })).rejects.toThrow('Storage zones require a shop or warehouse parent');
  });
  it('rejects non-zone child locations', async () => {
    const repo = new MemoryLocations();
    const shop = await new LocationService(repo).register({ name: 'Main Shop', type: 'SHOP' });
    await expect(new LocationService(repo).register({ name: 'Child Shop', type: 'SHOP', parentId: shop.id })).rejects.toThrow('Only storage zones may have a parent');
  });
  it('normalizes duplicate names within the same parent and type', async () => {
    const service = new LocationService(new MemoryLocations());
    await service.register({ name: 'Central   Shop', type: 'SHOP' });
    await expect(service.register({ name: ' central shop ', type: 'SHOP' })).rejects.toThrow('duplicate location');
  });
  it('fails closed when deactivation has no stock safety integration', async () => {
    const repo = new MemoryLocations();
    const location = await new LocationService(repo).register({ name: 'Central Shop', type: 'SHOP' });
    await expect(new LocationService(repo).setActive(location.id, false)).rejects.toThrow('STK safety check is not configured');
  });
  it('blocks deactivation when the stock safety check reports the location is in use', async () => {
    const repo = new MemoryLocations();
    const location = await new LocationService(repo).register({ name: 'Central Shop', type: 'SHOP' });
    await expect(new LocationService(repo, { canDeactivate: async () => false }).setActive(location.id, false)).rejects.toThrow('Location has stock or active transfers');
  });
});
