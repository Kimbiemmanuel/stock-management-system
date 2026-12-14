import type { PrismaClient } from '../../../generated/client/index.js';
import {
  DuplicateAuditEventError,
  hashEvent,
  sameEvent,
  type AuditEventFilters,
  type AuditEventInput,
  type AuditEventRecord,
  type SiteScope,
} from '../../domain/audit-event.js';
import type { AppendResult, AuditEventRepository } from '../../application/audit-service.js';

type PrismaAuditEvent = {
  sequence: bigint;
  eventId: string;
  sourceService: string;
  actorId: string;
  action: string;
  recordType: string;
  recordId: string;
  siteId: string | null;
  occurredAt: Date;
  outcome: string;
  previousHash: string;
  entryHash: string;
  ingestedAt: Date;
};

function toRecord(row: PrismaAuditEvent): AuditEventRecord {
  return {
    sequence: row.sequence,
    eventId: row.eventId,
    sourceService: row.sourceService,
    actorId: row.actorId,
    action: row.action,
    recordType: row.recordType,
    recordId: row.recordId,
    ...(row.siteId === null ? {} : { siteId: row.siteId }),
    occurredAt: row.occurredAt,
    outcome: row.outcome,
    previousHash: row.previousHash,
    entryHash: row.entryHash,
    ingestedAt: row.ingestedAt,
  };
}

export class PrismaAuditEventRepository implements AuditEventRepository {
  constructor(private readonly database: PrismaClient) {}

  append(sourceService: string, event: AuditEventInput): Promise<AppendResult> {
    return this.database.$transaction(async (transaction) => {
      const heads = await transaction.$queryRaw<Array<{ id: string; lastSequence: bigint; lastHash: string }>>`
        SELECT "id", "lastSequence", "lastHash"
        FROM "AuditChainHead"
        WHERE "id" = 'primary'
        FOR UPDATE
      `;
      const head = heads[0];
      if (!head) throw new Error('Audit chain head is missing; apply database migrations first');

      const existing = await transaction.auditEvent.findUnique({ where: { eventId: event.eventId } });
      if (existing) {
        const record = toRecord(existing);
        if (!sameEvent(record, sourceService, event)) throw new DuplicateAuditEventError();
        return { record, duplicate: true };
      }

      const sequence = head.lastSequence + 1n;
      const previousHash = head.lastHash;
      const entryHash = hashEvent(sequence, sourceService, event, previousHash);
      const record = await transaction.auditEvent.create({
        data: {
          sequence,
          eventId: event.eventId,
          sourceService,
          actorId: event.actorId,
          action: event.action,
          recordType: event.recordType,
          recordId: event.recordId,
          siteId: event.siteId,
          occurredAt: event.occurredAt,
          outcome: event.outcome,
          previousHash,
          entryHash,
        },
      });
      await transaction.auditChainHead.update({
        where: { id: 'primary' },
        data: { lastSequence: sequence, lastHash: entryHash },
      });
      return { record: toRecord(record), duplicate: false };
    });
  }

  async list(filters: AuditEventFilters, siteScope: SiteScope): Promise<AuditEventRecord[]> {
    if (Array.isArray(siteScope) && siteScope.length === 0) return [];
    if (Array.isArray(siteScope) && filters.siteId && !siteScope.includes(filters.siteId)) return [];
    const siteFilter = siteScope === 'all'
      ? filters.siteId
      : filters.siteId ?? { in: [...siteScope] };

    const where = {
      ...(filters.afterSequence === undefined ? {} : { sequence: { gt: filters.afterSequence } }),
      ...(filters.from || filters.to ? {
        occurredAt: {
          ...(filters.from === undefined ? {} : { gte: filters.from }),
          ...(filters.to === undefined ? {} : { lte: filters.to }),
        },
      } : {}),
      ...(filters.actorId ? { actorId: filters.actorId } : {}),
      ...(filters.action ? { action: filters.action } : {}),
      ...(filters.recordType ? { recordType: filters.recordType } : {}),
      ...(filters.recordId ? { recordId: filters.recordId } : {}),
      ...(filters.sourceService ? { sourceService: filters.sourceService } : {}),
      ...(siteFilter === undefined ? {} : { siteId: siteFilter }),
    };
    const rows = await this.database.auditEvent.findMany({ where, orderBy: { sequence: 'asc' }, take: filters.limit });
    return rows.map(toRecord);
  }

  async forEachForIntegrity(visitor: (record: AuditEventRecord) => boolean): Promise<number> {
    const batchSize = 500;
    let afterSequence = 0n;
    let checked = 0;
    while (true) {
      const rows = await this.database.auditEvent.findMany({
        where: { sequence: { gt: afterSequence } },
        orderBy: { sequence: 'asc' },
        take: batchSize,
      });
      if (rows.length === 0) return checked;
      for (const row of rows) {
        checked += 1;
        const shouldContinue = visitor(toRecord(row));
        if (!shouldContinue) return checked;
        afterSequence = row.sequence;
      }
    }
  }

  async chainHead(): Promise<{ sequence: bigint; hash: string }> {
    const head = await this.database.auditChainHead.findUnique({ where: { id: 'primary' } });
    if (!head) throw new Error('Audit chain head is missing; apply database migrations first');
    return { sequence: head.lastSequence, hash: head.lastHash };
  }
}
