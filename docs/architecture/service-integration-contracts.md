# ACC, HOD and AUD integration contracts

**Status:** Approved integration direction; v1 interfaces proposed for owner implementation. This repository currently contains placeholders rather than live STK, INV and IAM APIs. The contracts make the client boundaries testable but do not substitute for producer services.

## Product Accounting facts

ACC consumes the versioned Stock Management and Invoicing events in `packages/event-contracts/schemas/`. Stock movement facts are authoritative for quantity and approved movement cost. Posted invoice facts provide recognized sales after discount and excluding tax; credit notes reference the original invoice and reverse its revenue. ACC never reads source databases.

Before applying movements, ACC requires a Stock Management opening/reconciliation snapshot at a known `aggregateVersion`. Movement versions are contiguous per site/product aggregate; gaps remain pending and make valuation incomplete until replay or a newer authoritative snapshot repairs the projection. This prevents a new ACC deployment from assuming an empty shop is the real opening balance.

For a sale to be costed, INV must identify its site, product, invoice line, quantity and net revenue, and STK must identify the corresponding issue movement using the same invoice and line references. If no matching stock issue exists, or if facts arrive out of order, ACC reports that result as incomplete and does not invent cost. A reconciliation/replay interface and source sequence contract are required before production accounting close.

ACC carries the source currency and does not silently convert values. It preserves exact decimal precision internally and rounds only at an approved posting/report boundary. The supported currency set, rounding mode and cross-currency transfer policy remain configuration/accounting-owner inputs; no currency is hard-coded.

A credit note reverses the referenced invoice's net revenue. It does not by itself reverse cost of goods sold: cost is reversed only when STK confirms a corresponding accepted stock return, valued using the original issue's cost basis. INV and STK must preserve the original invoice-line reference so ACC can reconcile the two facts. If that link is missing, ACC reports margin as incomplete rather than assuming the goods were returned.

## Head Office Dashboard measures

HOD reads source-owned measures through `packages/api-contracts/openapi/dashboard-metrics.v1.yaml`. Initial owners are:

| Measures | Owner |
| --- | --- |
| On-hand quantity and operational stock alerts | STK |
| Inventory value, if required on the dashboard | ACC |
| Finalized sales measures | INV |
| Transfer counts by approved transfer status | SIT |
| Internal-order counts by approved request status | CMD |

Each source returns the measure definition/version, period, site, unit, optional currency, value, `asOf`, and freshness status. HOD filters to IAM-authorized sites, displays stale/missing results as such, and only aggregates comparable additive measures. It does not convert currencies, redefine sales or infer zero for missing data. Source owners must agree the exact metric catalog and freshness SLOs.

## IAM authorization

The proposed decision API is `packages/api-contracts/openapi/iam-authorization.v1.yaml`. The caller's bearer token is forwarded over TLS to IAM; a service credential authenticates HOD/AUD to IAM. IAM returns the principal, approved permission and effective site scope. Services fail closed on unavailable or malformed decisions. Proposed least-privilege permissions are `audit:ingest`, `audit:read`, `audit:verify`, and `audit:export`; IAM must adopt these names or publish its own mapping.

HOD requires a dashboard-read decision and effective site list. AUD ingestion derives the source service from authenticated publisher identity; human actor identity is recorded from the producer's trusted request context. A site-scoped auditor cannot see events with no site ID; those require an explicitly authorized global scope. IAM token format, service credentials, TLS/mTLS arrangement, claim mapping and permission names require IAM owner implementation and tests.

## AUD delivery, retention and integrity

Audit events use `packages/event-contracts/schemas/audit-event.v1.schema.json` and a durable source-side outbox. RabbitMQ delivery is at least once with stable event IDs, publisher confirms, bounded retries and a dead-letter route. AUD deduplicates before acknowledging. The existing database append-only trigger and hash chain remain in place.

No deletion or retention job is enabled until the organization sets a numeric retention period, legal-hold behavior and archive/purge process. Recommended stronger integrity evidence is a signed periodic chain checkpoint written to independently controlled, write-once storage. The storage provider, signing-key ownership and checkpoint schedule remain operational decisions. The current single global chain serializes writes; its throughput must be load-tested before production scale is approved.

## Release gates

- STK, INV, IAM, SIT and CMD owners adopt and implement their endpoints/events and publish contract tests.
- ACC has durable event ingestion, duplicate/order-gap handling, source reconciliation, currency/rounding configuration, closed-period reporting and migration-tested persistence.
- HOD has live IAM scope enforcement, all required source adapters, agreed metric definitions and freshness SLOs.
- AUD has live IAM, broker delivery, dead-letter/retry operations, approved retention/export policy, PostgreSQL migration tests and external checkpoint operation.
- All services pass security, failure/retry, database, backup/restore and load tests in the selected deployment environment.

Until those gates pass, show the completed service cores and tests as development progress, not as a fully integrated production system.
