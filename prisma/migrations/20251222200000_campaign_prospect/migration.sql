CREATE TABLE "CampaignProspect" (
    "campaignId" UUID NOT NULL,
    "prospectId" UUID NOT NULL,
    "assignedToId" UUID,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CampaignProspect_pkey" PRIMARY KEY ("campaignId","prospectId")
);

CREATE INDEX "CampaignProspect_prospectId_idx" ON "CampaignProspect"("prospectId");
CREATE INDEX "CampaignProspect_campaignId_idx" ON "CampaignProspect"("campaignId");

ALTER TABLE "CampaignProspect" ADD CONSTRAINT "CampaignProspect_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CampaignProspect" ADD CONSTRAINT "CampaignProspect_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "Prospect"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CampaignProspect" ADD CONSTRAINT "CampaignProspect_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;