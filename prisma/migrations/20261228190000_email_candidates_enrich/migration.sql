-- CreateEnum
CREATE TYPE "EmailCandidateGenerationMethod" AS ENUM ('PATTERN', 'GROUP_PATTERN', 'GLOBAL_FALLBACK', 'PROVIDER_FINDER', 'AI_SUGGESTED', 'MANUAL');
CREATE TYPE "EmailCandidateLabel" AS ENUM ('LIKELY', 'POSSIBLE', 'LOW');
CREATE TYPE "EmailCandidateStatus" AS ENUM ('PROPOSED', 'SELECTED', 'REJECTED', 'PROMOTED');

ALTER TYPE "PatternEvidenceSource" ADD VALUE 'PROVIDER';
ALTER TYPE "ActivityType" ADD VALUE 'EMAIL_ENRICHED';

ALTER TABLE "PatternEvidence" ALTER COLUMN "prospectEmailId" DROP NOT NULL;
ALTER TABLE "PatternEvidence" DROP CONSTRAINT IF EXISTS "PatternEvidence_prospectEmailId_fkey";
ALTER TABLE "PatternEvidence" ADD CONSTRAINT "PatternEvidence_prospectEmailId_fkey" FOREIGN KEY ("prospectEmailId") REFERENCES "ProspectEmail"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Import" ADD COLUMN "enrichAfterImport" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "EmailCandidate" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "prospectId" UUID NOT NULL,
    "organizationId" UUID,
    "organizationDomainId" UUID,
    "email" TEXT NOT NULL,
    "normalizedEmail" TEXT NOT NULL,
    "patternId" UUID,
    "generationMethod" "EmailCandidateGenerationMethod" NOT NULL,
    "scores" JSONB NOT NULL DEFAULT '{}',
    "plausibility" INTEGER NOT NULL,
    "label" "EmailCandidateLabel" NOT NULL,
    "whyText" TEXT NOT NULL,
    "evidenceRefs" JSONB NOT NULL DEFAULT '[]',
    "status" "EmailCandidateStatus" NOT NULL DEFAULT 'PROPOSED',
    "promotedEmailId" UUID,
    "finderProvider" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailCandidate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmailCandidate_prospectId_normalizedEmail_key" ON "EmailCandidate"("prospectId", "normalizedEmail");
CREATE INDEX "EmailCandidate_prospectId_status_idx" ON "EmailCandidate"("prospectId", "status");
CREATE INDEX "EmailCandidate_normalizedEmail_idx" ON "EmailCandidate"("normalizedEmail");

ALTER TABLE "EmailCandidate" ADD CONSTRAINT "EmailCandidate_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "Prospect"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailCandidate" ADD CONSTRAINT "EmailCandidate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EmailCandidate" ADD CONSTRAINT "EmailCandidate_organizationDomainId_fkey" FOREIGN KEY ("organizationDomainId") REFERENCES "OrganizationDomain"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EmailCandidate" ADD CONSTRAINT "EmailCandidate_patternId_fkey" FOREIGN KEY ("patternId") REFERENCES "EmailPattern"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EmailCandidate" ADD CONSTRAINT "EmailCandidate_promotedEmailId_fkey" FOREIGN KEY ("promotedEmailId") REFERENCES "ProspectEmail"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "EnrichmentAttempt" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "prospectId" UUID,
    "provider" TEXT NOT NULL,
    "found" BOOLEAN NOT NULL DEFAULT false,
    "email" TEXT,
    "costCredits" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "requestedById" UUID,
    "jobId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EnrichmentAttempt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EnrichmentAttempt_createdAt_idx" ON "EnrichmentAttempt"("createdAt");
CREATE INDEX "EnrichmentAttempt_prospectId_idx" ON "EnrichmentAttempt"("prospectId");
CREATE INDEX "EnrichmentAttempt_jobId_idx" ON "EnrichmentAttempt"("jobId");

CREATE TABLE "EngineEvaluationRun" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "sampleSize" INTEGER NOT NULL DEFAULT 0,
    "top1Hits" INTEGER NOT NULL DEFAULT 0,
    "top3Hits" INTEGER NOT NULL DEFAULT 0,
    "missed" INTEGER NOT NULL DEFAULT 0,
    "byLabel" JSONB NOT NULL DEFAULT '{}',
    "byPatternStatus" JSONB NOT NULL DEFAULT '{}',
    "byMxProvider" JSONB NOT NULL DEFAULT '{}',
    "suggestedThresholds" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EngineEvaluationRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EngineEvaluationRun_startedAt_idx" ON "EngineEvaluationRun"("startedAt" DESC);

INSERT INTO "EmailCandidate" (
  "prospectId",
  "organizationId",
  "email",
  "normalizedEmail",
  "generationMethod",
  "scores",
  "plausibility",
  "label",
  "whyText",
  "status",
  "promotedEmailId",
  "createdAt",
  "updatedAt"
)
SELECT
  pe."prospectId",
  p."organizationId",
  pe.email,
  pe."normalizedEmail",
  'PATTERN'::"EmailCandidateGenerationMethod",
  jsonb_build_object('legacyScore', pe.score),
  LEAST(100, GREATEST(0, COALESCE(pe.score, 40)::int)),
  CASE
    WHEN COALESCE(pe.score, 0) >= 70 THEN 'LIKELY'::"EmailCandidateLabel"
    WHEN COALESCE(pe.score, 0) >= 40 THEN 'POSSIBLE'::"EmailCandidateLabel"
    ELSE 'LOW'::"EmailCandidateLabel"
  END,
  'Migrated from generated prospect email',
  'PROMOTED'::"EmailCandidateStatus",
  pe.id,
  pe."createdAt",
  pe."updatedAt"
FROM "ProspectEmail" pe
INNER JOIN "Prospect" p ON p.id = pe."prospectId"
WHERE pe.source = 'GENERATED'
ON CONFLICT ("prospectId", "normalizedEmail") DO NOTHING;
