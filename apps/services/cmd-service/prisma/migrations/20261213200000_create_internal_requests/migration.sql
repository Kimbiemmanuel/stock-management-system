CREATE TYPE "RequestStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'COMMITTED', 'FULFILLED');
CREATE TABLE "InternalRequest" (
  "id" UUID NOT NULL,
  "idempotencyKey" VARCHAR(128) NOT NULL,
  "requesterId" VARCHAR(128) NOT NULL,
  "departmentId" VARCHAR(128) NOT NULL,
  "status" "RequestStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
  "decisionActorId" VARCHAR(128),
  "decisionNote" VARCHAR(500),
  "stockOperationId" VARCHAR(128),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InternalRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "InternalRequest_idempotencyKey_key" ON "InternalRequest"("idempotencyKey");
CREATE UNIQUE INDEX "InternalRequest_stockOperationId_key" ON "InternalRequest"("stockOperationId");
CREATE INDEX "InternalRequest_departmentId_status_idx" ON "InternalRequest"("departmentId", "status");
CREATE TABLE "RequestItem" (
  "id" UUID NOT NULL,
  "requestId" UUID NOT NULL,
  "productId" VARCHAR(128) NOT NULL,
  "requestedQty" DECIMAL(12,3) NOT NULL,
  "issuedQty" DECIMAL(12,3),
  CONSTRAINT "RequestItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RequestItem_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "InternalRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RequestItem_positive_qty_check" CHECK ("requestedQty" > 0)
);
CREATE INDEX "RequestItem_requestId_idx" ON "RequestItem"("requestId");
CREATE TABLE "RequestHistory" (
  "id" UUID NOT NULL,
  "requestId" UUID NOT NULL,
  "fromStatus" "RequestStatus",
  "toStatus" "RequestStatus" NOT NULL,
  "actorId" VARCHAR(128) NOT NULL,
  "note" VARCHAR(500),
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RequestHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RequestHistory_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "InternalRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "RequestHistory_requestId_occurredAt_idx" ON "RequestHistory"("requestId", "occurredAt");
CREATE TABLE "OutboxEvent" (
  "id" UUID NOT NULL,
  "eventType" VARCHAR(128) NOT NULL,
  "aggregateId" UUID NOT NULL,
  "payload" JSONB NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "publishedAt" TIMESTAMP(3),
  "attempts" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OutboxEvent_occurredAt_idx" ON "OutboxEvent"("occurredAt");
