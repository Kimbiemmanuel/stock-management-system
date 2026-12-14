# ACC — Product Accounting Design

## Requirements extracted from the use cases and progress report

- ACC values inventory and provides product margins and periodic product statements.
- It reads stock quantities and approved cost facts from Stock Management and sales/invoice facts from Invoicing. ACC does not mutate either owner's data.
- Site stock value must be recalculated after receipts, issues, and transfers; transfers carry purchase cost.
- The progress report lists stock value, sales totals, gains/margins, and Excel/PDF statement export. It says an accountant configures the method, with general-manager validation.
- The use cases say reports are for eligible/closed periods and must be marked incomplete or blocked when required source data is missing or inconsistent.
- The use cases mark valuation method, cost source, margin formula, discounts, taxes, operating expenses, period-close behavior, report layout, and retention for validation.

## Approved decision

Use weighted average per site. Changes to the method require general-manager approval and an effective date. Method changes and retroactive recalculation are not implemented in this slice.

## Implemented calculation core

The domain module accepts decimal strings and represents quantities and values as exact rational numbers using `bigint`. On receipt/transfer-in it adds incoming value at the approved unit cost and recalculates the average. On issue/transfer-out it values the quantity at the current site average. If the requested issue exceeds the locally known position, the result is `incomplete` and the position is left unchanged. No currency rounding is performed; repeating values are kept as exact numerator/denominator strings for internal display until a currency policy is approved.

## Proposed service API and integration (not implemented)

- `GET /sites/{siteId}/products/{productId}/valuation` — show quantity, total value, average cost, currency, source freshness, and completeness.
- `GET /margins/products/{productId}` — show sales/revenue and cost basis for an approved period.
- `GET /reports/product-accounting` — generate/view a period and site statement, with format selected from approved exports.
- Consume versioned stock movement facts (receipt, issue, transfer-out, transfer-in) from STK and invoice/credit-note facts from INV. The actual names, schemas, ordering, event IDs, correction behavior, and delivery method are pending agreement. REST adapter or message broker is not yet implemented.

## Recommendation for decisions still open

- Margin: gross margin = recognized sale revenue after discounts and excluding tax, less cost of goods sold valued at the approved weighted average at the sale site. Exclude operating expenses from product gross margin; report them separately only if later required. Invoicing must supply the recognized revenue basis and returns/credit notes must reverse the original sale.
- Currency: carry currency code with every amount; do not assume a currency or round in the calculation core. Confirm supported currency precision and rounding before persisting/posting financial results.
- Period reports: require a closed eligible period; store a generated timestamp and source cutoff; corrections create a new report version and preserve the previous report. Missing or unsynchronized source facts make the result explicitly incomplete.
- Cost corrections: preserve source event references and effective timestamps; do not silently rewrite closed periods.

These are recommendations only. ACC has no HTTP business endpoints, database schema/migrations, IAM integration, STK/INV adapters, or report exports until the data contracts and remaining accounting decisions are approved.
