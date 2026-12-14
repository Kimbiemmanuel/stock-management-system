import { PrismaClient } from '@prisma/client';
import type { LocationSafetyPort } from '../../application/locations/location-service.js';
import type { StockLocationSafetyPort } from '../stock/stock-movement-adapter.js';

const activeStatuses = ['PENDING_APPROVAL', 'APPROVED', 'IN_TRANSIT', 'REVIEW'] as const;
export class PrismaLocationSafetyAdapter implements LocationSafetyPort {
  constructor(private readonly prisma: PrismaClient, private readonly stock: StockLocationSafetyPort) {}
  async canDeactivate(locationId: string): Promise<boolean> {
    const activeTransfer = await this.prisma.transfer.count({ where: { status: { in: [...activeStatuses] }, OR: [{ sourceLocationId: locationId }, { destinationLocationId: locationId }] } });
    if (activeTransfer > 0) return false;
    return !(await this.stock.hasStock(locationId));
  }
}
