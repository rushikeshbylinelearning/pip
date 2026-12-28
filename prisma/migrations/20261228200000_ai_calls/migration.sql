CREATE TYPE "AiCallPurpose" AS ENUM ('NAME_INTERPRETATION', 'CONFLICTING_EVIDENCE', 'DOMAIN_RESOLUTION', 'EXPLAIN');

ALTER TABLE "EmailCandidate" ADD COLUMN "aiNote" TEXT;
ALTER TABLE "EmailCandidate" ADD COLUMN "aiInfluenced" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "EngineEvaluationRun" ADD COLUMN "aiComparison" JSONB;

CREATE TABLE "AiCall" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "purpose" "AiCallPurpose" NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "promptDebug" JSONB,
    "outputJson" JSONB,
    "promptTokens" INTEGER NOT NULL DEFAULT 0,
    "completionTokens" INTEGER NOT NULL DEFAULT 0,
    "tokenUsage" INTEGER NOT NULL DEFAULT 0,
    "costUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "latencyMs" INTEGER NOT NULL DEFAULT 0,
    "success" BOOLEAN NOT NULL,
    "error" TEXT,
    "candidateIds" JSONB NOT NULL DEFAULT '[]',
    "cacheHit" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "promptExpiresAt" TIMESTAMP(3),

    CONSTRAINT "AiCall_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AiCall_createdAt_idx" ON "AiCall"("createdAt");
CREATE INDEX "AiCall_inputHash_purpose_idx" ON "AiCall"("inputHash", "purpose");
CREATE INDEX "AiCall_promptExpiresAt_idx" ON "AiCall"("promptExpiresAt");
CREATE INDEX "AiCall_purpose_createdAt_idx" ON "AiCall"("purpose", "createdAt");
