# STK — Stock Management

The initial business core records movements and updates per-site product balances in PostgreSQL. Each movement, balance update and outbox entry is written in one transaction. Identical operations can be retried using the same operation ID.

The service is incomplete. Product and serialized item management, QR generation, transfer and internal-order adapters, event publishing, HTTP endpoints and live integrations remain to be implemented and verified. The movement interface is currently internal application code. Do not deploy this as a finished service.

## Local checks

Run `npm ci`, `npm test` and `npm run build` from this folder.

For database verification, configure a dedicated PostgreSQL database ending in `_test` in a local `.env` file. Run `npm run db:migrate`, `npm run build` and `npm run test:integration`. The smoke test appends uniquely identified movements to that test database. The example URL is a placeholder. Never commit `.env`.
