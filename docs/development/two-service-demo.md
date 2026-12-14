# SIT and CMD supervisor demonstration

This walk-through has been exercised against the local PostgreSQL databases and both HTTP services. It shows:

- **SIT — Sites and Transfers:** register two shops; request a product-quantity transfer; approve it as a different user; dispatch and receive; inspect `RECEIVED` history.
- **CMD — Internal Orders:** submit a department requisition; approve it; record the storekeeper commitment; execute; inspect `FULFILLED` history.

The demo-only bearer tokens and Stock Management confirmations are local mocks. Explain that the request histories and status transitions persist in PostgreSQL, while real Identity and Access Management (IAM) and Stock Management (STK) contracts are still pending. Do not describe mocked stock confirmations as actual inventory movement.

## Prepare the local databases

Use a PostgreSQL instance accessible on `localhost:55432`. Create separate databases and users for SIT and CMD. Copy each service's `.env.example` to `.env`, update credentials if needed, and retain the development-only settings for tomorrow's demonstration.

From each service folder, run once:

```powershell
npm install
npm run db:validate
npm run build
npm test
npm run db:deploy
```

## Start both services

Open one terminal in each service folder:

```powershell
npm run dev
```

SIT listens on `http://localhost:3010`; CMD listens on `http://localhost:3020`. Check readiness at `/health/ready`.

## Run the complete demonstration

From the repository root, run:

```powershell
./scripts/demo-two-services.ps1
```

Expected output: SIT ends at `RECEIVED`; CMD ends at `FULFILLED`. The script generates unique sample locations and request IDs each time. Use the API YAML contracts in [`docs/api/sit-openapi.yaml`](../api/sit-openapi.yaml) and [`docs/api/cmd-openapi.yaml`](../api/cmd-openapi.yaml) to explain the endpoints.

## Suggested explanation

1. Show each service's health endpoint and its separate PostgreSQL-owned data.
2. Explain that SIT coordinates site/transfer state while STK owns item availability and actual stock movements.
3. Explain that CMD owns department requisitions and calls STK for issue; it cannot edit stock tables.
4. Run the script and point out the different user tokens and persisted status history.
5. State the limits clearly: local authorization and stock results are mocked, and offline synchronization/outbox publishing are not yet connected to the team's real IAM/STK/event infrastructure.
