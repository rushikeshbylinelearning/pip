import { normalizeOrgName } from "@/lib/normalize";
import { prisma } from "@/lib/db";
import { activeOrganizationWhere } from "@/modules/organizations/active-org";
import type { NormalizedOrgImportRow } from "./normalize-org-row";

type OrgRowConflict = {
  field: string;
  type: "DOMAIN_CONFLICT";
  domain: string;
  existingOrgId: string;
  existingOrgName: string;
};

export async function runOrgStagingDedup(importId: string): Promise<void> {
  await markWithinImportOrgDuplicates(importId);
  await mergeOrgDuplicateRows(importId);
  await matchOrganizationsForImport(importId);
  await markUnmatchedAsNew(importId);
}

async function markWithinImportOrgDuplicates(importId: string): Promise<void> {
  await prisma.$executeRaw`
    WITH ranked AS (
      SELECT id,
        ROW_NUMBER() OVER (
          PARTITION BY "importId", COALESCE("normDomainKey", "normOrgKey")
          ORDER BY "rowNumber", id
        ) AS rn
      FROM "ImportRow"
      WHERE "importId" = ${importId}::uuid
        AND status = 'VALID'::"ImportStagingRowStatus"
        AND COALESCE("normDomainKey", "normOrgKey") IS NOT NULL
    )
    UPDATE "ImportRow" r
    SET status = 'DUPLICATE_IN_IMPORT'::"ImportStagingRowStatus"
    FROM ranked
    WHERE r.id = ranked.id AND ranked.rn > 1
  `;
}

function mergeOrgNormalized(
  target: NormalizedOrgImportRow,
  incoming: NormalizedOrgImportRow,
): NormalizedOrgImportRow {
  const domainMap = new Map(target.domains.map((d) => [d.domain, d]));
  for (const d of incoming.domains) domainMap.set(d.domain, d);
  return {
    ...target,
    name: target.name || incoming.name,
    website: target.website || incoming.website,
    industry: target.industry || incoming.industry,
    sizeRange: target.sizeRange || incoming.sizeRange,
    country: target.country || incoming.country,
    city: target.city || incoming.city,
    address: target.address || incoming.address,
    parentName: target.parentName || incoming.parentName,
    notes: target.notes || incoming.notes,
    orgType: target.orgType || incoming.orgType,
    domains: [...domainMap.values()],
    aliases: [...new Set([...target.aliases, ...incoming.aliases, incoming.name ?? ""].filter(Boolean))],
    genericEmails: [...new Set([...target.genericEmails, ...incoming.genericEmails])],
    warnings: [...new Set([...target.warnings, ...incoming.warnings])],
    email: target.email || incoming.email,
    extra: { ...incoming.extra, ...target.extra },
  };
}

async function mergeOrgDuplicateRows(importId: string): Promise<void> {
  const dups = await prisma.importStagingRow.findMany({
    where: { importId, status: "DUPLICATE_IN_IMPORT" },
    orderBy: { rowNumber: "asc" },
  });
  for (const dup of dups) {
    const key = dup.normDomainKey ?? dup.normOrgKey;
    if (!key) continue;
    const winner = await prisma.importStagingRow.findFirst({
      where: {
        importId,
        status: { in: ["VALID", "NEW", "MATCH_EXISTING", "POSSIBLE_DUPLICATE"] },
        OR: [{ normDomainKey: key }, { normOrgKey: key }],
      },
      orderBy: { rowNumber: "asc" },
    });
    if (!winner) continue;
    const wNorm = winner.normalized as NormalizedOrgImportRow;
    const dNorm = dup.normalized as NormalizedOrgImportRow;
    await prisma.importStagingRow.update({
      where: { id: winner.id },
      data: { normalized: mergeOrgNormalized(wNorm, dNorm) as object },
    });
  }
}

