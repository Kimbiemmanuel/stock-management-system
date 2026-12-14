# SIT service analysis and proposed design

> Historical analysis snapshot: this records the pre-implementation review and its then-open questions. For the implemented behavior and current outstanding work, see [`first-two-services-status.md`](first-two-services-status.md) and the live API contracts.

**Status:** Updated with user-validated scope decisions (2026-12-09); detailed contracts and selected business rules remain open.

## Source review and evidence

Reviewed the repository documents and the user-supplied team use-case specification and project progress report. The supplied documents provide SIT use cases and architecture context, but mark several multi-site and transfer decisions “À VALIDER.” A user review on 2026-12-09 confirmed the decisions listed below. No IAM/STK implementation contract was supplied.

This document separates source-document requirements, user-confirmed decisions, and recommendations. Proposed examples and shapes below are not approved contracts unless specifically confirmed below.

## User-confirmed decisions

- SIT manages shops/sites, warehouses and storage zones.
- The general manager may request a transfer.
- The sending-site manager approves or rejects; the requester cannot approve their own request.
- STK reserves stock at dispatch.
- The sending-site storekeeper confirms dispatch.
- The receiving-site storekeeper confirms receipt and reports discrepancies.
- Cross-site stock visibility remains in scope through an agreed STK contract; SIT will not query STK storage directly.
- Request, approve/reject, dispatch and receive are expected to be available offline, subject to the still-open STK outcome and conflict protocol.
- Use idempotency for retry/duplicate safety; record all transfer actions and status changes, with retention still TBD.
- Use the proposed API surface as a starting point and finalize contracts with the team.
- User approved Node.js, TypeScript, Express, PostgreSQL/Prisma, Zod and Vitest/Supertest for the service foundation.
- Apply system-wide operational requirements when supplied; otherwise leave them open.
- Sync is cross-cutting, not a separately allocated microservice.

These confirmations do not resolve initial site hierarchy, site fields/identifiers, partial receipt/discrepancy approval rules, exact IAM permission identifiers, STK request/event schemas, or offline conflict handling.

## Site-management detail extracted for Phase B

The team use-case specification's SIT-01 states that an administrator manages site/location records; the nominal flow captures a location name, type, and optional parent, validates required fields and uniqueness, and saves a stable location identity. Duplicate or invalid locations are rejected. Deactivation is blocked or requires controlled migration when stock or active transfers exist. The progress report maps site creation (shop or warehouse) to an administrator, site modification/deactivation to an administrator, and storage-zone management to a shop manager.

For the initial Phase B implementation, the source-backed fields are `id` (stable generated UUID), `name`, `type`, and nullable `parentId`; `active`, `createdAt`, and `updatedAt` support the source-stated deactivation and record management. The supported type set is site, shop, warehouse, and storage zone. This is the minimal implementation model, not a claim that these are the final full business fields. The exact uniqueness scope/case-folding, allowed parent-child type combinations, initial site count, and hierarchy depth remain unconfirmed.

There is a role conflict to resolve: the use-case document and progress report name a **storekeeper** as transfer requester, whereas the user's earlier validation selected **general manager**. Transfer authorization is not implemented until this actor conflict and IAM permission identifiers are settled. The site-management routes in Phase B do not claim to enforce IAM authorization; they must remain internal/development-only until the IAM contract is available.

## Purpose and scope

**Task-provided responsibility:** SIT manages business sites and their information; registers, views, lists, and updates sites; manages site status where requirements support it; initiates and manages stock transfers between sites; tracks transfer status/history; and coordinates stock movement operations with STK.

**Out of scope by ownership boundary:** SIT does not own products, stock records, stock availability, stock movements, inventory balances, or QR stock information. SIT must not read or write STK storage directly. No additional site, warehouse, location, approval, or fulfillment capabilities are assumed here.

## Requirements and use cases

The following use cases are explicitly stated in the task, but are not independently backed by repository requirements:

