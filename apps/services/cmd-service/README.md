# CMD — Internal Orders

CMD manages internal department stock requisitions: submit, approve or reject, record the storekeeper's commitment, request stock issue through Stock Management, and track the resulting status/history. It owns its requisition records and never reads Stock Management's database.

The use-case specification names CMD-01 through CMD-05. It explicitly leaves required request fields, self-approval policy, partial execution/cancellation, commitment-signature method, and exact statuses for stakeholder validation. The project progress report says a rejection includes a reason; CMD therefore requires a note when rejecting. This implementation keeps requests to department plus product IDs and positive quantities, uses approval/commitment/fulfillment states, and does not implement partial fulfillment or cancellation. Approval is recorded; IAM permission IDs remain pending.

## Local start

Requires Node.js LTS, npm, and the team's PostgreSQL instance. Use a CMD-owned database and credentials, separate from SIT.

```powershell
Copy-Item .env.example .env
npm install
npm run db:validate
npm run build
npm test
npm run db:deploy
npm run dev
```

For the supervisor demonstration only, `.env.example` enables a local development role-token adapter and a fake Stock Management acknowledgment. `DEMO_AUTH_ENABLED` and `STOCK_ADAPTER=mock` are restricted to `NODE_ENV=development`; these are not real IAM or Stock Management integrations. For normal operation keep both disabled until team contracts are available.

## Routes

- `GET /health/live`, `GET /health/ready`
- `GET /` — service information and health route links for browser checks.
- `POST /internal-requests` — requires `Idempotency-Key`; department and item list.
- `GET /internal-requests/{id}`
- `POST /internal-requests/{id}/decision` — approve or reject with optional note.
- `POST /internal-requests/{id}/commitment` — record storekeeper commitment.
- `POST /internal-requests/{id}/execute` — requires an idempotency key and confirmed Stock Management result.

Demo tokens (development only): `demo-requester`, `demo-manager`, `demo-storekeeper` as Bearer tokens. Permissions are fixed locally for demonstration; the approved Identity and Access Management service must replace this adapter.

Status flow: `PENDING_APPROVAL` → `APPROVED` → `COMMITTED` → `FULFILLED`; rejection ends at `REJECTED`. Every transition and an outbox event are written transactionally. The outbox is durable, but a broker publisher and the Stock Management API contract have not been agreed or wired.
