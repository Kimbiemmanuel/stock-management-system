import {
  INITIAL_CHAIN_HASH,
  type AuditEventFilters,
  type AuditEventInput,
  type AuditEventRecord,
  type IntegrityReport,
  type SiteScope,
  hashEvent,
} from '../domain/audit-event.js';

export type AppendResult = { record: AuditEventRecord; duplicate: boolean };

export interface AuditEventRepository {
  append(sourceService: string, event: AuditEventInput): Promise<AppendResult>;
  list(filters: AuditEventFilters, siteScope: SiteScope): Promise<AuditEventRecord[]>;
  readIntegritySnapshot(visitor: (record: AuditEventRecord) => boolean): Promise<{
    checkedEntries: number;
    head: { sequence: bigint; hash: string };
  }>;
}

export class AuditService {
  constructor(private readonly repository: AuditEventRepository) {}

  ingest(sourceService: string, event: AuditEventInput): Promise<AppendResult> {
    return this.repository.append(sourceService, event);
  }

  list(filters: AuditEventFilters, siteScope: SiteScope): Promise<AuditEventRecord[]> {
    return this.repository.list(filters, siteScope);
  }

  async export(filters: AuditEventFilters, siteScope: SiteScope, maxRows = 5_000): Promise<{ items: AuditEventRecord[]; truncated: boolean }> {
    const items: AuditEventRecord[] = [];
    let afterSequence = filters.afterSequence;
    while (items.length < maxRows) {
      const pageLimit = Math.min(200, maxRows - items.length);
      const page = await this.repository.list({ ...filters, afterSequence, limit: pageLimit }, siteScope);
      if (page.length === 0) return { items, truncated: false };
      items.push(...page);
      afterSequence = page[page.length - 1]!.sequence;
      if (page.length < pageLimit) return { items, truncated: false };
    }
    return { items, truncated: true };
  }

  async verifyIntegrity(): Promise<IntegrityReport> {
    let previousHash = INITIAL_CHAIN_HASH;
    let expectedSequence = 1n;
    let checkedEntries = 0;
    let firstBrokenSequence: string | undefined;

    const snapshot = await this.repository.readIntegritySnapshot((record) => {
      const expectedHash = hashEvent(record.sequence, record.sourceService, record, previousHash, record.canonicalizationVersion);
      if (record.sequence !== expectedSequence || record.previousHash !== previousHash || record.entryHash !== expectedHash) {
        firstBrokenSequence = record.sequence.toString();
        return false;
      }
      previousHash = record.entryHash;
      expectedSequence += 1n;
      checkedEntries += 1;
      return true;
    });

    if (firstBrokenSequence) {
      return { status: 'invalid', checkedEntries, lastSequence: (expectedSequence - 1n).toString(), firstBrokenSequence };
    }

    const head = snapshot.head;
    const lastSequence = (expectedSequence - 1n).toString();
    if (head.sequence !== expectedSequence - 1n || head.hash !== previousHash) {
      return {
        status: 'invalid',
        checkedEntries,
        lastSequence,
        firstBrokenSequence: (expectedSequence - 1n).toString(),
      };
    }
    return { status: 'valid', checkedEntries, lastSequence };
  }
}
