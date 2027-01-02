import { prisma } from "@/lib/db";
import { checkOrganizationDomainsBatch } from "@/modules/organizations/domain-service";

const BATCH = 12;
const RATE_LIMIT_MS = 150;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runCheckOrgDomainsJob(options?: {
  all?: boolean;
}): Promise<{ checked: number }> {
  const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const rows = options?.all
    ? []
    : await prisma.organizationDomain.findMany({
        where: {
          OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: cutoff } }],
        },
        select: { domain: true },
        take: BATCH,
        orderBy: { updatedAt: "asc" },
      });

  const domains = [...new Set(rows.map((r) => r.domain))];
  const pending = options?.all
    ? (
        await prisma.organizationDomain.findMany({
          where: { lastCheckedAt: null },
          select: { domain: true },
        })
      ).map((r) => r.domain)
    : domains;
  const todo = [...new Set((options?.all ? pending : domains).map((d) => d.toLowerCase()))];
  let checked = 0;
  const passes = options?.all ? 3 : 1;
  for (let pass = 0; pass < passes; pass++) {
    const remaining =
      pass === 0
        ? todo
        : [
            ...new Set(
              (
                await prisma.organizationDomain.findMany({
                  where: { lastCheckedAt: null },
                  select: { domain: true },
                })
              ).map((r) => r.domain.toLowerCase()),
            ),
          ];
    if (!remaining.length) break;
    for (let i = 0; i < remaining.length; i += BATCH) {
      const slice = remaining.slice(i, i + BATCH);
      const before = checked;
      checked += await checkOrganizationDomainsBatch(slice);
      if (i + BATCH < remaining.length) await sleep(RATE_LIMIT_MS);
      if (Math.floor(checked / 200) > Math.floor(before / 200)) {
        console.log("MX_PROGRESS", checked, "/", todo.length, "pass", pass + 1);
      }
    }
  }
  return { checked };
}
