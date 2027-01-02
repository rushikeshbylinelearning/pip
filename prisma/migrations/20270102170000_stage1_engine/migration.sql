-- Additive: Probable candidate label and holdout metadata on evaluation runs.

ALTER TYPE "EmailCandidateLabel" ADD VALUE 'PROBABLE';

ALTER TABLE "EngineEvaluationRun" ADD COLUMN "kind" TEXT;
ALTER TABLE "EngineEvaluationRun" ADD COLUMN "holdoutMeta" JSONB;
