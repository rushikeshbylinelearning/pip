CREATE TYPE "AssignmentReason" AS ENUM ('MANUAL', 'BULK', 'IMPORT', 'CAMPAIGN');
CREATE TYPE "ProspectExportFormat" AS ENUM ('CSV', 'XLSX');
CREATE TYPE "ProspectExportStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED');

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "canExport" BOOLEAN NOT NULL DEFAULT false;

UPDATE "User" SET "canExport" = true WHERE role = 'ADMIN'::"UserRole";

CREATE TABLE "ProspectAssignment" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "prospectId" UUID NOT NULL,
  "assignedToId" UUID,
  "assignedById" UUID NOT NULL,
  "reason" "AssignmentReason" NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMP(3),
  CONSTRAINT "ProspectAssignment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProspectAssignment_prospectId_startedAt_idx"
  ON "ProspectAssignment" ("prospectId", "startedAt" DESC);
CREATE INDEX "ProspectAssignment_assignedToId_endedAt_idx"
  ON "ProspectAssignment" ("assignedToId", "endedAt");

ALTER TABLE "ProspectAssignment"
  ADD CONSTRAINT "ProspectAssignment_prospectId_fkey"
  FOREIGN KEY ("prospectId") REFERENCES "Prospect"("id") ON DELETE CASCADE;
ALTER TABLE "ProspectAssignment"
  ADD CONSTRAINT "ProspectAssignment_assignedToId_fkey"
  FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL;
ALTER TABLE "ProspectAssignment"
  ADD CONSTRAINT "ProspectAssignment_assignedById_fkey"
  FOREIGN KEY ("assignedById") REFERENCES "User"("id");

INSERT INTO "ProspectAssignment" ("id", "prospectId", "assignedToId", "assignedById", "reason", "startedAt", "endedAt")
SELECT gen_random_uuid(), p.id, p."assignedToId", u.id, 'IMPORT'::"AssignmentReason", p."createdAt", NULL
FROM "Prospect" p
CROSS JOIN LATERAL (
  SELECT id FROM "User" WHERE role = 'ADMIN'::"UserRole" AND active = true ORDER BY "createdAt" ASC LIMIT 1
) u
WHERE p."assignedToId" IS NOT NULL
  AND p."deletedAt" IS NULL
  AND p."mergedIntoId" IS NULL;

CREATE TABLE "ProspectExport" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "userId" UUID NOT NULL,
  "format" "ProspectExportFormat" NOT NULL,
  "status" "ProspectExportStatus" NOT NULL DEFAULT 'PENDING',
  "rowCount" INTEGER NOT NULL DEFAULT 0,
  "filePath" TEXT,
  "filterSummary" JSONB NOT NULL DEFAULT '{}',
  "options" JSONB NOT NULL DEFAULT '{}',
  "errorMessage" TEXT,
  "backgroundJobId" UUID,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "ProspectExport_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProspectExport_userId_createdAt_idx" ON "ProspectExport" ("userId", "createdAt" DESC);
CREATE INDEX "ProspectExport_expiresAt_idx" ON "ProspectExport" ("expiresAt");

ALTER TABLE "ProspectExport"
  ADD CONSTRAINT "ProspectExport_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id");