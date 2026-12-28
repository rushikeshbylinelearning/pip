import { prisma } from "@/lib/db";
import { activeOrganizationWhere } from "@/modules/organizations/active-org";
import { orgPairKey, parseWebsiteDomain } from "@/modules/intelligence/domains";

type Reason = { rule: string; points: number; detail?: string };

function scoreReasons(reasons: Reason[]): number {
  return reasons.reduce((s, r) => s + r.points, 0);
}

export async function upsertOrgDuplicatePair(
  orgAId: string,
  orgBId: string,
  reasons: Reason[],
): Promise<void> {
  const [a, b] = orgPairKey(orgAId, orgBId);
  const score = scoreReasons(reasons);
  const existing = await prisma.orgDuplicateCandidate.findUnique({
    where: { orgAId_orgBId: { orgAId: a, orgBId: b } },
  });
  if (existing?.status === "NOT_DUPLICATE") return;

  await prisma.orgDuplicateCandidate.upsert({
    where: { orgAId_orgBId: { orgAId: a, orgBId: b } },
    create: { orgAId: a, orgBId: b, score, reasons, status: "OPEN" },
    update: { score, reasons },
  });
}

export async function scanOrgDuplicatesForOrganization(
  organizationId: string,
): Promise<number> {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    include: {
      orgDomains: true,
      aliases: true,
    },
  });
  if (!org || org.mergedIntoId) return 0;

  let created = 0;
  const norm = org.normalizedName;
  const web = parseWebsiteDomain(org.website);

  for (const dom of org.orgDomains) {
    const others = await prisma.organizationDomain.findMany({
      where: {
        domain: dom.domain,
        organizationId: { not: org.id },
        organization: activeOrganizationWhere,
      },
      select: { organizationId: true },
    });
    for (const o of others) {
      await upsertOrgDuplicatePair(org.id, o.organizationId, [
        { rule: "shared_domain", points: 90, detail: dom.domain },
      ]);
      created++;
    }
  }

  const sameName = await prisma.organization.findMany({
    where: {
      id: { not: org.id },
      normalizedName: norm,
      ...activeOrganizationWhere,
    },
    select: { id: true },
  });
  for (const o of sameName) {
    await upsertOrgDuplicatePair(org.id, o.id, [
      { rule: "same_normalized_name", points: 75 },
    ]);
    created++;
  }

  const aliasHits = await prisma.organizationAlias.findMany({
    where: {
      normalizedName: norm,
      organizationId: { not: org.id },
      organization: activeOrganizationWhere,
    },
    select: { organizationId: true },
  });
  for (const a of aliasHits) {
    await upsertOrgDuplicatePair(org.id, a.organizationId, [
      { rule: "same_alias", points: 70 },
    ]);
    created++;
  }

  if (web) {
    const webPeers = await prisma.organization.findMany({
      where: {
        id: { not: org.id },
        website: { contains: web, mode: "insensitive" },
        ...activeOrganizationWhere,
      },
      select: { id: true },
    });
    for (const p of webPeers) {
      await upsertOrgDuplicatePair(org.id, p.id, [
        { rule: "same_website_domain", points: 65, detail: web },
      ]);
      created++;
    }
  }

  const trigramPeers = await prisma.$queryRaw<{ id: string; sim: number }[]>`
    SELECT o.id, similarity(o."normalizedName", ${norm}) AS sim
    FROM "Organization" o
    WHERE o.id <> ${org.id}::uuid
      AND o."mergedIntoId" IS NULL
      AND o.country IS NOT DISTINCT FROM ${org.country}
      AND similarity(o."normalizedName", ${norm}) >= 0.85
    LIMIT 50
  `;
  for (const p of trigramPeers) {
    await upsertOrgDuplicatePair(org.id, p.id, [
      {
        rule: "trigram_name",
        points: Math.round(p.sim * 60),
        detail: String(p.sim),
      },
    ]);
    created++;
  }

  return created;
}

export async function scanAllOrgDuplicates(): Promise<number> {
  const orgs = await prisma.organization.findMany({
    where: activeOrganizationWhere,
    select: { id: true },
    orderBy: { updatedAt: "desc" },
    take: 500,
  });
  let total = 0;
  for (const o of orgs) {
    total += await scanOrgDuplicatesForOrganization(o.id);
  }
  return total;
}