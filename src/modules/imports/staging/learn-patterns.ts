import { prisma } from "@/lib/db";
import { enqueueLearnPatternsForImportOrganizations } from "@/modules/intelligence/learn-patterns-jobs";

export async function runLearnPatternsForImport(importId: string): Promise<void> {
  const rows = await prisma.prospect.findMany({
    where: { importId, deletedAt: null, organizationId: { not: null } },
    select: { organizationId: true },
    distinct: ["organizationId"],
  });
  const orgIds = rows
    .map((r) => r.organizationId)
    .filter((id): id is string => Boolean(id));
  await enqueueLearnPatternsForImportOrganizations(orgIds);
}