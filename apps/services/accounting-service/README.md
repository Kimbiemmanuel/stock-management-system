# ACC — Product Accounting

ACC owns product valuation and accounting reports. It reads stock and invoicing facts through agreed interfaces; it must not update those services' data.

## Current implementation

This branch adds the Node.js/TypeScript/Express service shell and an exact-rational weighted-average calculation core for receipts, issues, and transfers. Quantities and values are accepted as decimal strings and kept as exact fractions; the code does not round currency amounts. Over-issue data returns an incomplete result rather than creating negative inventory. `POST /valuation/preview` demonstrates this calculation using caller-supplied inputs and explicitly returns `previewOnly: true` and `authoritative: false`. It does not read or change real stock. ACC does not yet use a database; no persistence or source-service adapter is connected because the Stock Management and Invoicing event/API contracts and accounting output rules are not available.

## Run and verify

Install Node.js LTS, copy `.env.example` to `.env`, and run:

```powershell
npm install
npm test
npm run build
```

The service listens on port `3050`. `/` reports service status, `/health/live` reports liveness, and `/health/ready` checks the calculation capability. The preview endpoint is a demonstration tool, not a production accounting result.

## Accounting decisions still required

- Confirm currency and how/when monetary values are rounded for postings and reports.
- Approve the database and persistence design when ACC's read model and period reports are defined.
- Define the cost fact supplied by Stock Management, event types, ordering, duplicates, and corrections.
- Define sales revenue semantics from Invoicing, including discounts, taxes, returns/credit notes, and whether operating expenses are excluded.
- Define period close, adjustments, reissue/versioning, report format, and retention.
- Connect IAM authorization before exposing accountant or approver endpoints.

The approved costing method is weighted average per site. Changing the method requires general-manager approval and an effective date; this branch does not yet implement method changes or retroactive recalculation.
