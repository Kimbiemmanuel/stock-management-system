# SIT — Sites and Transfers

SIT owns shop/site, warehouse and storage-zone records plus stock-transfer requests and their history. It does not own product/stock data, QR item records, availability or stock movements. Those operations go through the Stock Management service (STK); SIT never connects to its database.

## Run locally

Requires Node.js LTS, npm and PostgreSQL with a dedicated SIT database.

```powershell
Copy-Item .env.example .env
npm install
npm run db:validate
npm run build
npm test
npm run db:deploy
npm run dev
```

`DATABASE_URL` must point to the SIT-owned database. `db:deploy` applies the versioned location and transfer migrations. Keep `.env` and credentials out of source control.

## Local supervisor demo only

The example environment enables `DEMO_AUTH_ENABLED=true` and `STOCK_ADAPTER=mock`, both accepted only when `NODE_ENV=development`. These local identities and fake stock movement confirmations are solely for showing SIT's site and transfer flows. They are not the real IAM or STK integrations. For any shared or production environment, disable both until the real contracts are configured.

Bearer tokens: `demo-site-admin`, `demo-requester`, `demo-manager`, `demo-storekeeper`. A demo transfer can be registered by the site admin; requested by requester; approved by a different manager; dispatched and received by a storekeeper. Requests accept either `SERIALIZED_ITEM` with the Stock Management item ID printed in the QR code, or `BULK_PRODUCT` with product ID and quantity.

## HTTP endpoints

- `GET /health/live`, `GET /health/ready`
- `GET /` — service information and health route links for browser checks.
- `POST /locations`, `GET /locations`, `GET /locations/{id}`, `PATCH /locations/{id}`, `PATCH /locations/{id}/status`
- `POST /transfers` (requires `Idempotency-Key`), `GET /transfers/{id}`
- `POST /transfers/{id}/decision`, `/dispatch`, `/receipt`, `/review-resolution`

Deactivation fails closed unless the STK stock-safety query is configured; it is blocked when SIT has a pending, approved, in-transit or review transfer for that location, or STK reports stock there. Confirm the proposed STK route and response before enabling it outside the local mock.

## Transfer lifecycle

`PENDING_APPROVAL` → `APPROVED` → `IN_TRANSIT` → `RECEIVED`. A rejection moves to `REJECTED`; a discrepancy moves to `REVIEW`, then a manager records a resolution and it moves to `RECEIVED`. SIT records each state transition and outbox event transactionally. The stock operation ID is retried unchanged. SIT only advances dispatch/receipt after STK returns a movement confirmation.

## Still awaiting team integration agreements

The proposed STK REST paths and IAM bearer/permission adapter are documented in `docs/architecture/sit-transfer-contract-proposal.md`; they are not team-approved contracts. There is no production IAM verifier, event broker publisher/consumer, durable outbox worker, or offline reconciliation protocol yet. The outbox rows are stored durably, but publishing/retry and synchronization remain integration work.
