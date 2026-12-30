-- CreateEnum
CREATE TYPE "ImportType" AS ENUM ('PROSPECTS', 'ORGANIZATIONS', 'BOUNCES');

-- AlterTable
ALTER TABLE "Import" ADD COLUMN "type" "ImportType" NOT NULL DEFAULT 'PROSPECTS';
ALTER TABLE "Import" ADD COLUMN "orgImportOptions" JSONB;

ALTER TABLE "Organization" ADD COLUMN "notes" TEXT;
ALTER TABLE "Organization" ADD COLUMN "genericEmails" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "Organization" ADD COLUMN "importId" UUID;
CREATE INDEX "Organization_importId_idx" ON "Organization"("importId");
ALTER TABLE "Organization" ADD CONSTRAINT "Organization_importId_fkey" FOREIGN KEY ("importId") REFERENCES "Import"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "OrganizationAlias" ADD COLUMN "importId" UUID;
ALTER TABLE "OrganizationAlias" ADD CONSTRAINT "OrganizationAlias_importId_fkey" FOREIGN KEY ("importId") REFERENCES "Import"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ImportRow" ADD COLUMN "matchOrganizationId" UUID;
ALTER TABLE "ImportRow" ADD COLUMN "normDomainKey" TEXT;
CREATE INDEX "ImportRow_normDomainKey_idx" ON "ImportRow"("normDomainKey");

ALTER TYPE "ImportStagingRowStatus" ADD VALUE IF NOT EXISTS 'CONFLICT';