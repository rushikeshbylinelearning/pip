import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { normalizeName } from "@/lib/normalize";
import { findOrCreateOrganization } from "@/modules/organizations/service";
import {
  ActivityType,
  type Prisma,
} from "@prisma/client";
import type { ProspectGridRow, ProspectPatchChanges } from "./grid-types";
import { getProspectGridRowById } from "./grid-query";
import { prospectVisibilityWhere } from "./service";
import { recordProspectAssignment } from "./assignment-service";
import { can } from "@/lib/access";
import { PERMISSIONS } from "@/lib/permissions";

function fullNameFrom(first: string, last: string): string {
  return `${first} ${last}`.trim();
}

export async function patchProspect(
  session: SessionUser,
  prospectId: string,
  expectedVersion: number,
  changes: ProspectPatchChanges,
): Promise<
  | { ok: true; row: ProspectGridRow }
  | { ok: false; error: "NOT_FOUND" | "VERSION_CONFLICT"; row?: ProspectGridRow }
> {
  const visibilityWhere = await prospectVisibilityWhere(session);

  return prisma.$transaction(async (tx) => {
    const existing = await tx.prospect.findFirst({
      where: { id: prospectId, deletedAt: null, ...visibilityWhere },
      include: { organization: true },
    });
    if (!existing) {
      return { ok: false as const, error: "NOT_FOUND" as const };
    }
    if (changes.assignedToId !== undefined) {
      const assignAny = await can(session, PERMISSIONS.PROSPECTS_ASSIGN_ANY);
      const assignSelf = await can(session, PERMISSIONS.PROSPECTS_ASSIGN_SELF);
      const target = changes.assignedToId;
      const selfOk =
        assignSelf &&
        (target === session.id ||
          (target === null && existing.assignedToId === session.id));
      if (!assignAny && !selfOk) {
        return { ok: false as const, error: "NOT_FOUND" as const };
      }
    }
    if (existing.version !== expectedVersion) {
      const current = await getProspectGridRowById(session, prospectId);
      return {
        ok: false as const,
        error: "VERSION_CONFLICT" as const,
        row: current ?? undefined,
      };
    }

    const data: Prisma.ProspectUpdateManyMutationInput & {
      organizationId?: string | null;
      assignedToId?: string | null;
    } = {};
    const oldValues: Record<string, unknown> = {};
    const newValues: Record<string, unknown> = {};

    if (changes.firstName !== undefined) {
      oldValues.firstName = existing.firstName;
      newValues.firstName = changes.firstName;
      data.firstName = changes.firstName;
      data.normalizedFirst = normalizeName(changes.firstName);
    }
    if (changes.lastName !== undefined) {
      oldValues.lastName = existing.lastName;
      newValues.lastName = changes.lastName;
      data.lastName = changes.lastName;
      data.normalizedLast = normalizeName(changes.lastName);
    }
    if (changes.title !== undefined) {
      oldValues.title = existing.title;
      newValues.title = changes.title;
      data.title = changes.title;
    }
    if (changes.location !== undefined) {
      oldValues.location = existing.location;
      newValues.location = changes.location;
      data.location = changes.location;
    }
    if (changes.notes !== undefined) {
      oldValues.notes = existing.notes;
      newValues.notes = changes.notes;
      data.notes = changes.notes;
    }

    const nextFirst = changes.firstName ?? existing.firstName;
    const nextLast = changes.lastName ?? existing.lastName;
    if (changes.firstName !== undefined || changes.lastName !== undefined) {
      const fn = fullNameFrom(nextFirst, nextLast);
      oldValues.fullName = existing.fullName;
      newValues.fullName = fn;
      data.fullName = fn;
    }

    let statusChanged = false;
    if (changes.status !== undefined) {
      oldValues.status = existing.status;
      newValues.status = changes.status;
      data.status = changes.status;
      statusChanged = changes.status !== existing.status;
    }

    let assignmentChanged = false;
    if (changes.assignedToId !== undefined) {
      oldValues.assignedToId = existing.assignedToId;
      newValues.assignedToId = changes.assignedToId;
      data.assignedToId = changes.assignedToId;
      assignmentChanged = changes.assignedToId !== existing.assignedToId;
    }

    if (changes.organizationId !== undefined) {
      oldValues.organizationId = existing.organizationId;
      newValues.organizationId = changes.organizationId;
      data.organizationId = changes.organizationId;
    } else if (changes.newOrganizationName) {
      const org = await findOrCreateOrganization(changes.newOrganizationName);
      oldValues.organizationId = existing.organizationId;
      newValues.organizationId = org.id;
      data.organizationId = org.id;
    }

    if (Object.keys(oldValues).length === 0) {
      const row = await getProspectGridRowById(session, prospectId);
      return row
        ? { ok: true as const, row }
        : { ok: false as const, error: "NOT_FOUND" as const };
    }

    const updatedCount = await tx.prospect.updateMany({
      where: {
        id: prospectId,
        version: expectedVersion,
        mergedIntoId: null,
        deletedAt: null,
      },
      data: { ...data, version: { increment: 1 } },
    });

    if (updatedCount.count === 0) {
      const current = await getProspectGridRowById(session, prospectId);
      return {
        ok: false as const,
        error: "VERSION_CONFLICT" as const,
        row: current ?? undefined,
      };
    }

    const updated = await tx.prospect.findUniqueOrThrow({
      where: { id: prospectId },
    });

    await tx.auditLog.create({
      data: {
        userId: session.id,
        entityType: "Prospect",
        entityId: prospectId,
        action: "UPDATE",
        oldValues: { ...oldValues, version: existing.version },
        newValues: { ...newValues, version: updated.version },
      },
    });

    const now = new Date();
    if (statusChanged && changes.status) {
      await tx.activity.create({
        data: {
          prospectId,
          userId: session.id,
          type: ActivityType.STATUS_CHANGE,
          occurredAt: now,
        },
      });
    }
    if (assignmentChanged) {
      await recordProspectAssignment(tx, {
        prospectId,
        assignedToId: changes.assignedToId ?? null,
        assignedById: session.id,
        reason: "MANUAL",
        at: now,
      });
      await tx.activity.create({
        data: {
          prospectId,
          userId: session.id,
          type: ActivityType.ASSIGNED,
          occurredAt: now,
        },
      });
    }

    const row = await getProspectGridRowById(session, prospectId);
    if (!row) {
      return { ok: false as const, error: "NOT_FOUND" as const };
    }
    return { ok: true as const, row };
  });
}