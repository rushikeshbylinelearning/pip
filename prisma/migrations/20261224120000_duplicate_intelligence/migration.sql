-- Enable trigram search
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Enums
CREATE TYPE "ProspectIdentifierType" AS ENUM ('EMAIL', 'LINKEDIN', 'PHONE', 'EXTERNAL_ID');
CREATE TYPE "DuplicateCandidateStatus" AS ENUM ('OPEN', 'MERGED', 'NOT_DUPLICATE', 'IGNORED');

ALTER TYPE "ImportStagingRowStatus" ADD VALUE IF NOT EXISTS 'POSSIBLE_DUPLICATE';
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'MERGED';

-- Prospect duplicate / merge fields
ALTER TABLE "Prospect" ADD COLUMN IF NOT EXISTS "normalizedFullName" TEXT;
ALTER TABLE "Prospect" ADD COLUMN IF NOT EXISTS "dedupKey" TEXT;
ALTER TABLE "Prospect" ADD COLUMN IF NOT EXISTS "mergedIntoId" UUID;
ALTER TABLE "Prospect" ADD COLUMN IF NOT EXISTS "mergedAt" TIMESTAMP(3);
ALTER TABLE "Prospect" ADD COLUMN IF NOT EXISTS "sources" JSONB;

ALTER TABLE "Prospect" DROP CONSTRAINT IF EXISTS "Prospect_normalizedLinkedin_key";

