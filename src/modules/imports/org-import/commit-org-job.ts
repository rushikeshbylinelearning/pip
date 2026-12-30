import { prisma, type DbTransactionClient } from "@/lib/db";
import { normalizeOrgName } from "@/lib/normalize";
import { enqueueLearnPatternsForImportOrganizations } from "@/modules/intelligence/learn-patterns-jobs";
import {
  linkDomainWithEvidence,
  recomputeOrganizationDomains,
  syncOrganizationDomainMirror,
} from "@/modules/organizations/domain-service";
import { ensureAlias } from "@/modules/imports/org-import/org-alias";
import type { OrganizationDomainType, Prisma } from "@prisma/client";
import { linkProspectsByDomainsForImport } from "./link-prospects";
import type { NormalizedOrgImportRow } from "./normalize-org-row";
import { parseOrgType } from "./org-type";

const BATCH = 50;

export type OrgImportOptions = {
  linkProspectsByDomain?: boolean;
  relearnPatterns?: boolean;
};

export async function runCommitOrgImport(importId: string): Promise<void> {
  const imp = await prisma.import.findUnique({ where: { id: importId } });
  if (!imp || (imp.status !== "IMPORTING" && imp.status !== "PAUSED")) return;

  const options = (imp.orgImportOptions ?? {}) as OrgImportOptions;
  const auditUserId = imp.createdById;

  const rows = await prisma.importStagingRow.findMany({
    where: {
      importId,
      committed: false,
      status: { in: ["NEW", "MATCH_EXISTING", "CONFLICT"] },
    },
    orderBy: { rowNumber: "asc" },
  });

  const affectedOrgIds = new Set<string>();

  for (let i = 0; i < rows.length; i += BATCH) {
    const slice = rows.slice(i, i + BATCH);
    await prisma.$transaction(
      async (tx) => {
        for (const row of slice) {
          const norm = row.normalized as NormalizedOrgImportRow;
          const resolution = (row.resolution ?? {}) as Record<string, string>;
          let orgId = row.matchOrganizationId;

          if (row.status === "NEW" || !orgId) {
            const displayName =
              norm.name ??
              norm.domains[0]?.domain ??
              "Unknown organization";
            const created = await tx.organization.create({
              data: {
                name: displayName,
                normalizedName: normalizeOrgName(displayName),
                industry: norm.industry,
                sizeRange: norm.sizeRange,
                website: norm.website,
                address: norm.address,
                country: norm.country,
                city: norm.city,
                notes: norm.notes,
                type: parseOrgType(norm.orgType),
                genericEmails: norm.genericEmails,
                importId,
              },
            });
            orgId = created.id;
            await ensureAlias(tx, created.id, displayName, importId);
          } else {
            await fillEmptyOrgFields(tx, orgId, norm, importId, auditUserId);
          }

          if (!orgId) continue;

          if (norm.parentName) {
            await attachParent(tx, orgId, norm.parentName, importId);
          }

          for (const alias of norm.aliases) {
            await ensureAlias(tx, orgId, alias, importId);
          }
          if (norm.name) await ensureAlias(tx, orgId, norm.name, importId);

          for (const d of norm.domains) {
            const conflictAction = resolution[`domain:${d.domain}`];
            if (conflictAction === "skip_domain") continue;
            if (conflictAction === "add_to_existing") {
              /* domain stays on existing owner — skip linking to this org */
              continue;
            }
            const domainType: OrganizationDomainType =
              d.kind === "website" ? "WEBSITE_ONLY" : "SECONDARY_EMAIL";
            const linked = await linkDomainWithEvidence(tx, {
              organizationId: orgId,
              domain: d.domain,
              evidenceType: "IMPORT_COLUMN",
              source: "IMPORT_COLUMN",
              importId,
              domainType,
            });
            if (linked.ok === false && linked.reason === "shared_domain") {
              continue;
            }
          }

          await recomputeOrganizationDomains(orgId, tx);
          await syncOrganizationDomainMirror(tx, orgId);

          affectedOrgIds.add(orgId);
          await tx.importStagingRow.update({
            where: { id: row.id },
            data: { committed: true, matchOrganizationId: orgId },
          });
        }
      },
      { timeout: 120_000 },
    );

    await prisma.import.update({
      where: { id: importId },
      data: { processedRows: Math.min(i + BATCH, rows.length) },
    });
  }

  if (options.linkProspectsByDomain !== false) {
    await linkProspectsByDomainsForImport(importId);
  }

  if (options.relearnPatterns !== false && affectedOrgIds.size) {
    await enqueueLearnPatternsForImportOrganizations([...affectedOrgIds]);
  }

  const { enqueue, ensureQueue, JOB_CHECK_ORG_DOMAINS } = await import(
    "@/lib/queue"
  );
  await ensureQueue(JOB_CHECK_ORG_DOMAINS);
  await enqueue(JOB_CHECK_ORG_DOMAINS, {});

  await prisma.import.update({
    where: { id: importId },
    data: {
      status: "COMPLETED",
      completedAt: new Date(),
      currentStage: "completed",
    },
  });
}

async function fillEmptyOrgFields(
  tx: DbTransactionClient,
  orgId: string,
  norm: NormalizedOrgImportRow,
  importId: string,
  userId: string,
) {
  const org = await tx.organization.findUnique({ where: { id: orgId } });
  if (!org) return;
  const updates: Prisma.OrganizationUpdateInput = {};
  if (norm.industry && !org.industry) updates.industry = norm.industry;
  if (norm.sizeRange && !org.sizeRange) updates.sizeRange = norm.sizeRange;
  if (norm.website && !org.website) updates.website = norm.website;
  if (norm.address && !org.address) updates.address = norm.address;
  if (norm.country && !org.country) updates.country = norm.country;
  if (norm.city && !org.city) updates.city = norm.city;
  if (norm.notes && !org.notes) updates.notes = norm.notes;
  if (norm.orgType && org.type === "COMPANY") {
    updates.type = parseOrgType(norm.orgType);
  }
  if (norm.genericEmails.length) {
    const existing = (org.genericEmails as string[]) ?? [];
    updates.genericEmails = [...new Set([...existing, ...norm.genericEmails])];
  }
  if (Object.keys(updates).length) {
    await tx.organization.update({ where: { id: orgId }, data: updates });
    await tx.auditLog.create({
      data: {
        userId,
        entityType: "Organization",
        entityId: orgId,
        action: "IMPORT_UPDATE",
        importId,
        newValues: updates as object,
        oldValues: {},
      },
    });
  }
}

async function attachParent(
  tx: DbTransactionClient,
  orgId: string,
  parentName: string,
  importId: string,
) {
  const normalizedName = normalizeOrgName(parentName);
  let parent = await tx.organization.findFirst({
    where: { normalizedName, mergedIntoId: null },
    select: { id: true },
  });
  if (!parent) {
    parent = await tx.organization.create({
      data: {
        name: parentName.trim(),
        normalizedName,
        importId,
        type: "GROUP",
      },
    });
  }
  if (parent.id === orgId) return;
  const chain = await tx.organization.findUnique({
    where: { id: parent.id },
    select: { parentId: true },
  });
  if (chain?.parentId === orgId) return;
  await tx.organization.update({
    where: { id: orgId },
    data: { parentId: parent.id },
  });
}