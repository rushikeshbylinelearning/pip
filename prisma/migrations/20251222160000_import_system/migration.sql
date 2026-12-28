CREATE TYPE "ImportStatus" AS ENUM ('UPLOADING', 'ANALYZING', 'MAPPING', 'VALIDATING', 'REVIEW', 'IMPORTING', 'PAUSED', 'COMPLETED', 'FAILED', 'CANCELLED', 'ROLLED_BACK');
CREATE TYPE "ImportFileStatus" AS ENUM ('UPLOADING', 'UPLOADED', 'ANALYZED', 'FAILED');

ALTER TABLE "Prospect" ADD COLUMN "importId" UUID;

CREATE TABLE "Import" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'UPLOADING',
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "processedRows" INTEGER NOT NULL DEFAULT 0,
    "currentStage" TEXT,
    "stageStartedAt" TIMESTAMP(3),
    "newCount" INTEGER NOT NULL DEFAULT 0,
    "mergeCount" INTEGER NOT NULL DEFAULT 0,
    "conflictCount" INTEGER NOT NULL DEFAULT 0,
    "errorCount" INTEGER NOT NULL DEFAULT 0,
    "duplicateInFileCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "checkpoint" JSONB,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "Import_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ImportFile" (
    "id" UUID NOT NULL,
    "importId" UUID NOT NULL,
    "originalName" TEXT NOT NULL,
    "sizeBytes" BIGINT NOT NULL,
    "storedPath" TEXT,
    "sha256" TEXT,
    "totalChunks" INTEGER NOT NULL,
    "receivedChunks" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "status" "ImportFileStatus" NOT NULL DEFAULT 'UPLOADING',
    "encoding" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportFile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ImportSheet" (
    "id" UUID NOT NULL,
    "fileId" UUID NOT NULL,
    "sheetName" TEXT NOT NULL,
    "headerRowIndex" INTEGER NOT NULL DEFAULT 0,
    "headers" JSONB NOT NULL,
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "sampleRows" JSONB NOT NULL DEFAULT '[]',
    "mapping" JSONB,
    "included" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportSheet_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MappingTemplate" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "headerSignature" TEXT NOT NULL,
    "mapping" JSONB NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MappingTemplate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ImportSheet_fileId_sheetName_key" ON "ImportSheet"("fileId", "sheetName");
CREATE UNIQUE INDEX "MappingTemplate_headerSignature_key" ON "MappingTemplate"("headerSignature");
CREATE INDEX "Import_createdById_idx" ON "Import"("createdById");
CREATE INDEX "Import_status_idx" ON "Import"("status");
CREATE INDEX "ImportFile_importId_idx" ON "ImportFile"("importId");
CREATE INDEX "ImportFile_sha256_idx" ON "ImportFile"("sha256");
CREATE INDEX "Prospect_importId_idx" ON "Prospect"("importId");

ALTER TABLE "Prospect" ADD CONSTRAINT "Prospect_importId_fkey" FOREIGN KEY ("importId") REFERENCES "Import"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Import" ADD CONSTRAINT "Import_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ImportFile" ADD CONSTRAINT "ImportFile_importId_fkey" FOREIGN KEY ("importId") REFERENCES "Import"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ImportSheet" ADD CONSTRAINT "ImportSheet_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "ImportFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MappingTemplate" ADD CONSTRAINT "MappingTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;