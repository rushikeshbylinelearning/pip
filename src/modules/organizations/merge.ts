import { prisma } from "@/lib/db";
import type { SessionUser } from "@/lib/auth";
import { normalizeOrgName } from "@/lib/normalize";
import {
  recomputeOrganizationDomains,
  syncOrganizationDomainMirror,
} from "@/modules/organizations/domain-service";
import { activeOrganizationWhere } from "@/modules/organizations/active-org";
import { learnPatternsForOrg } from "@/modules/intelligence/pattern-learn-run";
import type { Prisma } from "@prisma/client";

export type OrgMergeFieldChoices = Record<string, "survivor" | "merged">;

export async function mergeOrganizations(
  session: SessionUser,
  survivorId: string,
  mergedId: string,
  fieldChoices: OrgMergeFieldChoices,
): Promise<
  | { ok: true; mergeLogId: string }
  | { ok: false; error: "FORBIDDEN" | "NOT_FOUND" | "INVALID" }
> {
  const { can } = await import("@/lib/access");
  const { PERMISSIONS } = await import("@/lib/permissions");
  if (!(await can(session, PERMISSIONS.ORGANIZATIONS_MERGE))) {
    return { ok: false, error: "FORBIDDEN" };
  }
  if (survivorId === mergedId) {
    return { ok: false, error: "INVALID" };
  }

  const survivor = await prisma.organization.findFirst({
    where: { id: survivorId, ...activeOrganizationWhere },
    include: { orgDomains: true, aliases: true },
  });
  const merged = await prisma.organization.findFirst({
    where: { id: mergedId, ...activeOrganizationWhere },
    include: { orgDomains: true, aliases: true, children: true },
  });
  if (!survivor || !merged) {
    return { ok: false, error: "NOT_FOUND" };
  }

  const result = await prisma.$transaction(async (tx) => {
    const pick = <T>(field: string, a: T, b: T): T =>
      fieldChoices[field] === "merged" ? b : a;

    const movedRecords: Record<string, string[]> = {
      prospectIds: [],
      domainIds: [],
      aliasIds: [],
      patternIds: [],
      childOrgIds: [],
    };

    const snapshotBefore = { survivor, merged };

    const prospects = await tx.prospect.findMany({
      where: { organizationId: mergedId, deletedAt: null },
      select: { id: true },
    });
    for (const p of prospects) {
      await tx.prospect.update({
        where: { id: p.id },
        data: { organizationId: survivorId },
      });
      movedRecords.prospectIds.push(p.id);
    }

    for (const dom of merged.orgDomains) {
      const clash = await tx.organizationDomain.findFirst({
        where: { domain: dom.domain, organizationId: survivorId },
      });
      if (clash) {
        await tx.domainEvidence.updateMany({
          where: { organizationDomainId: dom.id },
          data: { organizationDomainId: clash.id },
        });
        await tx.organizationDomain.delete({ where: { id: dom.id } });
      } else {
        await tx.organizationDomain.update({
          where: { id: dom.id },
          data: { organizationId: survivorId },
        });
        movedRecords.domainIds.push(dom.id);
      }
    }

    await tx.organizationAlias.upsert({
      where: {
        organizationId_normalizedName: {
          organizationId: survivorId,
          normalizedName: normalizeOrgName(merged.name),
        },
      },
      create: {
        organizationId: survivorId,
        name: merged.name,
        normalizedName: normalizeOrgName(merged.name),
        source: "MERGE",
      },
      update: {},
    });

    for (const alias of merged.aliases) {
      await tx.organizationAlias.upsert({
        where: {
          organizationId_normalizedName: {
            organizationId: survivorId,
            normalizedName: alias.normalizedName,
          },
        },
        create: {
          organizationId: survivorId,
          name: alias.name,
          normalizedName: alias.normalizedName,
          source: "MERGE",
        },
        update: {},
      });
      movedRecords.aliasIds.push(alias.id);
    }

    const patterns = await tx.emailPattern.findMany({
      where: { organizationId: mergedId },
      select: { id: true },
    });
    for (const pat of patterns) {
      movedRecords.patternIds.push(pat.id);
    }
    await tx.emailPattern.updateMany({
      where: { organizationId: mergedId },
      data: { organizationId: survivorId },
    });

    for (const child of merged.children) {
      await tx.organization.update({
        where: { id: child.id },
        data: { parentId: survivorId },
      });
      movedRecords.childOrgIds.push(child.id);
    }

    await tx.organization.update({
      where: { id: survivorId },
      data: {
        name: pick("name", survivor.name, merged.name),
        normalizedName: pick(
          "name",
          survivor.normalizedName,
          merged.normalizedName,
        ),
        industry: pick("industry", survivor.industry, merged.industry),
        sizeRange: pick("sizeRange", survivor.sizeRange, merged.sizeRange),
        website: pick("website", survivor.website, merged.website),
        address: pick("address", survivor.address, merged.address),
        country: pick("country", survivor.country, merged.country),
        city: pick("city", survivor.city, merged.city),
        type: pick("type", survivor.type, merged.type),
      },
    });

    await tx.organization.update({
      where: { id: mergedId },
      data: { mergedIntoId: survivorId, mergedAt: new Date() },
    });

    const log = await tx.orgMergeLog.create({
      data: {
        survivorId,
        mergedId,
        fieldChoices: fieldChoices as object,
        movedRecords,
        snapshotBefore: snapshotBefore as object,
        mergedById: session.id,
      },
    });

    await tx.auditLog.create({
      data: {
        userId: session.id,
        entityType: "Organization",
        entityId: survivorId,
        action: "MERGE",
        oldValues: { mergedId },
        newValues: { mergeLogId: log.id },
      },
    });

    await recomputeOrganizationDomains(survivorId, tx);
    await syncOrganizationDomainMirror(tx, survivorId);

    return log.id;
  });

  await learnPatternsForOrg(survivorId, "MERGE");
  return { ok: true, mergeLogId: result };
}

