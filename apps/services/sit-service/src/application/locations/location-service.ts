import { randomUUID } from 'node:crypto';

export type LocationType = 'SITE' | 'SHOP' | 'WAREHOUSE' | 'STORAGE_ZONE';
export interface Location { id: string; name: string; type: LocationType; parentId: string | null; active: boolean; createdAt: Date; updatedAt: Date }
export interface LocationRepository {
  create(input: { id: string; name: string; type: LocationType; parentId: string | null; scopeId: string; normalizedName: string }): Promise<Location>;
  findById(id: string): Promise<Location | null>;
  list(): Promise<Location[]>;
  update(id: string, patch: { name?: string; type?: LocationType; parentId?: string | null; scopeId?: string; normalizedName?: string; active?: boolean }): Promise<Location | null>;
}
export interface LocationSafetyPort { canDeactivate(locationId: string): Promise<boolean> }
const normalize = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
const ROOT_SCOPE = 'root';
export class LocationService {
  constructor(private readonly repository: LocationRepository, private readonly safety?: LocationSafetyPort) {}
  async register(input: { name: string; type: LocationType; parentId?: string | null }): Promise<Location> {
    const name = input.name.trim();
    if (!name) throw new Error('Location name is required');
    if (input.type === 'STORAGE_ZONE' && !input.parentId) throw new Error('Storage zones require a shop or warehouse parent');
    if (input.type !== 'STORAGE_ZONE' && input.parentId) throw new Error('Only storage zones may have a parent');
    if (input.parentId) {
      const parent = await this.repository.findById(input.parentId);
      if (!parent) throw new Error('Parent location not found');
      if (parent.type !== 'SHOP' && parent.type !== 'WAREHOUSE') throw new Error('Storage zones must belong to a shop or warehouse');
    }
    return this.repository.create({ id: randomUUID(), name: name.replace(/\s+/g, ' '), type: input.type, parentId: input.parentId ?? null, scopeId: input.parentId ?? ROOT_SCOPE, normalizedName: normalize(name) });
  }
  get(id: string) { return this.repository.findById(id); }
  list() { return this.repository.list(); }
  async setActive(id: string, active: boolean) {
    const current = await this.repository.findById(id);
    if (!current) return null;
    if (!active) {
      if (!this.safety) throw new Error('STK safety check is not configured');
      if (!(await this.safety.canDeactivate(id))) throw new Error('Location has stock or active transfers');
    }
    return this.repository.update(id, { active });
  }
  async update(id: string, patch: { name?: string; type?: LocationType; parentId?: string | null }) {
    if (patch.type && patch.type !== 'STORAGE_ZONE' && patch.parentId) throw new Error('Only storage zones may have a parent');
    if (patch.parentId) {
      const parent = await this.repository.findById(patch.parentId);
      if (!parent) throw new Error('Parent location not found');
      if (parent.type !== 'SHOP' && parent.type !== 'WAREHOUSE') throw new Error('Storage zones must belong to a shop or warehouse');
    }
    if (patch.name !== undefined) patch.name = patch.name.trim().replace(/\s+/g, ' ');
    const current = await this.repository.findById(id);
    if (!current) return null;
    const parentId = patch.parentId === undefined ? current.parentId : patch.parentId;
    const type = patch.type ?? current.type;
    if (type === 'STORAGE_ZONE' && !parentId) throw new Error('Storage zones require a shop or warehouse parent');
    if (type !== 'STORAGE_ZONE' && parentId) throw new Error('Only storage zones may have a parent');
    if (parentId) {
      const parent = await this.repository.findById(parentId);
      if (!parent) throw new Error('Parent location not found');
      if (parent.type !== 'SHOP' && parent.type !== 'WAREHOUSE') throw new Error('Storage zones must belong to a shop or warehouse');
    }
    const updatedName = patch.name ?? current.name;
    return this.repository.update(id, { ...patch, scopeId: parentId ?? ROOT_SCOPE, normalizedName: normalize(updatedName) });
  }
}