| ID | Task-stated use case | Status |
| --- | --- | --- |
| U1 | Register a site | Scope stated; actor, fields, validation and uniqueness rules unknown |
| U2 | View or list sites | Scope stated; filters, pagination and visibility unknown |
| U3 | Update site information | Scope stated; editable fields and lifecycle restrictions unknown |
| U4 | Manage site status | Conditional: only if approved requirements support it |
| U5 | Initiate/manage stock transfer between sites | Scope stated; lifecycle, authorization and fulfillment rules unknown |
| U6 | Track transfer status and history | Scope stated; status vocabulary and retention unknown |
| U7 | Coordinate stock movement operations with STK | Dependency stated; protocol and ownership handoff unknown |

### Actors and permissions

No actors or permission assignments are present in repository documents. Do not encode roles yet. Potential caller categories (for example, an authenticated shop user or another service) are hypotheses only and need IAM/team confirmation. IAM should authenticate callers and provide or support authorization decisions under an approved policy; SIT must enforce the approved action permissions at its application boundary.

## Functional requirements and business rules

**Explicit task scope:** site registration, viewing/listing, information updates, conditional site status management, transfer initiation/management, transfer status/history, and STK coordination.

**No confirmed business rules found.** Source/destination validity, whether a site can transfer to itself, permitted status transitions, quantity/line rules, reservation timing, approval requirements, cancellation, partial fulfillment, receiving/dispatch behavior, and transfer completion criteria all require specification. Do not infer these from the diagrams or examples in this draft.

Integrity requirements identified by the task (implementation details pending): validate both endpoint sites against SIT-owned data; prevent invalid or duplicate transfer commands; preserve transfer history and important-action traceability; and make retries safe. Exact constraints, idempotency scope/window, and audit ownership remain decisions.

## Non-functional requirements

**Task/overall architecture constraints:** offline-first operation is required at system level; services own their data; REST/JSON is used for external/local APIs and RabbitMQ is the stated asynchronous messaging technology in the supplied master architecture; internal services are not publicly exposed; pending operations must be durable and duplicate-safe; synchronization must not silently overwrite conflicting stock movements.

**Unknown for SIT:** availability/latency targets, RPO/RTO, data retention, throughput, privacy classification, observability SLOs, and exact API/event compatibility policy. The master architecture mentions N and N-1 compatibility for synchronization; SIT's protocol application needs confirmation.

## Proposed entities and relationships

These are conceptual candidates derived from scope, not approved schemas:

- **Site** — SIT-owned site identity and approved site information/status fields (all fields and identifiers TBD).
- **Transfer** — SIT-owned transfer intent and lifecycle metadata (fields, status values and versioning TBD).
- **Transfer history entry** — append-only record of approved status/action changes, or an equivalent audit mechanism (ownership/retention TBD).
- **Transfer line** — only if the approved use cases require multiple stock items per transfer; item identifiers and quantity semantics belong to the eventual contract and STK design.

Conceptual relationship: one source Site and one destination Site relate to a Transfer; a Transfer may have zero or more lines if confirmed; a Transfer may have zero or more history entries. This does not define cardinality constraints beyond the conceptual model.

### Conceptual ERD

```mermaid
erDiagram
  SITE ||--o{ TRANSFER : "source (proposed)"
  SITE ||--o{ TRANSFER : "destination (proposed)"
  TRANSFER ||--o{ TRANSFER_HISTORY : "history (proposed)"
  TRANSFER ||--o{ TRANSFER_LINE : "optional; confirm"
```

No column-level database design or migration can be responsibly specified until identifiers, required fields, constraints, lifecycle, and STK handoff semantics are approved. Recommendation: SIT owns its persistence and migrations; select a relational schema only after team approval of the persistence technology.

## Use-case diagram

Actors below are explicitly provisional because the source documents are missing.

```mermaid
flowchart LR
  Caller["Authenticated caller (actor TBD)"]
  STK["Stock Management (STK)"]
  subgraph SIT["SIT boundary"]
    Site["Register/view/list/update site"]
    Status["Manage site status (conditional)"]
    Transfer["Initiate/manage transfer"]
    History["View transfer status/history"]
  end
  Caller --> Site
  Caller --> Status
  Caller --> Transfer
  Caller --> History
  Transfer <--> STK
```

