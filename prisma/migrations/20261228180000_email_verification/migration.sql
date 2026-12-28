-- CreateEnum
CREATE TYPE "ProspectEmailProvenance" AS ENUM ('IMPORTED', 'PATTERN_INFERRED', 'PROVIDER_FOUND', 'MANUAL', 'CONFIRMED');

-- CreateEnum
CREATE TYPE "EmailVerificationStage" AS ENUM ('LOCAL', 'PROVIDER');

-- CreateEnum (replacement for ProspectEmailStatus)
CREATE TYPE "ProspectEmailStatus_new" AS ENUM (
  'UNVERIFIED',
  'LIKELY',
  'VALID',
  'CONFIRMED',
  'ACCEPT_ALL',
  'WEBMAIL',
  'DISPOSABLE',
  'ROLE',
  'UNKNOWN',
  'INVALID',
  'BOUNCED'
);

ALTER TABLE "ProspectEmail" ALTER COLUMN "status" DROP DEFAULT;

ALTER TABLE "ProspectEmail"
  ALTER COLUMN "status" TYPE "ProspectEmailStatus_new"
  USING (
    CASE "status"::text
      WHEN 'VERIFIED' THEN
        CASE WHEN "source"::text = 'CONFIRMED' THEN 'CONFIRMED' ELSE 'VALID' END
      WHEN 'CATCH_ALL' THEN 'ACCEPT_ALL'
      WHEN 'RISKY' THEN 'UNKNOWN'
      ELSE "status"::text
    END
  )::"ProspectEmailStatus_new";

DROP TYPE "ProspectEmailStatus";

ALTER TYPE "ProspectEmailStatus_new" RENAME TO "ProspectEmailStatus";

ALTER TABLE "ProspectEmail"
  ALTER COLUMN "status" SET DEFAULT 'UNVERIFIED'::"ProspectEmailStatus";

-- AlterTable OrganizationDomain
ALTER TABLE "OrganizationDomain" ADD COLUMN "catchAllDetectedAt" TIMESTAMP(3);

-- AlterTable ProspectEmail
ALTER TABLE "ProspectEmail" ADD COLUMN "provenance" "ProspectEmailProvenance" NOT NULL DEFAULT 'IMPORTED';
ALTER TABLE "ProspectEmail" ADD COLUMN "lastVerifiedAt" TIMESTAMP(3);
ALTER TABLE "ProspectEmail" ADD COLUMN "nextVerifyAt" TIMESTAMP(3);
ALTER TABLE "ProspectEmail" ADD COLUMN "verificationCount" INTEGER NOT NULL DEFAULT 0;

UPDATE "ProspectEmail"
SET "provenance" = CASE
  WHEN "source"::text = 'CONFIRMED' THEN 'CONFIRMED'::"ProspectEmailProvenance"
  WHEN "source"::text = 'GENERATED' THEN 'PATTERN_INFERRED'::"ProspectEmailProvenance"
  ELSE 'IMPORTED'::"ProspectEmailProvenance"
END;

UPDATE "ProspectEmail"
SET "lastVerifiedAt" = "verifiedAt"
WHERE "verifiedAt" IS NOT NULL;

CREATE INDEX "ProspectEmail_nextVerifyAt_idx" ON "ProspectEmail"("nextVerifyAt");
CREATE INDEX "ProspectEmail_status_idx" ON "ProspectEmail"("status");

-- CreateTable
CREATE TABLE "EmailVerification" (
    "id" UUID NOT NULL,
    "prospectEmailId" UUID,
    "email" TEXT NOT NULL,
    "stage" "EmailVerificationStage" NOT NULL,
    "provider" TEXT NOT NULL,
    "result" "ProspectEmailStatus" NOT NULL,
    "subChecks" JSONB NOT NULL DEFAULT '{}',
    "score" INTEGER,
    "rawResponse" JSONB,
    "costCredits" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "requestedById" UUID,
    "jobId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailVerification_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "EmailVerification" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();

CREATE INDEX "EmailVerification_prospectEmailId_createdAt_idx" ON "EmailVerification"("prospectEmailId", "createdAt" DESC);
CREATE INDEX "EmailVerification_email_createdAt_idx" ON "EmailVerification"("email", "createdAt" DESC);
CREATE INDEX "EmailVerification_createdAt_idx" ON "EmailVerification"("createdAt");
CREATE INDEX "EmailVerification_jobId_idx" ON "EmailVerification"("jobId");
CREATE INDEX "EmailVerification_provider_createdAt_idx" ON "EmailVerification"("provider", "createdAt");

ALTER TABLE "EmailVerification" ADD CONSTRAINT "EmailVerification_prospectEmailId_fkey" FOREIGN KEY ("prospectEmailId") REFERENCES "ProspectEmail"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EmailVerification" ADD CONSTRAINT "EmailVerification_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
