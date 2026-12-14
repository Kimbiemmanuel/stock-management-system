# AUD — Audit Service

AUD stores a protected chronological history of critical business actions, approvals, and events. It does not replace transaction records owned by other services.

## Implemented

- Node.js/TypeScript/Express foundation with validated configuration, structured HTTP logs, health routes, and consistent safe errors.
- Append-only PostgreSQL audit ledger with unique event IDs and a serialized SHA-256 previous-entry hash chain.
- Event ingestion, chronological filtering, site-scope filtering, idempotent identical delivery, conflicting duplicate rejection, and full-chain integrity verification.
- Database trigger that rejects updates and deletes on audit event rows.
- OpenAPI proposal at `docs/api/aud-openapi.yaml` and decision notes at `docs/architecture/audit-service-design.md`.

## Integration status and limits

The IAM adapter is intentionally fail-closed and unconfigured. Until it is connected to the approved IAM contract, audit endpoints return `IAM_UNAVAILABLE`; only health/status routes work in the default runtime. The HTTP event endpoint is a proposed ingress surface. The architecture report depicts RabbitMQ, but source-service publishers, event envelope agreement, broker retry/acknowledgment behavior, and RabbitMQ integration are not complete.

The `siteId` event field is proposed to support scoped audit searches. Exact IAM permissions and site-scope claims still require agreement. Export formats, retention, scheduled integrity checks, and external hash checkpoints are also open. The hash chain detects changes to the current ledger, but cannot prove that a privileged operator did not rewrite both the ledger and chain head without an external checkpoint.

## Local development

Install Node.js LTS and PostgreSQL. Copy `.env.example` to `.env`, set a development-only `DATABASE_URL`, then run:

```powershell
npm install
npm run db:validate
npm run build
npm run db:deploy
npm test
npm run test:integration
npm run dev
```

`test:integration` requires a dedicated database whose name ends in `_test`. It appends a marked test event and does not delete audit records. Never point it at production or a demonstration database with data to preserve.

The API listens on port `3040` by default. `GET /` returns service status, `/health/live` checks process liveness, and `/health/ready` checks database connectivity. Do not report the service as integrated until IAM and event delivery are configured and verified.