CREATE INDEX IF NOT EXISTS "Prospect_normalizedFullName_trgm_idx"
  ON "Prospect" USING gin ("normalizedFullName" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Prospect_dedupKey_idx" ON "Prospect" ("dedupKey");
CREATE INDEX IF NOT EXISTS "Prospect_mergedIntoId_idx" ON "Prospect" ("mergedIntoId");

ALTER TABLE "Prospect"
  ADD CONSTRAINT "Prospect_mergedIntoId_fkey"
  FOREIGN KEY ("mergedIntoId") REFERENCES "Prospect"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill normalizedFullName + dedupKey
UPDATE "Prospect"
SET
  "normalizedFullName" = lower(trim(
    regexp_replace(
      translate(
        coalesce("normalizedFirst", '') || ' ' || coalesce("normalizedLast", ''),
        'àáâãäåæçèéêëìíîïñòóôõöùúûüýÿ',
        'aaaaaaaceeeeiiiinooooouuuuyy'
      ),
      '\s+', ' ', 'g'
    )
  )),
  "dedupKey" = CASE
    WHEN length(coalesce("normalizedLast", '')) >= 1 AND length(coalesce("normalizedFirst", '')) >= 1
    THEN left("normalizedLast", 3) || left("normalizedFirst", 1)
    ELSE NULL
  END
WHERE "deletedAt" IS NULL;

CREATE TABLE "ProspectIdentifier" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "prospectId" UUID NOT NULL,
  "type" "ProspectIdentifierType" NOT NULL,
  "value" TEXT NOT NULL,
  "normalizedValue" TEXT NOT NULL,
  "source" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProspectIdentifier_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProspectIdentifier_type_normalizedValue_key"
  ON "ProspectIdentifier" ("type", "normalizedValue");
CREATE INDEX "ProspectIdentifier_prospectId_idx" ON "ProspectIdentifier" ("prospectId");

ALTER TABLE "ProspectIdentifier"
  ADD CONSTRAINT "ProspectIdentifier_prospectId_fkey"
  FOREIGN KEY ("prospectId") REFERENCES "Prospect"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "ProspectIdentifier" ("id", "prospectId", "type", "value", "normalizedValue", "source", "createdAt")
SELECT gen_random_uuid(), p.id, 'LINKEDIN'::"ProspectIdentifierType",
  p."linkedinUrl", p."normalizedLinkedin", 'backfill', NOW()
FROM "Prospect" p
WHERE p."normalizedLinkedin" IS NOT NULL AND p."mergedIntoId" IS NULL
ON CONFLICT ("type", "normalizedValue") DO NOTHING;

INSERT INTO "ProspectIdentifier" ("id", "prospectId", "type", "value", "normalizedValue", "source", "createdAt")
SELECT gen_random_uuid(), pe."prospectId", 'EMAIL'::"ProspectIdentifierType",
  pe.email, pe."normalizedEmail", 'backfill', NOW()
FROM "ProspectEmail" pe
JOIN "Prospect" p ON p.id = pe."prospectId"
WHERE p."mergedIntoId" IS NULL
ON CONFLICT ("type", "normalizedValue") DO NOTHING;

CREATE TABLE "DuplicateCandidate" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "prospectAId" UUID NOT NULL,
  "prospectBId" UUID NOT NULL,
  "score" INTEGER NOT NULL,
  "reasons" JSONB NOT NULL,
  "status" "DuplicateCandidateStatus" NOT NULL DEFAULT 'OPEN',
  "detectedBy" TEXT,
  "reviewedById" UUID,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DuplicateCandidate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DuplicateCandidate_prospectAId_prospectBId_key"
  ON "DuplicateCandidate" ("prospectAId", "prospectBId");
CREATE INDEX "DuplicateCandidate_status_score_idx"
  ON "DuplicateCandidate" ("status", "score" DESC);

ALTER TABLE "DuplicateCandidate"
  ADD CONSTRAINT "DuplicateCandidate_prospectAId_fkey"
  FOREIGN KEY ("prospectAId") REFERENCES "Prospect"("id") ON DELETE CASCADE;
ALTER TABLE "DuplicateCandidate"
  ADD CONSTRAINT "DuplicateCandidate_prospectBId_fkey"
  FOREIGN KEY ("prospectBId") REFERENCES "Prospect"("id") ON DELETE CASCADE;
ALTER TABLE "DuplicateCandidate"
  ADD CONSTRAINT "DuplicateCandidate_reviewedById_fkey"
  FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL;

CREATE TABLE "MergeLog" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "survivorId" UUID NOT NULL,
  "mergedId" UUID NOT NULL,
  "fieldChoices" JSONB NOT NULL,
  "movedRecords" JSONB NOT NULL,
  "snapshotBefore" JSONB NOT NULL,
  "mergedById" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "undoneAt" TIMESTAMP(3),
  CONSTRAINT "MergeLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "MergeLog_survivorId_idx" ON "MergeLog" ("survivorId");
CREATE INDEX "MergeLog_mergedId_idx" ON "MergeLog" ("mergedId");

ALTER TABLE "MergeLog"
  ADD CONSTRAINT "MergeLog_survivorId_fkey"
  FOREIGN KEY ("survivorId") REFERENCES "Prospect"("id");
ALTER TABLE "MergeLog"
  ADD CONSTRAINT "MergeLog_mergedId_fkey"
  FOREIGN KEY ("mergedId") REFERENCES "Prospect"("id");
ALTER TABLE "MergeLog"
  ADD CONSTRAINT "MergeLog_mergedById_fkey"
  FOREIGN KEY ("mergedById") REFERENCES "User"("id");

ALTER TABLE "Import" ADD COLUMN IF NOT EXISTS "possibleDuplicateCount" INTEGER NOT NULL DEFAULT 0;

INSERT INTO "Setting" ("key", "value", "createdAt", "updatedAt")
VALUES (
  'dedup.weights',
  '{
    "sameLinkedin": 50,
    "sameEmail": 35,
    "sameNameSameOrg": 30,
    "similarNameSameOrg": 20,
    "sameNameSameDomain": 20,
    "sameNameSameLocation": 15,
    "similarOrgSameName": 10,
    "sameTitleSameName": 5,
    "differentLinkedinSameOrg": -40,
    "differentDomainDifferentOrg": -20,
    "strongThreshold": 80,
    "possibleThreshold": 40
  }'::jsonb,
  NOW(),
  NOW()
)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "Setting" ("key", "value", "createdAt", "updatedAt")
VALUES ('dedup.lastScanAt', 'null'::jsonb, NOW(), NOW())
ON CONFLICT ("key") DO NOTHING;