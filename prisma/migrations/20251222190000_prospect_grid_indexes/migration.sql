CREATE INDEX "Prospect_active_updatedAt_idx" ON "Prospect" ("updatedAt" DESC) WHERE "deletedAt" IS NULL;

CREATE INDEX "ProspectEmail_normalizedEmail_trgm_idx"
  ON "ProspectEmail" USING GIN ("normalizedEmail" gin_trgm_ops);

CREATE INDEX "Activity_campaignId_prospectId_idx" ON "Activity" ("campaignId", "prospectId");