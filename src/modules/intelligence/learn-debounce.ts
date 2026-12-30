import { prisma } from "@/lib/db";
import { learnPatternsForOrg } from "@/modules/intelligence/pattern-learn-run";

const DEBOUNCE_MS = 60_000;

export async function learnPatternsForOrgDebounced(
  organizationId: string,
  triggeredBy: "IMPORT" | "CONFIRM" | "MERGE" | "MANUAL" = "IMPORT",
): Promise<void> {
  const recent = await prisma.patternAnalysisRun.findFirst({
    where: { organizationId },
    orderBy: { startedAt: "desc" },
    select: { startedAt: true },
  });
  if (
    recent?.startedAt &&
    Date.now() - recent.startedAt.getTime() < DEBOUNCE_MS
  ) {
    return;
  }
  await learnPatternsForOrg(organizationId, triggeredBy);
}