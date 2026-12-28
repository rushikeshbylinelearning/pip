import { prisma } from "@/lib/db";
import { normalizeOrgName } from "@/lib/normalize";
import { activeOrganizationWhere } from "@/modules/organizations/active-org";
export async function searchOrganizations(q: string, limit = 20) {
  const term = q.trim();
  if (!term) {
    return prisma.organization.findMany({
      where: activeOrganizationWhere,
      orderBy: { name: "asc" },
      take: limit,
      select: { id: true, name: true, domain: true },
    });
  }
  const pattern = `%${term.replace(/%/g, "\\%").replace(/_/g, "\\_")}%`;
  const norm = normalizeOrgName(term);
  return prisma.$queryRaw<
    { id: string; name: string; domain: string | null }[]
  >`
    SELECT DISTINCT o.id, o.name, o.domain
    FROM "Organization" o
    LEFT JOIN "OrganizationAlias" a ON a."organizationId" = o.id
    LEFT JOIN "OrganizationDomain" d ON d."organizationId" = o.id
    WHERE o."mergedIntoId" IS NULL
      AND (
        o.name ILIKE ${pattern}
        OR o.domain ILIKE ${pattern}
        OR a.name ILIKE ${pattern}
        OR a."normalizedName" = ${norm}
        OR d.domain ILIKE ${pattern}
      )
    ORDER BY o.name ASC
    LIMIT ${limit}
  `;
}

export async function findOrCreateOrganization(name: string) {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error("Organization name is required");
  }
  const normalizedName = normalizeOrgName(trimmed);
  const existing = await prisma.organization.findFirst({
    where: { normalizedName, ...activeOrganizationWhere },
  });
  if (existing) return existing;
  return prisma.organization.create({
    data: { name: trimmed, normalizedName },
  });
}