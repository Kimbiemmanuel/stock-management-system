# AUD — Audit Service Design

## Requirements extracted from supplied use cases

- Business services submit critical action events with an actor, action, affected record, timestamp and outcome.
- AUD validates required metadata, prevents duplicate ingestion and preserves a protected history.
- Authorized auditors/supervisors can read events chronologically, filter by user, action, record and date, and export them.
- Integrity verification detects missing, altered or inconsistent entries and reports verification status.
- Ordinary users cannot edit or delete audit history. AUD supplements, but does not replace, the source service's transaction record.
- Read access is limited by IAM permission and approved site scope.

## Approved design and implemented service core

- PostgreSQL append-only ledger with unique event IDs and serialized SHA-256 hash-chain appends. A database trigger rejects row updates/deletes and table truncation.
- Identical deliveries are idempotent; conflicting reuse of an event ID is rejected.
- RabbitMQ event ingestion uses the `AuditEventV1` schema and routing key `audit.{SERVICE_CODE}.critical-action.v1`. AUD derives source identity from the routing key, validates the body, commits before acknowledgment, retries transient failures with delay, and sends malformed/conflicting/exhausted deliveries to a dead-letter queue.
- The source publisher must authenticate by broker ACL and provide a durable outbox with publisher confirms. Those source-side components are not yet implemented or verified.
- IAM decision adapter forwards the caller bearer and workload credential to the proposed decision endpoint; denied, expired, malformed or unavailable decisions do not grant access.
- HTTP offers scoped chronological reads, hash-chain verification and bounded JSON/CSV export. Export requests are themselves recorded.
- Readiness reports healthy only when PostgreSQL, IAM and RabbitMQ are reachable; liveness reports process health only.

## Current integration status

The IAM, Stock Management and Invoicing services are placeholders in this checkout. They must adopt the approved v1 permission/event interfaces and publish contract tests. IAM operation names, service credentials, role mapping, global scope, and site-less event access require live owner agreement and verification. The RabbitMQ topology and consumer are implemented locally, but broker ACLs, credentials, producer outboxes, delivery confirmations and end-to-end retries have not been tested with source publishers.

Database migrations and an integration smoke script are present, but require a reachable dedicated PostgreSQL database ending `_test`. They have not been applied or verified here.

## Security, retention and integrity decisions still required

- Approve numeric retention, legal holds, archival, purge and restore policy. No purge job is enabled.
- Choose an independently controlled, write-once checkpoint destination and signing-key owner. The local hash chain cannot detect an administrator rewriting both the ledger and chain head without external evidence.
- Approve export field sensitivity and global/site scope rules with IAM. Current export cap is 5000 rows.
- Establish recovery, retry/DLQ operations and alerts.

AUD refuses production mode until retention enforcement and signed external checkpoint operations are implemented and tested. A configured URL by itself does not satisfy this gate.

## Offline-first considerations and limits

When a shop cannot reach central RabbitMQ, source services need a durable local outbox and later retry with stable event IDs. AUD acknowledges only after PostgreSQL persistence; retries remain safe through event-ID deduplication. This service does not copy databases, implement local replication or assign ownership to the unconfirmed Sync service. Local shop deployment and replay behavior remain architecture decisions.

## Operational limits

One global chain-head lock serializes appends. Load-test against agreed throughput. Integrity verification scans the full chain in pages; high volumes may require a background process. Production operations also need backup/restore verification, secured DB privileges, TLS, secret rotation, broker monitoring, IAM contract tests and deployment-environment security/load testing.
