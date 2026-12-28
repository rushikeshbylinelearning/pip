-- CreateEnum
CREATE TYPE "CustomFieldType" AS ENUM ('TEXT', 'NUMBER', 'BOOLEAN', 'DATE', 'URL');

-- CreateEnum
CREATE TYPE "CustomFieldEntity" AS ENUM ('PROSPECT', 'ORGANIZATION');

-- AlterTable
ALTER TABLE "Activity" ADD COLUMN     "importId" UUID;

-- AlterTable
ALTER TABLE "ImportSheet" ADD COLUMN     "mappingOptions" JSONB;

-- AlterTable
ALTER TABLE "MappingTemplate" ADD COLUMN     "mappingOptions" JSONB;

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "address" TEXT,
ADD COLUMN     "industry" TEXT,
ADD COLUMN     "sizeRange" TEXT,
ADD COLUMN     "website" TEXT;

-- AlterTable
ALTER TABLE "Prospect" ADD COLUMN     "address" TEXT,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "customFields" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "detail1" TEXT,
ADD COLUMN     "detail2" TEXT,
ADD COLUMN     "initialChannel" TEXT,
ADD COLUMN     "isAttendee" BOOLEAN,
ADD COLUMN     "isPublisher" BOOLEAN,
ADD COLUMN     "linkedinLabel" TEXT,
ADD COLUMN     "outreachEmailAccount" TEXT,
ADD COLUMN     "seniority" TEXT,
ADD COLUMN     "sourceDate" TIMESTAMP(3),
ADD COLUMN     "visitType" TEXT;

-- CreateTable
CREATE TABLE "CustomFieldDef" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" "CustomFieldType" NOT NULL,
    "entity" "CustomFieldEntity" NOT NULL DEFAULT 'PROSPECT',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomFieldDef_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CustomFieldDef_key_key" ON "CustomFieldDef"("key");

-- CreateIndex
CREATE INDEX "Activity_importId_prospectId_idx" ON "Activity"("importId", "prospectId");

-- CreateIndex
CREATE INDEX "Organization_industry_idx" ON "Organization"("industry");

-- CreateIndex
CREATE INDEX "Prospect_seniority_idx" ON "Prospect"("seniority");

-- CreateIndex
CREATE INDEX "Prospect_visitType_idx" ON "Prospect"("visitType");

-- CreateIndex
CREATE INDEX "Prospect_customFields_gin_idx" ON "Prospect" USING GIN ("customFields");

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_importId_fkey" FOREIGN KEY ("importId") REFERENCES "Import"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomFieldDef" ADD CONSTRAINT "CustomFieldDef_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
