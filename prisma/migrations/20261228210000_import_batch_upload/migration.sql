-- Import batch upload: per-file lifecycle, sheet grouping, zip children
ALTER TYPE "ImportFileStatus" ADD VALUE IF NOT EXISTS 'SCANNING';
ALTER TYPE "ImportFileStatus" ADD VALUE IF NOT EXISTS 'ANALYZING';
ALTER TYPE "ImportFileStatus" ADD VALUE IF NOT EXISTS 'EXTRACTING';

ALTER TABLE "ImportFile" ADD COLUMN IF NOT EXISTS "lastModifiedMs" BIGINT;
ALTER TABLE "ImportFile" ADD COLUMN IF NOT EXISTS "clientResumeKey" TEXT;
ALTER TABLE "ImportFile" ADD COLUMN IF NOT EXISTS "parentFileId" UUID;
ALTER TABLE "ImportFile" ADD COLUMN IF NOT EXISTS "extractedFromZip" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "ImportSheet" ADD COLUMN IF NOT EXISTS "headerSignature" TEXT;
ALTER TABLE "ImportSheet" ADD COLUMN IF NOT EXISTS "mappingGroupId" TEXT;
ALTER TABLE "ImportSheet" ADD COLUMN IF NOT EXISTS "mapIndividually" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "ImportFile_parentFileId_idx" ON "ImportFile"("parentFileId");
CREATE INDEX IF NOT EXISTS "ImportSheet_mappingGroupId_idx" ON "ImportSheet"("mappingGroupId");