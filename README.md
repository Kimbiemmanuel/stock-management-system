# Stock Management, QR Traceability and Invoicing System

This project is intended to support product and equipment tracking, stock operations, invoicing, payments, site transfers, audit, notifications, and head-office reporting. Its architecture is offline-first: essential shop operations must continue during an Internet outage, with synchronization between local operations and central services designed according to approved requirements.

## Architecture at a glance

The repository is organized as a monorepo for independently owned backend services and shared client applications and contracts. The system has local shop and central cloud environments. Exact shop hardware, deployment topology, service communication contracts, and cloud deployment configuration remain subject to the architecture documents and team decisions. No deployment platform is selected here.

The allocated backend services are:

| Code | Responsibility |
| --- | --- |
| IAM | Identity and Access Management |
| STK | Stock Management |
| INV | Invoicing |
| NOT | Notifications |
| PAY | Payment |
| SIT | Sites and Transfers |
| CMD | Internal Orders |
| ACC | Product Accounting |
| HOD | Head Office Dashboard / HQ Monitoring |
| AUD | Audit |

The architecture also depicts a Sync service. Its ownership and status as a separate microservice have not been confirmed; no Sync service is allocated in this repository foundation.

## Repository organization

- `apps/services/` — independently owned backend service placeholders.
- `apps/web-pos/` — browser-based point-of-sale application.
- `apps/mobile-pos/` — mobile point-of-sale application.
- `apps/head-office-web/` — head-office dashboard.
- `packages/api-contracts/` and `packages/event-contracts/` — shared contract placeholders.
- `packages/shared-logging/` — reserved for shared logging utilities if justified by the team.
- `infrastructure/` — deployment and infrastructure documentation/configuration as decisions are approved.
- `docs/` — requirements, architecture, API, decisions, and development documentation.
- `.github/workflows/` — CI workflow location.

Each service owns its business data. A service must not directly modify another service's database. Clients and services should use documented API and event contracts. Do not add a frontend per microservice.

## Development prerequisites

- Git.
- Node.js (the confirmed backend runtime choice).
- Additional runtimes, package managers, databases, brokers, and tools should be installed only when selected for the specific work. TypeScript, Express, PostgreSQL, Prisma, pnpm, Redis, RabbitMQ, and deployment technologies are not selected by this foundation.

No application dependencies are installed by this repository initialization. Follow the relevant service or application README once implementation begins.

## Team workflow

Keep `main` as the stable integration branch. Create a focused feature branch from the current base, make changes limited to the assigned work, and open a pull request for review. Include relevant tests and documentation for implemented features. Do not commit changes to another team's service without coordination. Never include secrets in source control. See `AGENTS.md` for project-wide engineering instructions.

## Project documents

Place approved functional requirements and use cases in `docs/requirements/`, architecture diagrams and deployment decisions in `docs/architecture/`, API material in `docs/api/`, and recorded team decisions in `docs/decisions/`. The SIT implementation should begin only after its approved use cases, entities, rules, and integration contracts are available for review.
