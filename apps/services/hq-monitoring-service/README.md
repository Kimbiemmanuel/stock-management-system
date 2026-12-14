# HOD — Head Office Dashboard / HQ Monitoring

HOD presents consolidated, read-only operational measures from the services that own the underlying data. It must not read another service's database or change its business records.

## Current implementation

- Node.js/TypeScript/Express service shell with structured request logging, safe error responses, liveness/readiness, and a root status route.
- Read-only dashboard use case with IAM site-scope filtering.
- Metric comparison and exact decimal-string totals only when values have the same definition, unit, currency, selected sites, and current source data. Stale, missing, or inconsistent data suppresses totals and marks the result incomplete.
- No fake production data. The default IAM and source adapters fail closed, so `/dashboard` returns an unavailable response until real integrations are configured.

## Proposed dashboard API

`GET /dashboard?from=<ISO timestamp>&to=<ISO timestamp>&siteIds=<comma-separated IDs>` is documented in `docs/api/hod-openapi.yaml`. The endpoint is implemented against ports, but no real source adapter or IAM contract has been connected.

## Run and verify

Install Node.js LTS, then:

```powershell
npm install
npm test
npm run build
npm run dev
```

The service listens on port `3060`. `GET /` reports that the process is running; `/health/live` checks liveness. `/health/ready` remains unavailable until IAM and all required source adapters pass their checks.

## Integration and metric decisions still open

- The use cases name Stock Management, Invoicing, and Internal Orders as sources. The progress report also lists transfers; SIT is the transfer owner and must be included for transfer measures. Confirm source list and versioned API/event contracts for STK, INV, SIT, and CMD.
- Confirm exact definitions, units, currencies, period semantics, and aggregation behavior for stock, sales, alerts, transfers, and any requisition metrics. No site ranking or currency conversion is performed.
- Freshness status and `asOf` come from source snapshots. No arbitrary stale-time threshold is built into HOD.
- IAM permission names and site-scope claims are not agreed. The default authorization adapter is unconfigured and rejects requests.
- Report generation, export formats, retention, and any read-model/cache persistence are not implemented pending agreement.

Offline shop data can be delayed during outages; HOD displays source freshness and incomplete results instead of treating delayed data as current. Sync ownership and protocol remain external unresolved decisions.
