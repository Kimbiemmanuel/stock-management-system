CREATE TYPE "TransferStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'IN_TRANSIT', 'REVIEW', 'RECEIVED');
CREATE TYPE "TransferItemKind" AS ENUM ('SERIALIZED_ITEM', 'BULK_PRODUCT');

CREATE TABLE "Transfer" (
  "id" UUID NOT NULL,
  "idempotencyKey" VARCHAR(128) NOT NULL,
  "requesterId" VARCHAR(128) NOT NULL,
  "sourceLocationId" UUID NOT NULL,
  "destinationLocationId" UUID NOT NULL,
  "status" "TransferStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
  "decisionActorId" VARCHAR(128),
  "decisionNote" VARCHAR(500),
  "dispatchOperationId" VARCHAR(128),
  "receiptOperationId" VARCHAR(128),
  "dispatchedAt" TIMESTAMP(3),
  "receivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Transfer_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Transfer_sourceLocationId_fkey" FOREIGN KEY ("sourceLocationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Transfer_destinationLocationId_fkey" FOREIGN KEY ("destinationLocationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Transfer_distinct_locations_check" CHECK ("sourceLocationId" <> "destinationLocationId")
);
CREATE UNIQUE INDEX "Transfer_idempotencyKey_key" ON "Transfer"("idempotencyKey");
CREATE UNIQUE INDEX "Transfer_dispatchOperationId_key" ON "Transfer"("dispatchOperationId");
CREATE UNIQUE INDEX "Transfer_receiptOperationId_key" ON "Transfer"("receiptOperationId");
CREATE INDEX "Transfer_sourceLocationId_status_idx" ON "Transfer"("sourceLocationId", "status");
CREATE INDEX "Transfer_destinationLocationId_status_idx" ON "Transfer"("destinationLocationId", "status");

CREATE TABLE "TransferItem" (
  "id" UUID NOT NULL,
  "transferId" UUID NOT NULL,
  "kind" "TransferItemKind" NOT NULL,
  "stockItemId" VARCHAR(128),
  "productId" VARCHAR(128),
  "requestedQty" DECIMAL(12,3),
  "dispatchedQty" DECIMAL(12,3),
  "receivedQty" DECIMAL(12,3),
  CONSTRAINT "TransferItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TransferItem_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "Transfer"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TransferItem_shape_check" CHECK (("kind" = 'SERIALIZED_ITEM' AND "stockItemId" IS NOT NULL AND "productId" IS NULL AND "requestedQty" IS NULL) OR ("kind" = 'BULK_PRODUCT' AND "stockItemId" IS NULL AND "productId" IS NOT NULL AND "requestedQty" > 0))
);
CREATE INDEX "TransferItem_transferId_idx" ON "TransferItem"("transferId");

CREATE TABLE "TransferHistory" (
  "id" UUID NOT NULL,
  "transferId" UUID NOT NULL,
  "fromStatus" "TransferStatus",
  "toStatus" "TransferStatus" NOT NULL,
  "actorId" VARCHAR(128) NOT NULL,
  "note" VARCHAR(500),
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TransferHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TransferHistory_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "Transfer"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "TransferHistory_transferId_occurredAt_idx" ON "TransferHistory"("transferId", "occurredAt");

CREATE TABLE "OutboxEvent" (
  "id" UUID NOT NULL,
  "aggregateType" VARCHAR(80) NOT NULL,
  "aggregateId" UUID NOT NULL,
  "eventType" VARCHAR(128) NOT NULL,
  "schemaVersion" INTEGER NOT NULL DEFAULT 1,
  "payload" JSONB NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "publishedAt" TIMESTAMP(3),
  "attempts" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OutboxEvent_unpublished_idx" ON "OutboxEvent"("occurredAt") WHERE "publishedAt" IS NULL;