## Transfer workflow

This is a proposal showing integration questions, not an approved lifecycle. It deliberately avoids naming business statuses.

```mermaid
sequenceDiagram
  actor Caller
  participant SIT
  participant STK
  Caller->>SIT: Submit transfer command (contract TBD)
  SIT->>SIT: Authenticate/authorize and validate SIT-owned endpoint sites
  SIT->>SIT: Persist transfer intent and idempotency outcome (design TBD)
  SIT-->>Caller: Accepted/rejected result (semantics TBD)
  SIT->>STK: Request stock operation (API/event TBD)
  STK-->>SIT: Result or lifecycle event (contract TBD)
  SIT->>SIT: Record correlated status/history update
  Caller->>SIT: Query transfer status/history
  SIT-->>Caller: SIT-owned transfer view
```

Team decisions needed include whether the STK call is synchronous or event-driven, what acceptance means, how pending/rejected/partial outcomes work, and which service is authoritative for each status fact.

## Proposed API surface

No API contract exists in the repository. The following REST paths are proposals only; field names and response semantics require agreement. IDs and idempotency headers are illustrative placeholders, not requirements.

| Method and path | Intent | Request / response outline |
| --- | --- | --- |
| `POST /sites` | Register site | Request: approved site fields TBD. Response: created site representation TBD. |
| `GET /sites` | List sites | Query filters, pagination, and visibility TBD. Response: items and pagination metadata TBD. |
| `GET /sites/{siteId}` | View site | Response: site representation TBD. |
| `PATCH /sites/{siteId}` | Update site | Request: approved editable fields TBD. Response: updated representation TBD. |
| `POST /transfers` | Initiate transfer | Request: source/destination references and STK-recognized stock operation details TBD. Response: SIT transfer reference and acceptance semantics TBD. |
| `GET /transfers/{transferId}` | View status | Response: SIT-owned transfer view with correlated STK state only as agreed. |
| `GET /transfers/{transferId}/history` | View history | Response: ordered history representation and visibility policy TBD. |
| `GET /transfers` | List transfers | Filters, pagination, site scoping, and authorization TBD. |

Potential update/cancel/approve/dispatch/receive endpoints are intentionally omitted until use cases confirm them. Establish common error format, versioning, concurrency behavior, and idempotency contract before implementation.

Illustrative request only (not an agreed payload):

```json
{
  "sourceSiteId": "<site-id>",
  "destinationSiteId": "<site-id>",
  "items": "<STK-defined transfer payload pending agreement>"
}
```

Illustrative response only:

```json
{
  "transferId": "<SIT-transfer-id>",
  "status": "<status vocabulary pending agreement>",
  "createdAt": "<timestamp format pending agreement>"
}
```

## Events and service dependencies

No event definitions or contract files exist. Candidate message directions, pending team agreement:

- **SIT may publish:** site registered/updated/status changed (only if approved); transfer requested and SIT transfer state/history changed (names, schemas, delivery guarantees TBD).
- **SIT may consume:** STK stock-operation accepted/rejected/completed or movement outcome (event names and authoritative meaning TBD).
- **IAM:** authenticate requests through approved IAM mechanism; obtain/verify caller identity and authorization claims or decision. Token format, key distribution, service identity, permission vocabulary, and failure behavior TBD.
- **STK:** SIT needs an agreed operation to request a stock movement/transfer against STK-owned stock, plus a way to learn its durable outcome and correlate it with the SIT transfer. Whether stock availability/reservation is queried and whether STK accepts a transfer command synchronously or asynchronously are open questions. No integration is implemented.

Use versioned contracts and idempotent consumers if RabbitMQ is selected for these events. Define retry, dead-letter, ordering, correlation, and transactional-outbox behavior before relying on delivery. Do not represent this draft as an existing integration.

## Authentication, authorization, validation, errors

