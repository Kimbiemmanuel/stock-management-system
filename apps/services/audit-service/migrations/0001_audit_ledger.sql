CREATE TABLE IF NOT EXISTS "AuditChainHead" (
    "id" VARCHAR(32) NOT NULL,
    "lastSequence" BIGINT NOT NULL DEFAULT 0,
    "lastHash" CHAR(64) NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "AuditChainHead_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AuditEvent" (
    "sequence" BIGINT NOT NULL,
    "eventId" VARCHAR(128) NOT NULL,
    "sourceService" VARCHAR(64) NOT NULL,
    "actorId" VARCHAR(128) NOT NULL,
    "action" VARCHAR(128) NOT NULL,
    "recordType" VARCHAR(128) NOT NULL,
    "recordId" VARCHAR(128) NOT NULL,
    "siteId" VARCHAR(64),
    "schemaVersion" VARCHAR(16) NOT NULL DEFAULT '1.0.0',
    "canonicalizationVersion" SMALLINT NOT NULL DEFAULT 1,
    "correlationId" VARCHAR(128),
    "causationId" VARCHAR(128),
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "outcome" VARCHAR(32) NOT NULL,
    "previousHash" CHAR(64) NOT NULL,
    "entryHash" CHAR(64) NOT NULL,
    "ingestedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("sequence")
);

ALTER TABLE "AuditEvent" ADD COLUMN IF NOT EXISTS "schemaVersion" VARCHAR(16) NOT NULL DEFAULT '1.0.0';
ALTER TABLE "AuditEvent" ADD COLUMN IF NOT EXISTS "canonicalizationVersion" SMALLINT NOT NULL DEFAULT 1;
ALTER TABLE "AuditEvent" ADD COLUMN IF NOT EXISTS "correlationId" VARCHAR(128);
ALTER TABLE "AuditEvent" ADD COLUMN IF NOT EXISTS "causationId" VARCHAR(128);

CREATE UNIQUE INDEX IF NOT EXISTS "AuditEvent_eventId_key" ON "AuditEvent"("eventId");
CREATE UNIQUE INDEX IF NOT EXISTS "AuditEvent_entryHash_key" ON "AuditEvent"("entryHash");
CREATE INDEX IF NOT EXISTS "AuditEvent_occurredAt_sequence_idx" ON "AuditEvent"("occurredAt", "sequence");
CREATE INDEX IF NOT EXISTS "AuditEvent_actorId_occurredAt_idx" ON "AuditEvent"("actorId", "occurredAt");
CREATE INDEX IF NOT EXISTS "AuditEvent_action_occurredAt_idx" ON "AuditEvent"("action", "occurredAt");
CREATE INDEX IF NOT EXISTS "AuditEvent_recordType_recordId_idx" ON "AuditEvent"("recordType", "recordId");
CREATE INDEX IF NOT EXISTS "AuditEvent_siteId_occurredAt_idx" ON "AuditEvent"("siteId", "occurredAt");
CREATE INDEX IF NOT EXISTS "AuditEvent_sourceService_occurredAt_idx" ON "AuditEvent"("sourceService", "occurredAt");

INSERT INTO "AuditChainHead" ("id", "lastSequence", "lastHash", "updatedAt")
VALUES ('primary', 0, repeat('0', 64), CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

CREATE OR REPLACE FUNCTION prevent_audit_event_mutation() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'Audit events are append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "AuditEvent_append_only" ON "AuditEvent";
CREATE TRIGGER "AuditEvent_append_only"
BEFORE UPDATE OR DELETE ON "AuditEvent"
FOR EACH ROW EXECUTE FUNCTION prevent_audit_event_mutation();

DROP TRIGGER IF EXISTS "AuditEvent_no_truncate" ON "AuditEvent";
CREATE TRIGGER "AuditEvent_no_truncate"
BEFORE TRUNCATE ON "AuditEvent"
FOR EACH STATEMENT EXECUTE FUNCTION prevent_audit_event_mutation();