async function matchOrganizationsForImport(importId: string): Promise<void> {
  const rows = await prisma.importStagingRow.findMany({
    where: {
      importId,
      status: "VALID",
    },
    orderBy: { rowNumber: "asc" },
  });

  for (const row of rows) {
    if (row.status === "DUPLICATE_IN_IMPORT") continue;
    const norm = row.normalized as NormalizedOrgImportRow;
    const domains = norm.domains.map((d) => d.domain);
    let matchOrgId: string | null = null;
    let matchReason: string | null = null;
    const conflicts: OrgRowConflict[] = [];

    for (const domain of domains) {
      const domRow = await prisma.organizationDomain.findUnique({
        where: { domain },
        include: {
          organization: { select: { id: true, name: true, mergedIntoId: true } },
        },
      });
      if (domRow && !domRow.organization.mergedIntoId) {
        matchOrgId = domRow.organizationId;
        matchReason = "domain";
        break;
      }
    }

    if (!matchOrgId && norm.name) {
      const normalizedName = normalizeOrgName(norm.name);
      const byName = await prisma.organization.findFirst({
        where: { normalizedName, ...activeOrganizationWhere },
        select: { id: true },
      });
      if (byName) {
        matchOrgId = byName.id;
        matchReason = "name";
      } else {
        const alias = await prisma.organizationAlias.findFirst({
          where: { normalizedName, organization: activeOrganizationWhere },
          select: { organizationId: true },
        });
        if (alias) {
          matchOrgId = alias.organizationId;
          matchReason = "alias";
        }
      }
    }

    if (
      matchOrgId &&
      norm.name &&
      domains.length
    ) {
      for (const domain of domains) {
        const domRow = await prisma.organizationDomain.findUnique({
          where: { domain },
          select: { organizationId: true },
        });
        if (domRow && domRow.organizationId !== matchOrgId) {
          const other = await prisma.organization.findUnique({
            where: { id: domRow.organizationId },
            select: { id: true, name: true },
          });
          if (other) {
            conflicts.push({
              field: "domain",
              type: "DOMAIN_CONFLICT",
              domain,
              existingOrgId: other.id,
              existingOrgName: other.name,
            });
          }
        }
      }
    }

    if (!matchOrgId && norm.name) {
      const normalizedName = normalizeOrgName(norm.name);
      const country = norm.country?.trim() || null;
      const fuzzy = await prisma.$queryRaw<
        { id: string; sim: number; country: string | null }[]
      >`
        SELECT o.id, similarity(o."normalizedName", ${normalizedName}) AS sim, o.country
        FROM "Organization" o
        WHERE o."mergedIntoId" IS NULL
          AND similarity(o."normalizedName", ${normalizedName}) >= 0.85
        ORDER BY sim DESC
        LIMIT 3
      `;
      const filtered = fuzzy.filter(
        (f) => !country || !f.country || f.country === country,
      );
      if (filtered[0]) {
        await prisma.importStagingRow.update({
          where: { id: row.id },
          data: {
            status: "POSSIBLE_DUPLICATE",
            matchOrganizationId: filtered[0].id,
            matchReason: `fuzzy:${filtered[0].sim.toFixed(2)}`,
            errors: norm.warnings.length ? (norm.warnings as unknown as object) : undefined,
          },
        });
        continue;
      }
    }

    if (matchOrgId) {
      await prisma.importStagingRow.update({
        where: { id: row.id },
        data: {
          status: conflicts.length ? "CONFLICT" : "MATCH_EXISTING",
          matchOrganizationId: matchOrgId,
          matchReason,
          conflicts: conflicts.length ? (conflicts as object) : undefined,
          errors: norm.warnings.length ? (norm.warnings as unknown as object) : undefined,
        },
      });
    } else {
      await prisma.importStagingRow.update({
        where: { id: row.id },
        data: {
          status: "NEW",
          errors: norm.warnings.length ? (norm.warnings as unknown as object) : undefined,
        },
      });
    }
  }
}

async function markUnmatchedAsNew(importId: string): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "ImportRow"
    SET status = 'NEW'::"ImportStagingRowStatus"
    WHERE "importId" = ${importId}::uuid AND status = 'VALID'::"ImportStagingRowStatus"
  `;
}