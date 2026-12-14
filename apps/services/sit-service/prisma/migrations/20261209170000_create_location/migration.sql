CREATE TYPE "LocationType" AS ENUM ('SITE', 'SHOP', 'WAREHOUSE', 'STORAGE_ZONE');

CREATE TABLE "Location" (
  "id" UUID NOT NULL,
  "name" VARCHAR(160) NOT NULL,
  "type" "LocationType" NOT NULL,
  "parentId" UUID,
  "scopeId" VARCHAR(36) NOT NULL,
  "normalizedName" VARCHAR(160) NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Location_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Location_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "Location_parentId_type_idx" ON "Location"("parentId", "type");
CREATE UNIQUE INDEX "Location_scopeId_type_normalizedName_key" ON "Location"("scopeId", "type", "normalizedName");
