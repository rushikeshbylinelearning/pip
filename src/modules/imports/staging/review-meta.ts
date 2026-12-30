import { prisma } from "@/lib/db";
import { normalizeOrgName } from "@/lib/normalize";
import { resolveOrganizationByDomainOrName } from "@/modules/organizations/resolve";
import { isBlockedOrganizationDomain } from "@/modules/intelligence/domains";
import type { NormalizedProspectRow } from "./types";

export async function getImportReviewMeta(importId: string) {
  const imp = await prisma.import.findUnique({
    where: { id: importId },
    select: { type: true },
  });
  if (imp?.type === "ORGANIZATIONS") {
    const { getOrgImportReviewMeta } = await import(
      "@/modules/imports/org-import/review-meta"
    );
    return getOrgImportReviewMeta(importId);
  }
  const rows = await prisma.importStagingRow.findMany({
    where: {
      importId,
      status: { in: ["NEW", "MATCH_EXISTING"] },
    },
    select: { normalized: true },
    take: 100_000,
  });

  const campaignNames = new Set<string>();
  const newDomainsForExistingOrgs = new Set<string>();
  let possibleDuplicateOrgs = 0;

  for (const row of rows) {
    const n = row.normalized as NormalizedProspectRow;
    if (n.campaignName?.trim()) campaignNames.add(n.campaignName.trim());

    const domain = n.organizationDomain?.trim().toLowerCase() ?? null;
    const name = n.organization?.trim() ?? null;
    if (!domain && !name) continue;

    const resolved = await prisma.$transaction((tx) =>
      resolveOrganizationByDomainOrName(tx, {
        domain,
        name,
        website: n.organizationWebsite,
      }),
    );

    if (resolved && domain && !isBlockedOrganizationDomain(domain)) {
      const has = await prisma.organizationDomain.findFirst({
        where: { organizationId: resolved.id, domain },
      });
      if (!has) newDomainsForExistingOrgs.add(`${resolved.id}:${domain}`);
    }

    if (!resolved && name) {
      const norm = normalizeOrgName(name);
      const fuzzy = await prisma.organization.count({
        where: {
          mergedIntoId: null,
          OR: [
            { normalizedName: norm },
            { aliases: { some: { normalizedName: norm } } },
          ],
        },
      });
      if (fuzzy > 0) possibleDuplicateOrgs++;
    }
  }

  const newCampaigns: string[] = [];
  for (const name of campaignNames) {
    const existing = await prisma.campaign.findFirst({
      where: { name: { equals: name, mode: "insensitive" } },
      select: { id: true },
    });
    if (!existing) newCampaigns.push(name);
  }
  newCampaigns.sort((a, b) => a.localeCompare(b));

  const openOrgDupes = await prisma.orgDuplicateCandidate.count({
    where: { status: "OPEN" },
  });

  return {
    newCampaigns,
    totalDistinctCampaigns: campaignNames.size,
    newDomainsForExistingOrgs: newDomainsForExistingOrgs.size,
    possibleDuplicateOrganizations: possibleDuplicateOrgs + openOrgDupes,
  };
}