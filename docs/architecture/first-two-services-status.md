# SIT and CMD implementation status

Updated 13 December 2026 after PostgreSQL and live HTTP verification.

## SIT — Sites and Transfers

**Implemented:** site/location registration, retrieval, listing, updates and activation/deactivation; parent-child location rules; normalized sibling duplicate rejection; PostgreSQL migrations; transfer creation for QR-tracked items and bulk quantities; request idempotency; active endpoint validation; requester cannot approve their own transfer; approval/rejection; dispatch; partial receipt; discrepancy review resolution; append-only transition history; transactional outbox rows; and safety checks that block deactivation for active SIT transfers or STK-reported stock.

**Database ownership:** SIT stores locations, transfer intent/lines, state history and outbox messages. STK remains authoritative for availability, QR item details and all stock movements.

**Verified:** Prisma schema validation/build; 20 unit/API tests; deployed migrations; PostgreSQL integration through partial receipt, persisted received quantities, discrepancy review/resolution and outbox; hierarchy/duplicate constraints and both transfer/stock deactivation guards; live HTTP transfer ending in `RECEIVED`.

**Not integrated:** real IAM token/permission verification, agreed STK endpoints and schemas, event broker publisher/consumer, outbox retry worker, durable offline operation reconciliation and conflict resolution across local/cloud instances. The proposed REST adapter is isolated and disabled without credentials. Development demo auth/stock mocks are restricted to `NODE_ENV=development`.

## CMD — Internal Orders

**Implemented:** create and retrieve internal requisitions; department and positive product quantity validation; request idempotency; approve/reject; record storekeeper commitment; request issue through a Stock Management port; fulfill only after a movement acknowledgment; append-only status history; and transactional outbox rows. Its PostgreSQL schema and migration are independent from SIT.

**Requirements left open in the supplied use-case specification:** required business fields, whether requesters may approve their own requests, partial execution and cancellation, and the commitment signature/approval method. Accordingly, partial delivery and cancellation were not invented. The use case does not claim an IAM role matrix has been approved.

**Verified:** Prisma schema validation/build; 7 unit/API tests; migration applied; PostgreSQL integration through the full persisted lifecycle with four history rows and four outbox events; live HTTP requisition ending in `FULFILLED`.

**Not integrated:** real IAM and STK contract; CMD mock acknowledgments are development-only. No outbox publisher or offline synchronization worker is deployed.

## Demo environment

The repeatable PowerShell walkthrough is [`scripts/demo-two-services.ps1`](../../scripts/demo-two-services.ps1); the audience guide is [`two-service-demo.md`](../development/two-service-demo.md). API contracts are [`sit-openapi.yaml`](../api/sit-openapi.yaml) and [`cmd-openapi.yaml`](../api/cmd-openapi.yaml).

## Next engineering work

1. Have IAM and STK teams agree token claims/permissions, stock movement and stock safety APIs/events, idempotency behavior, and the authenticated service-to-service mechanism.
2. Replace the development adapters and add contract tests against those agreed interfaces.
3. Build durable outbox publishing and offline reconciliation only once ownership, sync protocol, retries and conflict policy are agreed.
4. Confirm CMD's remaining business rules before implementing any additional states or controls.
