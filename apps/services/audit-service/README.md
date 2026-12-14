# AUD — Audit Service

AUD stores a protected chronological record of critical actions from business services. It supplements source-service transaction records and does not replace them.

## Implemented service core

- Node.js LTS, TypeScript, Express, PostgreSQL (`pg`), Zod, Pino, Vitest and Supertest.
- Versioned raw SQL migration runner with checksums; append-only event rows, unique event IDs and a serialized SHA-256 hash chain.
- RabbitMQ consumer for the approved routing-key pattern `audit.{SERVICE_CODE}.critical-action.v1`. Source identity is derived from the broker routing key, events are schema-validated, persisted before acknowledgment, duplicate delivery is idempotent, and retry/dead-letter routes are durable.
- IAM decision API adapter. It forwards the caller bearer plus the service credential and fails closed on deny, expiry, malformed response or unavailable IAM.
- Scoped chronological reads, integrity verification and bounded JSON/CSV export. Export requests are added to the audit ledger.
- Readiness requires PostgreSQL, IAM and RabbitMQ. Liveness only checks the process.

These are service-core implementations against the repository's proposed v1 contracts. They do not establish that the other service owners have implemented or adopted those contracts.

## Local development

Install Node.js LTS, PostgreSQL and RabbitMQ only when needed. Copy `.env.example` to `.env` and configure a dedicated local database and broker. Never use production credentials or data.

```powershell
npm install
npm run db:deploy
npm run db:validate
npm run build
npm test
npm run test:integration
npm run dev
```

`test:integration` requires `DATABASE_URL` to name a dedicated database ending in `_test`. It appends a uniquely marked test event and never deletes audit data. Run migrations against an existing development database only after backing it up; the migration preserves legacy version-1 chain entries.

The HTTP API listens on port `3040`. `GET /health/live` is liveness. `GET /health/ready` requires the database, IAM and event broker. `GET /audit-events`, `/audit-events/integrity`, and `/audit-events/export` require a bearer token and an IAM-approved permission. There is no HTTP event-ingestion route; source services publish via the agreed RabbitMQ contract.

## Operational limits and production gate

AUD deliberately refuses `NODE_ENV=production` until the following policy/operational components are agreed, implemented and verified:

- Numeric retention, legal holds, archival and purge rules. No deletion policy is guessed or enabled.
- Signed chain checkpoints to independently controlled write-once storage. A URL alone does not provide an implemented checkpoint writer or prove independent control.
- IAM owner adoption of the decision operation names, service credential mechanism, and site-scope policy.
- Source publisher outboxes, broker ACLs, publisher confirms, operational retry/DLQ monitoring and contract tests.
- Live PostgreSQL migration, backup/restore, broker outage/reconnect, security and load verification in the selected deployment environment.

The current global chain serializes appends and must be load-tested against agreed throughput. The dashboard and accounting repositories are separate services; AUD does not access their databases.
