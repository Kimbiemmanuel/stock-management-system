import { createHash } from 'node:crypto';

export const INITIAL_CHAIN_HASH = '0'.repeat(64);

export type AuditEventInput = {
  eventId: string;
  actorId: string;
  action: string;
  recordType: string;
  recordId: string;
  siteId?: string;
  occurredAt: Date;
  outcome: string;
};

export type AuditEventRecord = AuditEventInput & {
  sequence: bigint;
  sourceService: string;
  previousHash: string;
  entryHash: string;
  ingestedAt: Date;
};

export type AuditEventFilters = {
  afterSequence?: bigint;
  from?: Date;
  to?: Date;
  actorId?: string;
  action?: string;
  recordType?: string;
  recordId?: string;
  siteId?: string;
  sourceService?: string;
  limit: number;
};

export type SiteScope = 'all' | readonly string[];

export type IntegrityReport = {
  status: 'valid' | 'invalid';
  checkedEntries: number;
  lastSequence: string;
  firstBrokenSequence?: string;
};

export class DuplicateAuditEventError extends Error {
  constructor() {
    super('An event ID was reused with different event data');
    this.name = 'DuplicateAuditEventError';
  }
}

export function canonicalEvent(
  sequence: bigint,
  sourceService: string,
  input: AuditEventInput,
  previousHash: string,
): string {
  return JSON.stringify({
    canonicalizationVersion: 1,
    sequence: sequence.toString(),
    eventId: input.eventId,
    sourceService,
    actorId: input.actorId,
    action: input.action,
    recordType: input.recordType,
    recordId: input.recordId,
    siteId: input.siteId ?? null,
    occurredAt: input.occurredAt.toISOString(),
    outcome: input.outcome,
    previousHash,
  });
}

export function hashEvent(
  sequence: bigint,
  sourceService: string,
  input: AuditEventInput,
  previousHash: string,
): string {
  return createHash('sha256').update(canonicalEvent(sequence, sourceService, input, previousHash)).digest('hex');
}

export function sameEvent(record: AuditEventRecord, sourceService: string, input: AuditEventInput): boolean {
  return canonicalEvent(record.sequence, record.sourceService, record, record.previousHash)
    === canonicalEvent(record.sequence, sourceService, input, record.previousHash);
}
