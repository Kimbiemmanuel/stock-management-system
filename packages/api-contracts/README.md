# Versioned API contracts

This package contains reviewed, versioned HTTP contracts shared by services. Implementations must validate both requests and responses against the contract. Source services retain ownership of their data and business rules.

The following v1 proposals support the ACC/HOD/AUD integration work:

- `openapi/iam-authorization.v1.yaml` — authorization decision and site-scope lookup.
- `openapi/dashboard-metrics.v1.yaml` — read-only source-owned measures for HOD.
- `openapi/accounting-read.v1.yaml` — Product Accounting valuation, margin and period-report reads.

These contracts do not mean the IAM, STK, INV, SIT or CMD implementations are already available. Each owner must review, implement and contract-test its server endpoints before a live integration is declared complete.