export async function undoOrgMerge(
  session: SessionUser,
  mergeLogId: string,
): Promise<
  | { ok: true }
  | { ok: false; error: "FORBIDDEN" | "NOT_FOUND" | "ALREADY_UNDONE" }
> {
  const { can } = await import("@/lib/access");
  const { PERMISSIONS } = await import("@/lib/permissions");
  if (!(await can(session, PERMISSIONS.MERGES_UNDO))) {
    return { ok: false, error: "FORBIDDEN" };
  }

  return prisma.$transaction(async (tx) => {
    const log = await tx.orgMergeLog.findUnique({ where: { id: mergeLogId } });
    if (!log) return { ok: false, error: "NOT_FOUND" as const };
    if (log.undoneAt) return { ok: false, error: "ALREADY_UNDONE" as const };

    const snap = log.snapshotBefore as unknown as {
      merged: Prisma.OrganizationGetPayload<{ include: { orgDomains: true } }>;
      survivor: Prisma.OrganizationGetPayload<object>;
    };

    const m = snap.merged;
    await tx.organization.update({
      where: { id: log.mergedId },
      data: {
        mergedIntoId: null,
        mergedAt: null,
        name: m.name,
        normalizedName: m.normalizedName,
        industry: m.industry,
        sizeRange: m.sizeRange,
        website: m.website,
        address: m.address,
        country: m.country,
        city: m.city,
        type: m.type,
        parentId: m.parentId,
        domain: m.domain,
      },
    });

    const moved = log.movedRecords as Record<string, string[]>;
    for (const id of moved.prospectIds ?? []) {
      await tx.prospect.updateMany({
        where: { id },
        data: { organizationId: log.mergedId },
      });
    }
    for (const id of moved.domainIds ?? []) {
      await tx.organizationDomain.updateMany({
        where: { id },
        data: { organizationId: log.mergedId },
      });
    }
    for (const id of moved.childOrgIds ?? []) {
      await tx.organization.updateMany({
        where: { id },
        data: { parentId: log.mergedId },
      });
    }

    await tx.orgMergeLog.update({
      where: { id: mergeLogId },
      data: { undoneAt: new Date() },
    });

    await tx.auditLog.create({
      data: {
        userId: session.id,
        entityType: "Organization",
        entityId: log.survivorId,
        action: "UNMERGE",
        oldValues: { mergeLogId },
        newValues: { mergedId: log.mergedId },
      },
    });

    await recomputeOrganizationDomains(log.survivorId, tx);
    await recomputeOrganizationDomains(log.mergedId, tx);

    return { ok: true as const };
  });
}