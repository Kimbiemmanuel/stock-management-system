import type { Pool, PoolClient } from 'pg';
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

type AuditRow = {
  sequence: string | bigint; eventId: string; sourceService: string; actorId: string;
  action: string; recordType: string; recordId: string; siteId: string | null;
  schemaVersion: '1.0.0'; canonicalizationVersion: 1 | 2; correlationId: string | null; causationId: string | null;
  occurredAt: Date; outcome: 'SUCCESS' | 'FAILURE'; previousHash: string; entryHash: string; ingestedAt: Date;
};

function toRecord(row: AuditRow): AuditEventRecord {
  return {
    sequence: BigInt(row.sequence), eventId: row.eventId, sourceService: row.sourceService,
    actorId: row.actorId, action: row.action, recordType: row.recordType, recordId: row.recordId,
    schemaVersion: row.schemaVersion,
    canonicalizationVersion: row.canonicalizationVersion,
    ...(row.siteId === null ? {} : { siteId: row.siteId }),
    ...(row.correlationId === null ? {} : { correlationId: row.correlationId }),
    ...(row.causationId === null ? {} : { causationId: row.causationId }),
    occurredAt: row.occurredAt, outcome: row.outcome, previousHash: row.previousHash.trim(),
    entryHash: row.entryHash.trim(), ingestedAt: row.ingestedAt,
  };
}

const SELECT_COLUMNS = `"sequence","eventId","sourceService","actorId","action","recordType","recordId","siteId","schemaVersion","canonicalizationVersion","correlationId","causationId","occurredAt","outcome","previousHash","entryHash","ingestedAt"`;

export class PostgresAuditEventRepository implements AuditEventRepository {
  constructor(private readonly pool: Pool) {}

  async check(): Promise<void> { await this.pool.query('SELECT 1'); }

  async append(sourceService: string, event: AuditEventInput): Promise<AppendResult> {
    return this.transaction(async (client) => {
      const heads = await client.query<{ lastSequence: string | bigint; lastHash: string }>(
        'SELECT "lastSequence","lastHash" FROM "AuditChainHead" WHERE id=$1 FOR UPDATE', ['primary'],
      );
      const head = heads.rows[0];
      if (!head) throw new Error('Audit chain head is missing; apply database migration first');
      const existing = await client.query<AuditRow>(`SELECT ${SELECT_COLUMNS} FROM "AuditEvent" WHERE "eventId"=$1`, [event.eventId]);
      if (existing.rows[0]) {
        const record = toRecord(existing.rows[0]);
        if (!sameEvent(record, sourceService, event)) throw new DuplicateAuditEventError();
        return { record, duplicate: true };
      }
      const sequence = BigInt(head.lastSequence) + 1n;
      const previousHash = head.lastHash.trim();
      const entryHash = hashEvent(sequence, sourceService, event, previousHash);
      const inserted = await client.query<AuditRow>(`INSERT INTO "AuditEvent"
        ("sequence","eventId","sourceService","actorId","action","recordType","recordId","siteId","schemaVersion","canonicalizationVersion","correlationId","causationId","occurredAt","outcome","previousHash","entryHash")
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,2,$10,$11,$12,$13,$14,$15,$16) RETURNING ${SELECT_COLUMNS}`,
      [sequence.toString(), event.eventId, sourceService, event.actorId, event.action, event.recordType, event.recordId,
        event.siteId ?? null, event.schemaVersion, event.correlationId ?? null, event.causationId ?? null, event.occurredAt, event.outcome, previousHash, entryHash]);
      await client.query('UPDATE "AuditChainHead" SET "lastSequence"=$2,"lastHash"=$3,"updatedAt"=now() WHERE id=$1',
        ['primary', sequence.toString(), entryHash]);
      return { record: toRecord(inserted.rows[0]!), duplicate: false };
    });
  }

  async list(filters: AuditEventFilters, siteScope: SiteScope): Promise<AuditEventRecord[]> {
    if (Array.isArray(siteScope) && siteScope.length === 0) return [];
    if (Array.isArray(siteScope) && filters.siteId && !siteScope.includes(filters.siteId)) return [];
    const clauses: string[] = [];
    const values: unknown[] = [];
    const add = (clause: (parameter: string) => string, value: unknown) => {
      values.push(value);
      clauses.push(clause(`$${values.length}`));
    };
    if (filters.afterSequence !== undefined) add((p) => `"sequence">${p}`, filters.afterSequence.toString());
    if (filters.from) add((p) => `"occurredAt">=${p}`, filters.from);
    if (filters.to) add((p) => `"occurredAt"<=${p}`, filters.to);
    if (filters.actorId) add((p) => `"actorId"=${p}`, filters.actorId);
    if (filters.action) add((p) => `"action"=${p}`, filters.action);
    if (filters.recordType) add((p) => `"recordType"=${p}`, filters.recordType);
    if (filters.recordId) add((p) => `"recordId"=${p}`, filters.recordId);
    if (filters.sourceService) add((p) => `"sourceService"=${p}`, filters.sourceService);
    const requestedSite = filters.siteId;
    if (Array.isArray(siteScope)) add((p) => `"siteId"=ANY(${p}::text[])`, requestedSite ? [requestedSite] : [...siteScope]);
    else if (requestedSite) add((p) => `"siteId"=${p}`, requestedSite);
    values.push(filters.limit);
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const result = await this.pool.query<AuditRow>(`SELECT ${SELECT_COLUMNS} FROM "AuditEvent" ${where} ORDER BY "sequence" ASC LIMIT $${values.length}`, values);
    return result.rows.map(toRecord);
  }

  async readIntegritySnapshot(visitor: (record: AuditEventRecord) => boolean) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const headResult = await client.query<{ lastSequence: string | bigint; lastHash: string }>(
        'SELECT "lastSequence","lastHash" FROM "AuditChainHead" WHERE id=$1', ['primary'],
      );
      const head = headResult.rows[0];
      if (!head) throw new Error('Audit chain head is missing; apply database migration first');
      const lastSequence = BigInt(head.lastSequence);
      let afterSequence = 0n;
      let checkedEntries = 0;
      let keepReading = true;
      while (keepReading) {
        const result = await client.query<AuditRow>(`SELECT ${SELECT_COLUMNS} FROM "AuditEvent"
          WHERE "sequence">$1 AND "sequence"<=$2 ORDER BY "sequence" ASC LIMIT 500`, [afterSequence.toString(), lastSequence.toString()]);
        if (result.rows.length === 0) break;
        for (const row of result.rows) {
          const record = toRecord(row);
          checkedEntries += 1;
          afterSequence = record.sequence;
          if (!visitor(record)) { keepReading = false; break; }
        }
      }
      await client.query('COMMIT');
      return { checkedEntries, head: { sequence: lastSequence, hash: head.lastHash.trim() } };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  }

  private async transaction<T>(action: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await action(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  }
}
