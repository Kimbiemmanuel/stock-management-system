import { PrismaClient } from '@prisma/client';
import type { TransferLocationPort } from '../../application/transfers/transfer-service.js';

export class PrismaTransferLocationAdapter implements TransferLocationPort {
  constructor(private readonly prisma: PrismaClient) {}
  async isActiveLocation(locationId: string): Promise<boolean> {
    return Boolean(await this.prisma.location.findFirst({ where: { id: locationId, active: true }, select: { id: true } }));
  }
}
