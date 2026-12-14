# ACC — Product Accounting

ACC owns product valuation and accounting reports. It reads stock and invoicing facts through agreed interfaces; it must not update those services' data.

## Current implementation

ACC has an exact-rational weighted-average calculation core plus a PostgreSQL event/projection repository. It consumes versioned stock snapshots, stock movements, posted invoice lines and credit-note lines from RabbitMQ. Event ingestion is idempotent; stock movement versions are ordered per site/product; missing snapshots or version gaps mark valuation incomplete and are buffered until replay can continue. A durable consumer queue has retry and dead-letter routes. The new event and IAM/API proposals are under `packages/event-contracts/` and `packages/api-contracts/`.

`POST /valuation/preview` remains a caller-supplied demonstration and explicitly returns `previewOnly: true` and `authoritative: false`. There is not yet a production IAM-protected valuation/report API, report close/version workflow, invoice-to-stock cost reconciliation endpoint, or real STK/INV publisher in this repository. The source owners must adopt the contracts and run cross-service contract tests.

## Run and verify

Install Node.js LTS and PostgreSQL, copy `.env.example` to `.env`, set a development `DATABASE_URL` and `RABBITMQ_URL`, and run:

```powershell
npm install
npm run db:migrate
npm test
npm run build
npm run test:integration
npm run dev
```

The service listens on port `3050`. `/` reports process status, `/health/live` reports liveness, and `/health/ready` requires PostgreSQL, RabbitMQ, IAM and an approved currency scale/rounding policy. `GET /v1/sites/{siteId}/products/{productId}/valuation` enforces the IAM site scope and reports a policy version. The integration test requires a dedicated database whose name ends in `_test`; it writes and cleans only uniquely marked rows. It must never be pointed at production.

## Accounting decisions still required

- Confirm currency and how/when monetary values are rounded for postings and reports.
- Configure the supported currency set and posting/report rounding mode. No currency is hard-coded; internal fractions are exact.
- Implement and contract-test the approved Stock Management snapshot/movement and Invoicing invoice/credit-note publishers.
- Add the IAM-protected valuation/margin/report APIs and closed-period report workflow before exposing accounting results to users.
- Connect IAM authorization before exposing accountant or approver endpoints.

The approved costing method is weighted average per site. Changing the method requires general-manager approval and an effective date; this branch does not yet implement method changes or retroactive recalculation. Cross-currency transfer policy and numeric rounding policy are deliberately not guessed.
