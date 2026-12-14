# AUD — Audit Service Design

## Requirements from the supplied use cases

- Business services submit critical-action events with an actor, action, affected record, timestamp, and outcome.
- AUD validates required metadata, prevents duplicate event ingestion, and keeps a protected history.
- Authorized auditors/supervisors can read events chronologically, filter by user, action, record and date, and export them.
- The integrity use case checks for missing, altered, or inconsistent records and reports when verification is incomplete.
- Ordinary users cannot edit or delete audit history. AUD supplements source-service transaction records and does not replace them.
- Read access must be limited to approved IAM permissions and data scope.

## Approved implementation choices

- Use an append-only PostgreSQL ledger with a SHA-256 previous-entry hash chain.
- Serialize writes against one chain head so concurrent service instances cannot produce competing chain order.
- Identical delivery of an existing event ID is treated as a safe retry; reusing an ID with different event data is rejected.
- Reads are chronological and honor a site scope supplied by the authorization boundary.

## Proposed event envelope

The current API proposal requires `eventId`, `actorId`, `action`, `recordType`, `recordId`, `occurredAt`, and `outcome`. `sourceService` is derived from authenticated service identity rather than trusted from the message body. Optional `siteId` is proposed to support site-scoped reads; the event catalog and site-reference semantics need agreement with the source services.

The ledger hashes the canonical version-1 envelope, sequence number, and prior hash. A database trigger blocks update/delete operations on stored audit events. A full chain verification recalculates every event in sequence and checks the stored chain head. This detects altered entries, missing sequence numbers, and a mismatched head. A party able to rewrite both the ledger and its head could still reconstruct a matching chain; an external checkpoint or write-once storage would be needed to protect against that level of privileged tampering.

## Dependencies and incomplete integrations

- IAM must supply authenticated service identity for ingestion and approved read/verify scopes. The runtime currently uses a fail-closed, unconfigured adapter, so audit endpoints return `IAM_UNAVAILABLE` until IAM is wired.
- The architecture report depicts RabbitMQ event delivery, but no versioned event catalog, envelope, broker credentials, retry/dead-letter policy, or source-service publisher contract exists. The HTTP endpoint is a proposed development/API boundary and is not a completed RabbitMQ integration.
- ACC/HOD and other services must agree which actions are critical, who the actor is for automated actions, stable event IDs, and the site attribution rules.

## Decisions still open

- Retention period and any legal/accounting holds. No expiry or purge job is implemented; the append-only trigger means deletion requires an explicitly approved archival/retention design.
- IAM permission identifiers, role mapping, and site-scope rules.
- Export formats, query-size limits, sensitive-field policy, and how to audit export requests.
- Whether integrity checks run on demand only or on a scheduled cadence, who receives failures, and where chain checkpoints should be anchored.
- Final event transport and durable retry/acknowledgment behavior for offline shops.

## Operational limits

The single chain-head lock gives straightforward, verifiable ordering but serializes ledger writes. The integrity endpoint scans in database batches but currently checks the whole chain; very large histories should move to a background verification job after performance targets are agreed. Local/offline event buffering and cloud reconciliation are not implemented because the Sync ownership and delivery contract remain undecided.
