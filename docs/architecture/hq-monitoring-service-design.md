# HOD — Head Office Dashboard Design

## Requirements found in the project documents

- A head-office manager selects an authorized period and organizational scope, sees approved consolidated measures, and sees data freshness.
- The dashboard is read-only. If a source service is unavailable, its figures are marked missing or stale; inaccessible sites are excluded.
- The project report lists stock, sales, alerts, and transfers for the all-shop dashboard and store comparison.
- The use case names Stock Management, Invoicing, and Internal Orders as source services. Transfer data is owned by SIT, so SIT is also required if HOD displays transfer metrics.
- Compare sites only with comparable definitions and identify incomplete data. Reports require a generated time and data period; export format and permissions are not defined.

## Approved decisions

- HOD uses only sites within the signed-in caller's authorized site scope.
- HOD displays source freshness and indicates missing/stale data.

## Proposed behavior

- Treat STK, INV, SIT, and CMD as read-only source-service ports. Do not query their databases.
- Keep source timestamp and freshness labels on the dashboard. The owner adapter supplies the status; HOD does not invent a stale threshold.
- Only sum a metric when every selected site has a value with matching definition version, unit, currency, and period and the source is current. Otherwise show the site values that are available, mark the result incomplete, and suppress misleading totals.
- Do not convert currencies or rank sites until the team approves those rules.
- Leave report export and durable projections/caching for a later decision. The current implementation is stateless and read-only.

## API and integration state

The proposed endpoint is `GET /dashboard?from=&to=&siteIds=`. IAM provides the allowed site IDs; HOD then requests source data only for the selected authorized sites. Source APIs/events, claims, authentication, source health signals, and response schemas are pending. The runtime default adapters are fail-closed; the route can be exercised with test adapters but no live dashboard data is fabricated.

## Offline-first behavior

During a shop outage, central data can be delayed. HOD keeps the last source `asOf` time and labels stale or unavailable sources. It does not overwrite source records, copy source database rows, or decide synchronization conflicts. Once a source publishes/reports reconciled data, the next dashboard request uses that source's refreshed snapshot. Sync service ownership remains undecided.

## Open decisions

- Confirm the metric catalog and formulas, including whether stock means quantity, value, alerts, or more than one measure.
- Confirm whether CMD requisitions belong on the dashboard and which SIT transfer states count.
- Agree the period timezone/boundary, refresh expectations, and source staleness rules.
- Agree IAM permission names and site-scope contract.
- Agree report formats, export permissions, retention, and whether HOD needs its own persisted read model.
