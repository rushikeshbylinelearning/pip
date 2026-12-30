import { prisma } from "@/lib/db";
import { extractDomain } from "@/lib/normalize";
import { ActivityType } from "@prisma/client";

export async function countProspectsLinkableByImport(
  importId: string,
): Promise<number> {
  const rows = await prisma.importStagingRow.findMany({
    where: {
      importId,
      status: { in: ["NEW", "MATCH_EXISTING"] },
    },
    select: { normalized: true },
  });
  const domains = new Set<string>();
  for (const r of rows) {
    const norm = r.normalized as { domains?: Array<{ domain: string }> };
    for (const d of norm.domains ?? []) domains.add(d.domain);
  }
  if (!domains.size) return 0;

  const list = [...domains];
  const count = await prisma.prospectEmail.count({
    where: {
      normalizedEmail: { contains: "@" },
      prospect: { deletedAt: null },
    },
  });
  void count;

  const linked = await prisma.$queryRaw<{ c: bigint }[]>`
    SELECT COUNT(DISTINCT p.id)::bigint AS c
    FROM "Prospect" p
    INNER JOIN "ProspectEmail" pe ON pe."prospectId" = p.id
    WHERE p."deletedAt" IS NULL
      AND lower(split_part(pe."normalizedEmail", '@', 2)) = ANY(${list}::text[])
      AND (p."organizationId" IS NULL OR p."organizationId" NOT IN (
        SELECT od."organizationId" FROM "OrganizationDomain" od
        WHERE od.domain = lower(split_part(pe."normalizedEmail", '@', 2))
      ))
  `;
  return Number(linked[0]?.c ?? 0);
}

export async function linkProspectsByDomainsForImport(
  importId: string,
): Promise<number> {
  const rows = await prisma.importStagingRow.findMany({
    where: { importId, committed: true },
    select: { matchOrganizationId: true, normalized: true },
  });

  const domainToOrg = new Map<string, string>();
  for (const r of rows) {
    const orgId = r.matchOrganizationId;
    if (!orgId) continue;
    const norm = r.normalized as { domains?: Array<{ domain: string }> };
    for (const d of norm.domains ?? []) {
      domainToOrg.set(d.domain, orgId);
    }
  }

  let linked = 0;
  for (const [domain, orgId] of domainToOrg) {
    const prospects = await prisma.prospect.findMany({
      where: { deletedAt: null },
      include: { emails: { where: { isPrimary: true }, take: 1 } },
    });
    for (const p of prospects) {
      const email = p.emails[0]?.normalizedEmail ?? p.emails[0]?.email;
      if (!email) continue;
      const pd = extractDomain(email);
      if (pd !== domain) continue;
      if (p.organizationId === orgId) continue;
      if (p.organizationId) {
        const evidence = await prisma.domainEvidence.findFirst({
          where: {
            organizationDomain: { domain, organizationId: p.organizationId },
          },
        });
        if (evidence) continue;
      }
      const prev = p.organizationId;
      await prisma.$transaction(async (tx) => {
        await tx.prospect.update({
          where: { id: p.id },
          data: { organizationId: orgId, version: { increment: 1 } },
        });
        const imp = await tx.import.findUnique({
          where: { id: importId },
          select: { createdById: true },
        });
        await tx.auditLog.create({
          data: {
            userId: imp?.createdById ?? p.id,
            entityType: "Prospect",
            entityId: p.id,
            action: "IMPORT_ORG_LINK",
            importId,
            oldValues: { organizationId: prev },
            newValues: { organizationId: orgId },
          },
        });
        const userId = imp?.createdById;
        if (userId) {
          await tx.activity.create({
            data: {
              prospectId: p.id,
              userId,
              type: "NOTE" satisfies ActivityType,
              subject: "Linked to organization via domain import",
              body: `Domain ${domain}`,
              importId,
              occurredAt: new Date(),
            },
          });
        }
      });
      linked++;
    }
  }
  return linked;
}