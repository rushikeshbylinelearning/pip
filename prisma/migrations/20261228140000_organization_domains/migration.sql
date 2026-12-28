-- Organization domains, aliases, hierarchy, dedup/merge

CREATE TYPE "OrganizationType" AS ENUM ('GROUP', 'COMPANY', 'SCHOOL', 'UNIVERSITY', 'GOVERNMENT', 'NONPROFIT', 'OTHER');
CREATE TYPE "OrganizationDomainType" AS ENUM ('PRIMARY_EMAIL', 'SECONDARY_EMAIL', 'REGIONAL', 'WEBSITE_ONLY', 'LEGACY', 'UNKNOWN');
CREATE TYPE "OrganizationDomainSource" AS ENUM ('EMAIL_EVIDENCE', 'WEBSITE', 'IMPORT_COLUMN', 'MANUAL', 'MERGE');
CREATE TYPE "DomainEvidenceType" AS ENUM ('PROSPECT_EMAIL', 'WEBSITE_MATCH', 'MANUAL', 'IMPORT_COLUMN', 'REDIRECT');
CREATE TYPE "OrganizationAliasSource" AS ENUM ('IMPORT', 'MANUAL', 'MERGE');
CREATE TYPE "MxProvider" AS ENUM ('GOOGLE', 'MICROSOFT', 'ZOHO', 'MIMECAST', 'PROOFPOINT', 'OTHER');
CREATE TYPE "OrgDuplicateCandidateStatus" AS ENUM ('OPEN', 'MERGED', 'NOT_DUPLICATE');

ALTER TABLE "Organization"
  ADD COLUMN "type" "OrganizationType" NOT NULL DEFAULT 'COMPANY',
  ADD COLUMN "parentId" UUID,
  ADD COLUMN "country" TEXT,
  ADD COLUMN "city" TEXT,
  ADD COLUMN "mergedIntoId" UUID,
  ADD COLUMN "mergedAt" TIMESTAMP(3);

CREATE INDEX "Organization_parentId_idx" ON "Organization"("parentId");
CREATE INDEX "Organization_mergedIntoId_idx" ON "Organization"("mergedIntoId");

ALTER TABLE "Organization"
  ADD CONSTRAINT "Organization_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "Organization_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "OrganizationDomain" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "domain" TEXT NOT NULL,
  "type" "OrganizationDomainType" NOT NULL DEFAULT 'UNKNOWN',
  "isPrimary" BOOLEAN NOT NULL DEFAULT false,
  "isCurrent" BOOLEAN NOT NULL DEFAULT true,
  "manualPrimary" BOOLEAN NOT NULL DEFAULT false,
  "hasMx" BOOLEAN,
  "mxProvider" "MxProvider",
  "isCatchAll" BOOLEAN,
  "emailCount" INTEGER NOT NULL DEFAULT 0,
  "firstSeenAt" TIMESTAMP(3),
  "lastSeenAt" TIMESTAMP(3),
  "lastCheckedAt" TIMESTAMP(3),
  "source" "OrganizationDomainSource" NOT NULL,
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "OrganizationDomain_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrganizationDomain_domain_key" ON "OrganizationDomain"("domain");
CREATE INDEX "OrganizationDomain_organizationId_idx" ON "OrganizationDomain"("organizationId");

ALTER TABLE "OrganizationDomain"
  ADD CONSTRAINT "OrganizationDomain_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "DomainEvidence" (
  "id" UUID NOT NULL,
  "organizationDomainId" UUID NOT NULL,
  "type" "DomainEvidenceType" NOT NULL,
  "prospectEmailId" UUID,
  "importId" UUID,
  "userId" UUID,
  "detail" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "DomainEvidence_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DomainEvidence_organizationDomainId_idx" ON "DomainEvidence"("organizationDomainId");

ALTER TABLE "DomainEvidence"
  ADD CONSTRAINT "DomainEvidence_organizationDomainId_fkey" FOREIGN KEY ("organizationDomainId") REFERENCES "OrganizationDomain"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "DomainEvidence_prospectEmailId_fkey" FOREIGN KEY ("prospectEmailId") REFERENCES "ProspectEmail"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "DomainEvidence_importId_fkey" FOREIGN KEY ("importId") REFERENCES "Import"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "DomainEvidence_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "OrganizationAlias" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL,
  "source" "OrganizationAliasSource" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "OrganizationAlias_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrganizationAlias_organizationId_normalizedName_key" ON "OrganizationAlias"("organizationId", "normalizedName");
CREATE INDEX "OrganizationAlias_normalizedName_idx" ON "OrganizationAlias"("normalizedName");

ALTER TABLE "OrganizationAlias"
  ADD CONSTRAINT "OrganizationAlias_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "OrgDuplicateCandidate" (
  "id" UUID NOT NULL,
  "orgAId" UUID NOT NULL,
  "orgBId" UUID NOT NULL,
  "score" INTEGER NOT NULL,
  "reasons" JSONB NOT NULL,
  "status" "OrgDuplicateCandidateStatus" NOT NULL DEFAULT 'OPEN',
  "reviewedById" UUID,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "OrgDuplicateCandidate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrgDuplicateCandidate_orgAId_orgBId_key" ON "OrgDuplicateCandidate"("orgAId", "orgBId");
CREATE INDEX "OrgDuplicateCandidate_status_score_idx" ON "OrgDuplicateCandidate"("status", "score" DESC);

