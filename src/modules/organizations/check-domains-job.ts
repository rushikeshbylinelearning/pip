import { prisma } from "@/lib/db";
import { checkOrganizationDomainsBatch } from "@/modules/organizations/domain-service";

const BATCH = 20;

export async function runCheckOrgDomainsJob(): Promise<{ checked: number }> {
  const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const rows = await prisma.organizationDomain.findMany({
    where: {
      OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: cutoff } }],
    },
    select: { domain: true },
    take: BATCH,
    orderBy: { updatedAt: "asc" },
  });

  const domains = [...new Set(rows.map((r) => r.domain))];
  const checked = await checkOrganizationDomainsBatch(domains);
  return { checked };
}