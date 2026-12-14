# Versioned event contracts

This directory holds versioned JSON Schema definitions for cross-service events. Schemas describe producer-owned facts; consumers must not infer missing business values. Event delivery is at least once. Producers persist events in a transactional outbox, retain the same `eventId` during retry, and consumers deduplicate that ID.

## Proposed v1 contracts

- `schemas/audit-event.v1.schema.json` — source-service critical-action event sent to the Audit service.
- `schemas/stock-movement-recorded.v1.schema.json` — Stock Management movement fact consumed by Product Accounting.
- `schemas/stock-position-snapshot.v1.schema.json` — opening/reconciliation snapshot required before ACC can safely apply the next ordered stock movement.
- `schemas/invoice-posted.v1.schema.json` — finalized invoice lines consumed by Product Accounting.
- `schemas/invoice-credit-note-issued.v1.schema.json` — finalized credit-note lines that reverse revenue from an original invoice.

The architecture depicts RabbitMQ. These contracts assume a durable topic exchange, versioned routing keys, publisher confirms, manual consumer acknowledgements, bounded retries and a dead-letter route. The exact exchange, queue names, delivery retention, credentials and operational limits must be agreed with the platform and source-service owners before production. No publisher or broker integration is claimed by these schema files alone.

## Contract rules

- `eventId` is globally unique and stable across redelivery.
- `schemaVersion` identifies the event schema; incompatible changes require a new major event version/routing key.
- Timestamps use RFC 3339 with an explicit UTC offset. Monetary amounts and quantities are decimal strings, never binary floating-point JSON numbers.
- A consumer acknowledges only after its durable transaction commits. Transient failures are retried with the same event ID; permanent contract failures are dead-lettered and surfaced for operator action.
- Events contain references and business facts only. Do not include credentials, payment secrets, or unnecessary personal data.
- `sourceService` is set or verified from authenticated publisher identity and is not trusted from an arbitrary event body.

## Status

These are implementation proposals approved for the ACC/HOD/AUD work. STK, INV and IAM owners still need to implement or explicitly adopt the corresponding producer/authentication interfaces. Production release requires contract tests against those owner services.
