CREATE TYPE "EmailPatternStatus" AS ENUM ('ACTIVE', 'WEAK', 'STALE', 'CONFLICTED');
CREATE TYPE "PatternEvidenceSource" AS ENUM ('IMPORTED', 'VERIFIED', 'CONFIRMED', 'BOUNCED_NEGATIVE');
CREATE TYPE "PatternAnalysisTrigger" AS ENUM ('IMPORT', 'CONFIRM', 'MANUAL', 'NIGHTLY', 'MERGE');

ALTER TABLE "EmailPattern" ADD COLUMN "organizationDomainId" UUID;
ALTER TABLE "EmailPattern" ADD COLUMN "status" "EmailPatternStatus" NOT NULL DEFAULT 'WEAK';
ALTER TABLE "EmailPattern" ADD COLUMN "recentMatchCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "EmailPattern" ADD COLUMN "recentSampleSize" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "EmailPattern" ADD COLUMN "hasDigitsVariant" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "EmailPattern" ADD COLUMN "firstObservedAt" TIMESTAMP(3);
ALTER TABLE "EmailPattern" ADD COLUMN "lastObservedAt" TIMESTAMP(3);
ALTER TABLE "EmailPattern" ADD COLUMN "inheritedFromOrgId" UUID;
ALTER TABLE "EmailPattern" ADD COLUMN "notes" TEXT;

UPDATE "EmailPattern" ep
SET "organizationDomainId" = od.id
FROM "OrganizationDomain" od
WHERE od."organizationId" = ep."organizationId"
  AND od.domain = lower(ep.domain)
  AND ep."organizationDomainId" IS NULL;

UPDATE "EmailPattern" ep
SET "organizationDomainId" = od.id
FROM "OrganizationDomain" od
WHERE od."organizationId" = ep."organizationId"
  AND od."isPrimary" = true
  AND ep."organizationDomainId" IS NULL;

DELETE FROM "EmailPattern" WHERE "organizationDomainId" IS NULL;

ALTER TABLE "EmailPattern" ALTER COLUMN "organizationDomainId" SET NOT NULL;

DROP INDEX IF EXISTS "EmailPattern_organizationId_pattern_key";

CREATE UNIQUE INDEX "EmailPattern_organizationDomainId_pattern_key"
  ON "EmailPattern"("organizationDomainId", "pattern");
CREATE INDEX "EmailPattern_organizationId_idx" ON "EmailPattern"("organizationId");
CREATE INDEX "EmailPattern_status_idx" ON "EmailPattern"("status");

ALTER TABLE "EmailPattern"
  ADD CONSTRAINT "EmailPattern_organizationDomainId_fkey"
  FOREIGN KEY ("organizationDomainId") REFERENCES "OrganizationDomain"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PatternEvidence" (
  "id" UUID NOT NULL,
  "patternId" UUID NOT NULL,
  "prospectEmailId" UUID NOT NULL,
  "prospectId" UUID NOT NULL,
  "localPart" TEXT NOT NULL,
  "weight" DOUBLE PRECISION NOT NULL,
  "observedAt" TIMESTAMP(3) NOT NULL,
  "source" "PatternEvidenceSource" NOT NULL,
  "isNegative" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PatternEvidence_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PatternEvidence_patternId_idx" ON "PatternEvidence"("patternId");
CREATE INDEX "PatternEvidence_prospectEmailId_idx" ON "PatternEvidence"("prospectEmailId");

ALTER TABLE "PatternEvidence"
  ADD CONSTRAINT "PatternEvidence_patternId_fkey"
  FOREIGN KEY ("patternId") REFERENCES "EmailPattern"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PatternEvidence_prospectEmailId_fkey"
  FOREIGN KEY ("prospectEmailId") REFERENCES "ProspectEmail"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PatternEvidence_prospectId_fkey"
  FOREIGN KEY ("prospectId") REFERENCES "Prospect"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PatternAnalysisRun" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "samplesConsidered" INTEGER NOT NULL DEFAULT 0,
  "samplesExcluded" JSONB NOT NULL DEFAULT '{}',
  "resultSummary" JSONB NOT NULL DEFAULT '{}',
  "triggeredBy" "PatternAnalysisTrigger" NOT NULL,
  CONSTRAINT "PatternAnalysisRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PatternAnalysisRun_organizationId_startedAt_idx"
  ON "PatternAnalysisRun"("organizationId", "startedAt" DESC);

ALTER TABLE "PatternAnalysisRun"
  ADD CONSTRAINT "PatternAnalysisRun_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;