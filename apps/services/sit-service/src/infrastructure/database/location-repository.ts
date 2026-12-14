import { PrismaClient, type LocationType as PrismaLocationType } from '@prisma/client';
import type { Location, LocationRepository, LocationType } from '../../application/locations/location-service.js';

export class PrismaLocationRepository implements LocationRepository {
  constructor(private readonly prisma: PrismaClient) {}
  async create(input: { id: string; name: string; type: LocationType; parentId: string | null; scopeId: string; normalizedName: string }): Promise<Location> {
    return await this.prisma.location.create({ data: { ...input, type: input.type as PrismaLocationType } }) as Location;
  }
  async findById(id: string): Promise<Location | null> { return await this.prisma.location.findUnique({ where: { id } }) as Location | null; }
  async list(): Promise<Location[]> { return await this.prisma.location.findMany({ orderBy: { name: 'asc' } }) as Location[]; }
  async update(id: string, patch: { name?: string; type?: LocationType; parentId?: string | null; scopeId?: string; normalizedName?: string; active?: boolean }): Promise<Location | null> {
    if (!(await this.prisma.location.findUnique({ where: { id }, select: { id: true } }))) return null;
    return await this.prisma.location.update({ where: { id }, data: { ...patch, type: patch.type as PrismaLocationType | undefined } }) as Location;
  }
}