ALTER TABLE "OrgDuplicateCandidate"
  ADD CONSTRAINT "OrgDuplicateCandidate_orgAId_fkey" FOREIGN KEY ("orgAId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "OrgDuplicateCandidate_orgBId_fkey" FOREIGN KEY ("orgBId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "OrgDuplicateCandidate_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "OrgMergeLog" (
  "id" UUID NOT NULL,
  "survivorId" UUID NOT NULL,
  "mergedId" UUID NOT NULL,
  "fieldChoices" JSONB NOT NULL,
  "movedRecords" JSONB NOT NULL,
  "snapshotBefore" JSONB NOT NULL,
  "mergedById" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "undoneAt" TIMESTAMP(3),

  CONSTRAINT "OrgMergeLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "OrgMergeLog_survivorId_idx" ON "OrgMergeLog"("survivorId");
CREATE INDEX "OrgMergeLog_mergedId_idx" ON "OrgMergeLog"("mergedId");

ALTER TABLE "OrgMergeLog"
  ADD CONSTRAINT "OrgMergeLog_survivorId_fkey" FOREIGN KEY ("survivorId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OrgMergeLog_mergedId_fkey" FOREIGN KEY ("mergedId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OrgMergeLog_mergedById_fkey" FOREIGN KEY ("mergedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill: primary domain from deprecated Organization.domain column
INSERT INTO "OrganizationDomain" (
  "id", "organizationId", "domain", "type", "isPrimary", "isCurrent", "source", "confidence",
  "emailCount", "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid(),
  o.id,
  lower(trim(o.domain)),
  'PRIMARY_EMAIL'::"OrganizationDomainType",
  true,
  true,
  'IMPORT_COLUMN'::"OrganizationDomainSource",
  1,
  0,
  NOW(),
  NOW()
FROM "Organization" o
WHERE o.domain IS NOT NULL AND trim(o.domain) <> ''
ON CONFLICT ("domain") DO NOTHING;

-- Backfill: first alias from current name
INSERT INTO "OrganizationAlias" ("id", "organizationId", "name", "normalizedName", "source", "createdAt")
SELECT gen_random_uuid(), o.id, o.name, o."normalizedName", 'IMPORT'::"OrganizationAliasSource", NOW()
FROM "Organization" o
ON CONFLICT ("organizationId", "normalizedName") DO NOTHING;

-- Backfill: email-derived domains (skip consumer domains)
WITH email_stats AS (
  SELECT
    p."organizationId" AS org_id,
    lower(split_part(pe."normalizedEmail", '@', 2)) AS dom,
    COUNT(*)::INTEGER AS cnt,
    MIN(pe."createdAt") AS first_seen,
    MAX(pe."createdAt") AS last_seen
  FROM "ProspectEmail" pe
  INNER JOIN "Prospect" p ON p.id = pe."prospectId"
  WHERE p."organizationId" IS NOT NULL
    AND p."deletedAt" IS NULL
    AND pe."normalizedEmail" LIKE '%@%'
    AND lower(split_part(pe."normalizedEmail", '@', 2)) NOT IN (
      'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.uk', 'hotmail.com',
      'outlook.com', 'live.com', 'msn.com', 'icloud.com', 'me.com', 'mac.com',
      'aol.com', 'protonmail.com', 'proton.me', 'mail.com', 'zoho.com', 'yandex.com',
      'gmx.com', 'gmx.de', 'fastmail.com', 'hey.com', 'pm.me', 'linkedin.com'
    )
  GROUP BY p."organizationId", lower(split_part(pe."normalizedEmail", '@', 2))
)
INSERT INTO "OrganizationDomain" (
  "id", "organizationId", "domain", "type", "isPrimary", "isCurrent", "source", "confidence",
  "emailCount", "firstSeenAt", "lastSeenAt", "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid(),
  es.org_id,
  es.dom,
  'SECONDARY_EMAIL'::"OrganizationDomainType",
  false,
  true,
  'EMAIL_EVIDENCE'::"OrganizationDomainSource",
  1,
  es.cnt,
  es.first_seen,
  es.last_seen,
  NOW(),
  NOW()
FROM email_stats es
WHERE NOT EXISTS (SELECT 1 FROM "OrganizationDomain" x WHERE x.domain = es.dom)
ON CONFLICT ("domain") DO NOTHING;

UPDATE "OrganizationDomain" od
SET
  "emailCount" = es.cnt,
  "firstSeenAt" = COALESCE(od."firstSeenAt", es.first_seen),
  "lastSeenAt" = es.last_seen,
  "updatedAt" = NOW()
FROM (
  SELECT
    p."organizationId" AS org_id,
    lower(split_part(pe."normalizedEmail", '@', 2)) AS dom,
    COUNT(*)::INTEGER AS cnt,
    MIN(pe."createdAt") AS first_seen,
    MAX(pe."createdAt") AS last_seen
  FROM "ProspectEmail" pe
  INNER JOIN "Prospect" p ON p.id = pe."prospectId"
  WHERE p."organizationId" IS NOT NULL
    AND p."deletedAt" IS NULL
    AND pe."normalizedEmail" LIKE '%@%'
  GROUP BY p."organizationId", lower(split_part(pe."normalizedEmail", '@', 2))
) es
WHERE od."organizationId" = es.org_id AND od.domain = es.dom;