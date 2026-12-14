# SIT transfer workflow and STK contract proposal

**Status:** Workflow approved by the user; STK contract proposal pending team agreement. No transfer business endpoints are implemented by this document.

## Approved workflow

```mermaid
stateDiagram-v2
  [*] --> PendingApproval: request submitted
  PendingApproval --> Rejected: manager rejects
  PendingApproval --> Approved: sending-site manager approves
  Approved --> InTransit: source storekeeper dispatches / STK confirms source movement
  InTransit --> Received: destination storekeeper confirms receipt / STK confirms destination movement
  InTransit --> Review: receipt discrepancy reported
  Review --> Received: discrepancy reviewed and resolved
  Rejected --> [*]
  Received --> [*]
```

Both storekeepers and general managers may request transfers, per user decision. The sending-site manager approves/rejects and may not approve their own request. Stock reservation occurs at dispatch. The source storekeeper confirms dispatch; the destination storekeeper confirms receipt and may report discrepancies. Partial receipt is allowed; a manager reviews discrepancies. SIT must not state dispatch/receipt completion until the appropriate STK movement confirmation is received. `Review` and the precise resolution outcome are proposed states requiring team confirmation.

## Proposed STK interface (not an existing integration)

Prefer an asynchronous, idempotent command/event exchange so SIT can persist intent and tolerate offline/retry conditions without holding an HTTP request open.

**Command:** `stock.transfer-movement.requested.v1`

```json
{
  "eventId": "<globally-unique-id>",
  "transferId": "<sit-transfer-id>",
  "operationId": "<idempotency-key>",
  "sourceLocationId": "<location-id>",
  "destinationLocationId": "<location-id>",
  "phase": "DISPATCH | RECEIPT",
  "items": [{ "stockReference": "<stk-owned-id>", "quantity": 1 }],
  "occurredAt": "<ISO-8601 timestamp>"
}
```

**Outcome event:** `stock.transfer-movement.confirmed.v1` or `stock.transfer-movement.rejected.v1`, correlated by `eventId`, `transferId`, and `operationId`, with STK movement identity and a rejection code when relevant. STK owns stock availability, reservations, item identities, and movement records. SIT owns the transfer request and its decision/history. STK must deduplicate `operationId`; SIT must deduplicate outcomes. Names, schema, broker routing, partial quantity semantics, and authority for each movement phase require STK/team agreement. No stock completion is inferred from command acceptance.

## Retry and offline proposal

SIT stores each accepted command and an outbox record in one local transaction. An outbox publisher retries unacknowledged commands with the same operation ID. STK deduplicates and returns/re-publishes the original outcome. SIT stores outcomes idempotently and records a visible sync/error state. Conflicting movements remain visible for reconciliation and are never overwritten by absolute quantity synchronization. The concrete sync component, local/cloud ownership of IDs, and offline authorization policy remain outside this contract until decided.

## Open technical decisions

- Agree the STK command and event schema, auth mechanism, message exchange/routing, and versioning.
- Confirm whether reserve-at-dispatch means atomic reservation plus source movement, or a separate reservation operation.
- Confirm item identifiers/quantity precision and how partial receipt/discrepancies are represented.
- Confirm who resolves a discrepancy and whether `Review` is an externally visible transfer state.
- Confirm event retention, retries, dead-letter handling, and offline conflict operator workflow.