**Recommendation:** authenticate via the approved IAM-issued identity mechanism at the trusted API boundary and validate it at SIT; enforce action-level permissions in the application layer using approved permission claims/policy. Do not invent role names or grants. Service-to-service STK communication should use an approved authenticated identity. TLS and secret/key handling follow the platform security decisions.

Validate payload shape and size, required approved fields, identifier format, existence of both sites in SIT, and any approved status/transfer invariants. Reject source equals destination only if the team confirms that rule. Use a consistent error envelope with stable machine-readable codes, safe client messages, and correlation IDs; never leak secrets or internal traces. Define conflict and duplicate responses in API contracts.

## Offline-first and synchronization

The architecture requires continued essential local operations, but the local server and SIT sync protocol are undecided. Recommendation for review: persist accepted local commands durably before acknowledging them; attach globally unique operation/transfer identifiers and an idempotency key; maintain explicit pending/sync outcome state; retry with bounded backoff and observable failures; and reconcile through versioned commands/events, not database copying. Keep site master ownership and transfer facts attributable to their authoritative service. Preserve conflicting stock movement outcomes for reconciliation rather than silently overwriting them.

The following require approval: which site operations are allowed offline; which environment owns site IDs and site updates; whether transfers can be initiated offline; how local authorization is cached; how conflicts/overselling affect transfers; how pending STK interactions survive outages; and how N/N-1 compatibility and operator resolution work. Do not choose local deployment hardware/topology here.

## Clean Architecture and Node.js approach

**Recommendation:** implement a small Node.js service with four layers: `domain` (approved invariants and entities), `application` (use cases and ports), `infrastructure` (persistence, IAM/STK adapters, messaging), and `presentation` (HTTP transport, validation, error mapping). Keep controllers thin and test application/domain behavior without a database or network. Node.js is confirmed by the task; TypeScript, Express/Fastify, PostgreSQL, Prisma, and package tooling are not confirmed and should be selected by team decision.

TypeScript could improve contract clarity and refactoring safety in a multi-service codebase, at the cost of compilation/tooling overhead. Express is widely familiar and lightweight, but requires deliberate middleware/validation conventions; a more batteries-included framework may improve structure while imposing framework-specific patterns. PostgreSQL could fit relational site/transfer records and transaction boundaries, but is not selected. Avoid adding these dependencies until approved.

## Testing strategy

- Unit tests for approved domain invariants and application use cases, including duplicate/idempotent command behavior.
- Adapter tests for persistence, IAM verification, STK communication, and message handling using controlled fakes or test dependencies.
- API integration tests for validation, authorization outcomes, error mapping, and persistence transactions.
- Contract tests for agreed IAM/STK API and event schemas, including version compatibility.
- End-to-end tests for approved site and transfer workflows, retries, duplicate delivery, and offline pending/reconciliation behavior.
- Migration tests only after a schema and persistence technology are approved.

Do not write tests that turn unapproved assumptions into de facto business rules.

## Open questions for supervisor/team

1. Where are the authoritative requirements, use cases, diagrams, and service allocation documents? What revisions are approved?
2. What site fields, identifiers, uniqueness rules, status values, and update/deactivation rules are approved?
3. Who may perform each site/transfer action, and what are the IAM permission names and scope rules?
4. What is the transfer lifecycle, including approvals, cancellation, partial fulfillment, dispatch/receipt, and completion?
5. What payload, item/quantity semantics, and correlation identifiers does STK require? Which service owns each lifecycle fact?
6. What STK REST/gRPC/event contracts exist or are planned, and how should SIT initiate movement and receive outcomes?
7. Are transfers allowed offline? What operations are allowed locally and how do conflicts resolve?
8. Is SYNC a separate service or shared capability, and who owns its contract?
9. What database, migration tool, Node.js language/framework, package manager, logging, and API documentation standards are selected?
10. What are SIT's retention, audit, availability, performance, and API compatibility requirements?

## Approval boundary and next step

This draft proposes a service structure and questions; it does not approve business behavior, data schema, API/event contract, technology stack, or deployment. Review this document against the source materials, resolve the open questions, and approve the SIT contract before implementation begins.
