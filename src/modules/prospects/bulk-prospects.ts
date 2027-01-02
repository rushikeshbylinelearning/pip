import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ActivityType, type ProspectStatus } from "@prisma/client";
import type { BulkCellUpdate, BulkProspectAction } from "./grid-types";
import {
  countMatchingProspects,
  listProspectIdsForFilter,
} from "./grid-query";
import type { ProspectGridFilter } from "./grid-types";
import { prospectVisibilityWhere } from "./service";
import { recordProspectAssignment } from "./assignment-service";
import { runBulkCellUpdates } from "./bulk-cell-updates";

const MAX_IDS = 1000;
const MAX_FILTER = 50_000;

export async function runBulkProspectAction(
  session: SessionUser,
  input: {
    ids?: string[];
    filter?: ProspectGridFilter & {
      sortModel?: ProspectGridFilter["sortModel"];
      filterModel?: Record<string, unknown>;
    };
    action: BulkProspectAction;
    value?: string;
    updates?: BulkCellUpdate[];
  },
): Promise<
  | { ok: true; updated: number; skipped?: { id: string; field: string; reason: string }[] }
  | { ok: false; error: string; matchCount?: number }
> {
  let ids = input.ids ?? [];
  if (input.filter) {
    const total = await countMatchingProspects(session, input.filter);
    if (total > MAX_FILTER) {
      return {
        ok: false,
        error: `Filter matches ${total.toLocaleString()} rows; max is ${MAX_FILTER.toLocaleString()}.`,
        matchCount: total,
      };
    }
    ids = await listProspectIdsForFilter(session, input.filter, MAX_FILTER);
  }

  if (!ids.length) {
    return { ok: true, updated: 0 };
  }
  if (!input.filter && ids.length > MAX_IDS) {
    return { ok: false, error: `Max ${MAX_IDS} ids per request.` };
  }

  const { can } = await import("@/lib/access");
  const { PERMISSIONS } = await import("@/lib/permissions");
  if (input.action === "soft_delete" && !(await can(session, PERMISSIONS.PROSPECTS_DELETE))) {
    return { ok: false, error: "You don't have access. Ask your admin." };
  }
  if (input.action === "assign") {
    const assignAny = await can(session, PERMISSIONS.PROSPECTS_ASSIGN_ANY);
    const assignSelf = await can(session, PERMISSIONS.PROSPECTS_ASSIGN_SELF);
    if (!assignAny && !(assignSelf && input.value === session.id)) {
      return { ok: false, error: "You don't have access. Ask your admin." };
    }
  }
  if (
    (input.action === "set_status" ||
      input.action === "add_campaign" ||
      input.action === "cell_updates") &&
    !(await can(session, PERMISSIONS.PROSPECTS_EDIT))
  ) {
    return { ok: false, error: "You don't have access. Ask your admin." };
  }
  if (input.action === "cell_updates") {
    const updates = input.updates;
    if (!updates?.length) {
      return { ok: false, error: "updates required" };
    }
    const result = await runBulkCellUpdates(session, updates);
    return {
      ok: true as const,
      updated: result.updated,
      skipped: result.skipped,
    };
  }

  if (
    (input.action === "assign" ||
      input.action === "set_status" ||
      input.action === "add_campaign") &&
    !input.value
  ) {
    return { ok: false, error: "value required" };
  }

  const visibilityWhere = await prospectVisibilityWhere(session);

  const result = await prisma.$transaction(async (tx) => {
    const prospects = await tx.prospect.findMany({
      where: { id: { in: ids }, deletedAt: null, ...visibilityWhere },
    });
  const allowedIds = prospects.map((p) => p.id);
    if (!allowedIds.length) {
      return { ok: true as const, updated: 0 };
    }

    const now = new Date();
    const auditRows: {
      userId: string;
      entityType: string;
      entityId: string;
      action: string;
      oldValues: object;
      newValues: object;
    }[] = [];

    if (input.action === "soft_delete") {
      await tx.prospect.updateMany({
        where: { id: { in: allowedIds } },
        data: { deletedAt: now, version: { increment: 1 } },
      });
      for (const p of prospects) {
        auditRows.push({
          userId: session.id,
          entityType: "Prospect",
          entityId: p.id,
          action: "SOFT_DELETE",
          oldValues: { deletedAt: null, version: p.version },
          newValues: { deletedAt: now.toISOString(), version: p.version + 1 },
        });
      }
    } else if (input.action === "assign") {
      const assignToId = input.value!;
      await tx.prospect.updateMany({
        where: { id: { in: allowedIds } },
        data: { assignedToId: assignToId, version: { increment: 1 } },
      });
      for (const p of prospects) {
        if (p.assignedToId === assignToId) continue;
        await recordProspectAssignment(tx, {
          prospectId: p.id,
          assignedToId: assignToId,
          assignedById: session.id,
          reason: "BULK",
          at: now,
        });
      }
      await tx.activity.createMany({
        data: allowedIds.map((prospectId) => ({
          prospectId,
          userId: session.id,
          type: ActivityType.ASSIGNED,
          occurredAt: now,
        })),
      });
      for (const p of prospects) {
        auditRows.push({
          userId: session.id,
          entityType: "Prospect",
          entityId: p.id,
          action: "BULK_ASSIGN",
          oldValues: { assignedToId: p.assignedToId, version: p.version },
          newValues: { assignedToId: input.value, version: p.version + 1 },
        });
      }
    } else if (input.action === "set_status") {
      const status = input.value as ProspectStatus;
      await tx.prospect.updateMany({
        where: { id: { in: allowedIds } },
        data: { status, version: { increment: 1 } },
      });
      await tx.activity.createMany({
        data: allowedIds.map((prospectId) => ({
          prospectId,
          userId: session.id,
          type: ActivityType.STATUS_CHANGE,
          occurredAt: now,
        })),
      });
      for (const p of prospects) {
        auditRows.push({
          userId: session.id,
          entityType: "Prospect",
          entityId: p.id,
          action: "BULK_STATUS",
          oldValues: { status: p.status, version: p.version },
          newValues: { status, version: p.version + 1 },
        });
      }
    } else if (input.action === "add_campaign") {
      for (const prospectId of allowedIds) {
        await tx.campaignProspect.upsert({
          where: {
            campaignId_prospectId: {
              campaignId: input.value!,
              prospectId,
            },
          },
          create: {
            campaignId: input.value!,
            prospectId,
          },
          update: {},
        });
      }
      await tx.activity.createMany({
        data: allowedIds.map((prospectId) => ({
          prospectId,
          userId: session.id,
          campaignId: input.value,
          type: ActivityType.NOTE,
          body: "Added to campaign via bulk action",
          occurredAt: now,
        })),
      });
      for (const p of prospects) {
        auditRows.push({
          userId: session.id,
          entityType: "Prospect",
          entityId: p.id,
          action: "BULK_CAMPAIGN",
          oldValues: { version: p.version },
          newValues: { campaignId: input.value, version: p.version },
        });
      }
    }

    if (auditRows.length) {
      await tx.auditLog.createMany({ data: auditRows });
    }

    return { ok: true as const, updated: allowedIds.length };
  });

  if (result.ok && input.action === "add_campaign" && result.updated > 0) {
    const { maybeVerifyBeforeOutreach } = await import(
      "@/modules/intelligence/outreach-verify"
    );
    await maybeVerifyBeforeOutreach(session, ids);
  }

  return result;
}