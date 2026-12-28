CREATE TYPE "ImportStagingRowStatus" AS ENUM ('VALID', 'ERROR', 'SKIPPED', 'DUPLICATE_IN_IMPORT', 'MATCH_EXISTING', 'NEW');

ALTER TABLE "Import" ADD COLUMN "defaultAssignedToId" UUID;
ALTER TABLE "Import" ADD COLUMN "defaultCampaignId" UUID;
ALTER TABLE "Import" ADD COLUMN "conflictRules" JSONB;

ALTER TABLE "AuditLog" ADD COLUMN "importId" UUID;
ALTER TABLE "ProspectEmail" ADD COLUMN "importId" UUID;

CREATE TABLE "ImportRow" (
    "id" BIGSERIAL NOT NULL,
    "importId" UUID NOT NULL,
    "fileId" UUID NOT NULL,
    "sheetName" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "raw" JSONB NOT NULL,
    "normalized" JSONB NOT NULL,
    "status" "ImportStagingRowStatus" NOT NULL DEFAULT 'VALID',
    "matchProspectId" UUID,
    "matchReason" TEXT,
    "conflicts" JSONB,
    "errors" JSONB,
    "resolution" JSONB,
    "committed" BOOLEAN NOT NULL DEFAULT false,
    "normEmail" TEXT,
    "normLinkedin" TEXT,
    "normOrgKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportRow_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ImportRow_importId_status_idx" ON "ImportRow"("importId", "status");
CREATE INDEX "ImportRow_normEmail_idx" ON "ImportRow"("normEmail");
CREATE INDEX "ImportRow_normLinkedin_idx" ON "ImportRow"("normLinkedin");
CREATE INDEX "ImportRow_normOrgKey_idx" ON "ImportRow"("normOrgKey");

ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_importId_fkey" FOREIGN KEY ("importId") REFERENCES "Import"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_importId_fkey" FOREIGN KEY ("importId") REFERENCES "Import"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ProspectEmail" ADD CONSTRAINT "ProspectEmail_importId_fkey" FOREIGN KEY ("importId") REFERENCES "Import"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "AuditLog_importId_idx" ON "AuditLog"("importId");
CREATE INDEX "ProspectEmail_importId_idx" ON "ProspectEmail"("importId");