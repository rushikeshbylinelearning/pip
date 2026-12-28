import { prisma } from "@/lib/db";
import { learnPatternsForOrg } from "@/modules/intelligence/pattern-learn-run";

export async function runRelearnChangedOrgs(): Promise<{ processed: number }> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const orgsFromEmails = await prisma.$queryRaw<{ organizationId: string }[]>`
    SELECT DISTINCT p."organizationId" AS "organizationId"
    FROM "ProspectEmail" pe
    INNER JOIN "Prospect" p ON p.id = pe."prospectId"
    INNER JOIN "Organization" o ON o.id = p."organizationId"
    WHERE p."organizationId" IS NOT NULL
      AND p."deletedAt" IS NULL
      AND o."mergedIntoId" IS NULL
      AND pe."updatedAt" >= ${since}
  `;

  const ids = new Set(orgsFromEmails.map((r) => r.organizationId));

  const lastRuns = await prisma.patternAnalysisRun.groupBy({
    by: ["organizationId"],
    _max: { startedAt: true },
  });
  const runMap = new Map(
    lastRuns.map((r) => [r.organizationId, r._max.startedAt]),
  );

  for (const id of ids) {
    const last = runMap.get(id);
    if (last && last >= since) continue;
    await learnPatternsForOrg(id, "NIGHTLY");
  }

  return { processed: ids.size };
}